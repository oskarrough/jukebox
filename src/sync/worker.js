// Jukebox loopjam relay on Cloudflare: one SQLite Durable Object per room, static site from Workers assets.
// Wraps src/room-protocol.js using WebSocket hibernation so idle rooms bill zero duration.
import { DurableObject } from 'cloudflare:workers'
import { createRoom, peerId, PROTOCOL } from '../room-protocol.js'

export class JukeboxRoom extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env)
		this.ready = ctx.blockConcurrencyWhile(async () => {
			const saved = (await ctx.storage.get('state')) || {}
			this.room = createRoom(
				{
					now: Date.now,
					send: (id, msg) => {
						const ws = this.socket(id)
						try {
							ws?.send(JSON.stringify(msg))
						} catch {}
					},
					peers: () =>
						this.ctx.getWebSockets().map((ws) => {
							const a = ws.deserializeAttachment() || {}
							return [a.id, a.info || {}]
						}),
					setPeer: (id, info) => {
						const ws = this.socket(id)
						ws?.serializeAttachment({ id, info })
					},
					persist: (state) => this.ctx.storage.put('state', state),
				},
				saved,
			)
		})
	}

	socket(id) {
		return this.ctx.getWebSockets(id)[0]
	}

	async fetch(req) {
		if (new URL(req.url).pathname === '/status') {
			await this.ready
			const peers = this.ctx.getWebSockets().filter((ws) => {
				const a = ws.deserializeAttachment()
				return a?.info?.joined && a.info.protocol === PROTOCOL
			}).length
			return Response.json({ peers }, { headers: { 'cache-control': 'no-store' } })
		}
		if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 })
		const { 0: client, 1: server } = new WebSocketPair()
		const id = peerId()
		this.ctx.acceptWebSocket(server, [id])
		server.serializeAttachment({ id, info: {} })
		return new Response(null, { status: 101, webSocket: client })
	}

	async webSocketMessage(ws, raw) {
		await this.ready
		let m
		try {
			m = JSON.parse(raw)
		} catch {
			return
		}
		const { id, info } = ws.deserializeAttachment() || {}
		this.room.message(id, m, info)
	}

	async webSocketClose(ws) {
		await this.ready
		ws.serializeAttachment({ ...ws.deserializeAttachment(), info: {} })
		try {
			ws.close()
		} catch {}
		this.room.left()
	}

	async webSocketError(ws) {
		return this.webSocketClose(ws)
	}
}

export default {
	async fetch(req, env) {
		const url = new URL(req.url)
		if (url.pathname === '/sync/open' && req.method === 'GET') {
			return env.ROOMS.get(env.ROOMS.idFromName('jb:open')).fetch(new Request('https://room/status'))
		}
		if (req.headers.get('upgrade') === 'websocket' && url.pathname === '/sync/ws') {
			const room = (url.searchParams.get('room') || 'open').slice(0, 64)
			return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(req)
		}
		return env.ASSETS.fetch(req)
	},
}
