// roughjam relay for Node; wraps room.js like worker.js.
// PORT=8787 node sync/server.js also serves jam/. LAG=60 fakes 60 ms (±20%) one-way latency.

import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { inOrder } from './lag.js'
import { createRoom, peerId } from './room.js'
import { fileOf } from '../scripts/lib/files.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MIME = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.md': 'text/plain',
	'.svg': 'image/svg+xml',
	'.wasm': 'application/wasm',
}

const recordings = new Map()
const recId = () =>
	Array.from(
		{ length: 8 },
		() => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)],
	).join('')

async function serve(req, res) {
	if (req.url === '/api/r' && req.method === 'POST') {
		let body = ''
		for await (const c of req)
			if ((body += c).length > 1 << 20) return res.writeHead(413).end('too big')
		try {
			if (JSON.parse(body).v !== 1) throw 0
		} catch {
			return res.writeHead(400).end('bad recording')
		}
		const id = recId()
		recordings.set(id, body)
		return res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id }))
	}
	const rm = req.url.match(/^\/api\/r\/([\w-]{4,32})$/)
	if (rm)
		return recordings.has(rm[1])
			? res.writeHead(200, { 'content-type': 'application/json' }).end(recordings.get(rm[1]))
			: res.writeHead(404).end('not found')
	if (req.url.split('?')[0].endsWith('/sync/relay'))
		return res.writeHead(204, { 'x-roughjam-relay': '1', 'cache-control': 'no-store' }).end()
	const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
	const page = path.endsWith('/') ? path + 'index.html' : path
	const file = join(ROOT, page)
	// Only the requested path must be public. The checkout itself may be under a hidden directory.
	if (
		!file.startsWith(ROOT) ||
		path.split(sep).some((p) => p === 'node_modules' || p.startsWith('.'))
	)
		return res.writeHead(403).end()
	try {
		const body = await readFile(fileOf(page))
		res
			.writeHead(200, {
				'content-type': MIME[extname(file)] || 'application/octet-stream',
				'cache-control': 'no-store',
			})
			.end(body)
	} catch {
		const m = path.match(/^[/\\]([jr])[/\\]([\w-]{1,48})([/\\]?)$/)
		if (m && m[3]) return res.writeHead(301, { location: `/${m[1]}/${m[2]}` }).end()
		if (m)
			return res
				.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
				.end(
					String(await readFile(join(ROOT, 'index.html'))).replace(
						'<head>',
						'<head>\n<base href="/">',
					),
				)
		res.writeHead(404).end('not found')
	}
}

function getRoom(rooms, roomId) {
	if (!rooms.has(roomId)) {
		const sockets = new Map(),
			info = new Map()
		const room = createRoom({
			now: Date.now,
			send: (id, msg) => {
				sockets.get(id)?.(JSON.stringify(msg))
			},
			peers: () => info.entries(),
			setPeer: (id, p) => info.set(id, p),
		})
		rooms.set(roomId, { room, sockets, info })
	}
	return rooms.get(roomId)
}

// Tests bind once, on loopback. Let the OS choose the port and report it only after listen succeeds.
export async function start({ port = 0, host = '127.0.0.1', lag = 0 } = {}) {
	const http = createServer(serve)
	const rooms = new Map()
	const later = (fn) => (lag ? setTimeout(fn, lag * (0.8 + Math.random() * 0.4)) : fn())
	const wss = new WebSocketServer({ server: http })
	wss.on('connection', (ws, req) => {
		const roomId = (new URL(req.url, 'http://x').searchParams.get('room') || '').slice(0, 64)
		const id = peerId()
		const receive = inOrder(later),
			send = inOrder(later)
		let r = null
		const join = (name) => {
			r = getRoom(rooms, name)
			r.sockets.set(id, (s) => send(() => ws.readyState === 1 && ws.send(s)))
			r.info.set(id, {})
		}
		if (roomId) join(roomId)

		ws.on('message', (raw) =>
			receive(() => {
				let m
				try {
					m = JSON.parse(raw)
				} catch {
					return
				}
				if (!r) join(String(m.room || 'open').slice(0, 64)) // legacy: room named in hello
				r.room.message(id, m, r.info.get(id))
			}),
		)
		ws.on('close', () =>
			receive(() => {
				if (!r) return
				r.sockets.delete(id)
				r.info.delete(id)
				r.room.left()
				if (r.sockets.size === 0)
					setTimeout(
						() => r.sockets.size === 0 && rooms.delete([...rooms].find(([, v]) => v === r)?.[0]),
						10 * 60_000,
					).unref()
			}),
		)
	})

	http.listen(port, host)
	await once(http, 'listening')
	return {
		port: http.address().port,
		close() {
			for (const client of wss.clients) client.terminate()
			wss.close()
			http.close()
		},
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const { port } = await start({
		port: Number(process.env.PORT || 8787),
		host: '0.0.0.0',
		lag: Number(process.env.LAG || 0),
	})
	console.log(
		`roughjam relay on http://localhost:${port}  (ws on the same port; /sync/ is the sync demo)`,
	)
}
