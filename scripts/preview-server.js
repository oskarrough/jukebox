// Serves the built Jukebox (dist/client) with SPA fallback plus Jam's WebSocket relay (jam/sync/room.js)
// on the same port, so two devices on the tailnet can join one loopjam through https://...:8444.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRoom, peerId } from '../src/room-protocol.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist', 'client')
const HOST = process.env.HOST || '127.0.0.1'
const PORT = Number(process.env.PORT || 5376)

const { WebSocketServer } = createRequire(join(ROOT, 'jam/sync/package.json'))('ws')

const MIME = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.wasm': 'application/wasm',
	'.ico': 'image/x-icon',
	'.song': 'text/plain; charset=utf-8',
}

const server = createServer(async (req, res) => {
	const url = new URL(req.url, 'http://x')
	if (url.pathname.endsWith('/sync/relay')) {
		res.writeHead(204, { 'x-roughjam-relay': '1', 'cache-control': 'no-store' })
		return res.end()
	}
	const clean = normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, '')
	const target = resolve(DIST, clean || 'index.html')
	if (!target.startsWith(DIST)) {
		res.writeHead(403)
		return res.end()
	}
	try {
		const body = await readFile(target)
		const type = MIME[extname(target)] || 'application/octet-stream'
		const cache = clean.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
		res.writeHead(200, { 'content-type': type, 'cache-control': cache })
		return res.end(req.method === 'HEAD' ? undefined : body)
	} catch {
		if (extname(clean)) {
			res.writeHead(404)
			return res.end('not found')
		}
		const index = await readFile(join(DIST, 'index.html'))
		res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })
		return res.end(req.method === 'HEAD' ? undefined : index)
	}
})

const rooms = new Map()
function getRoom(roomId) {
	if (!rooms.has(roomId)) {
		const sockets = new Map()
		const info = new Map()
		const room = createRoom({
			now: Date.now,
			send: (id, msg) => {
				const ws = sockets.get(id)
				if (ws?.readyState === 1) ws.send(JSON.stringify(msg))
			},
			peers: () => info.entries(),
			setPeer: (id, p) => info.set(id, p),
		})
		rooms.set(roomId, { room, sockets, info })
	}
	return rooms.get(roomId)
}

const wss = new WebSocketServer({ server })
wss.on('connection', (ws, req) => {
	const roomId = (new URL(req.url, 'http://x').searchParams.get('room') || 'open').slice(0, 64)
	const id = peerId()
	const r = getRoom(roomId)
	r.sockets.set(id, ws)
	r.info.set(id, {})

	ws.on('message', (raw) => {
		let m
		try {
			m = JSON.parse(raw)
		} catch {
			return
		}
		r.room.message(id, m, r.info.get(id))
	})
	ws.on('close', () => {
		r.sockets.delete(id)
		r.info.delete(id)
		r.room.left()
		if (r.sockets.size === 0)
			setTimeout(() => {
				if (r.sockets.size === 0) rooms.delete(roomId)
			}, 10 * 60_000)
	})
})

server.listen(PORT, HOST, () => {
	console.log(`jukebox preview + relay on http://${HOST}:${PORT}`)
})
