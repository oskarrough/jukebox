// A private WebSocket relay per test. Use the same room protocol as the Worker, with optional one-way latency.
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import { createRoom, peerId } from '../src/loopjam/protocol.js'

// Simulate one direction of one WebSocket. A short delay behind a long one can catch
// up, never overtake: the room numbers edits in the order they arrive.
export function inOrder(later) {
	const queue = []
	return (deliver) => {
		const entry = { deliver, ready: false }
		queue.push(entry)
		later(() => {
			entry.ready = true
			while (queue[0]?.ready) queue.shift().deliver()
		})
	}
}

export async function start({ lag = 0 } = {}) {
	const rooms = new Map()
	const later = (fn) => (lag ? setTimeout(fn, lag * (0.8 + Math.random() * 0.4)) : fn())
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/sync/ws' })
	server.on('connection', (ws, req) => {
		const key = new URL(req.url, 'http://localhost').searchParams.get('room')
		if (!rooms.has(key)) {
			const sockets = new Map(),
				info = new Map()
			const room = createRoom({
				now: Date.now,
				send: (id, msg) => sockets.get(id)?.(JSON.stringify(msg)),
				peers: () => info.entries(),
				setPeer: (id, p) => info.set(id, p),
			})
			rooms.set(key, { sockets, info, room })
		}
		const { sockets, info, room } = rooms.get(key)
		const id = peerId(),
			receive = inOrder(later),
			send = inOrder(later)
		sockets.set(id, (s) => send(() => ws.readyState === 1 && ws.send(s)))
		info.set(id, {})
		ws.on('message', (raw) => receive(() => room.message(id, JSON.parse(raw), info.get(id))))
		ws.on('close', () =>
			receive(() => {
				sockets.delete(id)
				info.delete(id)
				room.left()
			}),
		)
	})
	await once(server, 'listening')
	return {
		port: server.address().port,
		close() {
			for (const client of server.clients) client.terminate()
			server.close()
		},
	}
}
