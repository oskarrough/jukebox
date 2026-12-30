import { expect, test } from 'bun:test'
import { PROTOCOL, createRoom } from '../src/loopjam/protocol.js'
import { seatHistory } from '../src/loopjam/client.js'

function joined() {
	const peers = new Map()
	const sent = []
	const room = createRoom({
		now: () => 1e6,
		send: (id, m) => sent.push({ id, ...m }),
		peers: () => peers.entries(),
		setPeer: (id, p) => peers.set(id, p),
	})
	room.message('p0', { t: 'hello', protocol: PROTOCOL })
	return { room, peers, sent }
}

const steps = { state: { v: 2, len: 16, s: Array(16).fill(0) }, params: { octave: -1 } }
const bass = { instrument: 'bass', state: { riff: '0.5.', ink: '0000' }, params: {} }

test('a switch and a mute on one bar: only the switch carries drawings, but the next player gets both', () => {
	const { room, peers, sent } = joined()
	const history = seatHistory({ now: () => 1e6, toLocal: () => performance.now() + 1000 }, () => false)
	const seat = 'seat1'
	const edit = (data) => {
		room.message('p0', { t: 'edit', seat, data, at: 1_002_500 }, peers.get('p0'))
		const last = sent.at(-1)
		history.record(seat, { ...last })
		return last.data
	}
	try {
		expect(edit({ ...bass, drawings: { steps } }).drawings).toEqual({ steps })
		expect(edit({ ...bass, mute: true })).not.toHaveProperty('drawings')
		const full = { ...bass, mute: true, drawings: { steps } }
		expect(history.seatAt(seat, 1_002_500)).toEqual(full)
		room.message('late', { t: 'hello', protocol: PROTOCOL })
		expect(sent.find((m) => m.t === 'welcome' && m.id === 'late').seats[seat].data).toEqual(full)
		edit({ ...bass, drawings: {} })
		edit(bass)
		expect(history.seatAt(seat, 1_002_500).drawings).toEqual({})
		expect(room.state.seats[seat].data.drawings).toEqual({})
	} finally {
		history.close()
	}
})

test('an old hello and a socket that slept through the upgrade can neither join nor change the room', () => {
	const { room, peers, sent } = joined()
	const before = structuredClone(room.state)
	room.message('old', { t: 'hello' })
	expect(sent.at(-1)).toMatchObject({ t: 'reload', id: 'old' })
	expect(peers.has('old')).toBe(false)
	peers.set('old', { joined: true })
	room.message('old', { t: 'edit', seat: 'seat1', data: bass }, peers.get('old'))
	room.message('old', { t: 'loop', bpm: 200 }, peers.get('old'))
	expect(room.state).toEqual(before)
	room.message('new', { t: 'hello', protocol: PROTOCOL })
	expect(sent.at(-1).peers.map((p) => p.id)).toEqual(['p0', 'new'])
})

test('bad or oversized drawings never overwrite a track', () => {
	const { room, peers } = joined()
	const send = (drawings) => room.message('p0', { t: 'edit', seat: 'seat1', data: { ...bass, drawings } }, peers.get('p0'))
	send({ steps })
	for (const bad of [
		null,
		[],
		{ bass: steps },
		{ steps: { state: 5 } },
		{ steps: { ...steps, params: { octave: {} } } },
		{ steps: { ...steps, state: { s: Array(1000).fill('x'.repeat(100)) } } },
	])
		send(bad)
	expect(room.state.seats.seat1.rev).toBe(1)
	expect(room.state.seats.seat1.data.drawings).toEqual({ steps })
})
