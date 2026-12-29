// Jam's relay lands a loop change (a chord, a key, a tempo) on a bar line. A tab has already scheduled the
// next 200 ms of notes, so the bar it picks must still be further off than that when the change arrives,
// for every tab: otherwise the bar's first notes sound in the old loop. No sound, and only a relay on this machine.
import { afterAll, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { inOrder } from '../jam/sync/lag.js'
import { SCHEDULED, createRoom, reach } from '../jam/sync/room.js'
import { createTransport } from '../jam/sync/sync.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// A room with peers at the given round trips (ms; null hasn't said), on a clock the test turns.
function roomWith(rtts, loop) {
	let now = 1_000_000
	const peers = new Map()
	const sent = []
	const room = createRoom(
		{ now: () => now, send: (id, m) => sent.push({ id, ...m }), peers: () => peers.entries(), setPeer: (id, p) => peers.set(id, p) },
		{ loop },
	)
	rtts.forEach((rtt, i) => {
		const id = `p${i}`
		peers.set(id, {})
		room.message(id, { t: 'hello' }, peers.get(id))
		if (rtt !== null) room.message(id, { t: 'ping', c0: 0, rtt }, peers.get(id))
	})
	return {
		room,
		peers,
		// a loop change arriving at the relay at `t`: the bar line it lands on
		change(t, patch) {
			now = t
			sent.length = 0
			room.message('p0', { t: 'loop', ...patch }, peers.get('p0'))
			return sent.find((m) => m.t === 'loop').at
		},
	}
}

test('a quick switch from Bass to Steps stays in order even when the second edit has less simulated lag', () => {
	const { room, peers } = roomWith([null])
	const timers = []
	const receive = inOrder((fire) => timers.push(fire))
	for (const instrument of ['bass', 'steps'])
		receive(() => room.message('p0', { t: 'edit', seat: 'seat1', at: 1_002_500, data: { instrument } }, peers.get('p0')))
	timers[1]()
	expect(room.state.seats.seat1).toBeUndefined()
	timers[0]()
	expect(room.state.seats.seat1).toMatchObject({ rev: 2, data: { instrument: 'steps' } })
})

test('a loop change lands on the first bar line every peer can still schedule, near or far', () => {
	const loop = { bpm: 96, beatsPerBar: 4, bars: 4, origin: 1_000_000 }
	const bar = 2500
	for (const rtts of [
		[null, null],
		[20, 30],
		[20, 160],
		[40, 400],
		[20, null, 250],
	]) {
		const { change } = roomWith(rtts, loop)
		const far = Math.max(...rtts.map((r) => (r ?? 0) / 2))
		// every phase of the bar, a few bars in
		for (let t = 1_005_000; t < 1_005_000 + bar; t += 7) {
			const at = change(t, { chords: [0, 5, 3, 4] })
			expect((at - loop.origin) % bar).toBe(0)
			// it reaches a peer after its one-way trip, a half slower than measured on a bad packet; by then that
			// peer has scheduled 200 ms on
			for (const rtt of rtts) expect(at - (t + ((rtt ?? 0) / 2) * 1.5)).toBeGreaterThanOrEqual(SCHEDULED)
			// and it is the first such bar line, not one later
			expect(at - bar).toBeLessThan(t + SCHEDULED + reach(far))
		}
	}
})

test('a peer cannot hold the room back by claiming to be far, and nonsense is not a distance', () => {
	const loop = { bpm: 96, beatsPerBar: 4, bars: 4, origin: 1_000_000 }
	// 600 ms before a bar line: near peers get that one
	const t = 1_006_900
	const near = roomWith([20], loop).change(t, { chords: [0, 5, 3, 4] })
	expect(near).toBe(1_007_500)
	for (const rtt of [-50, 'soon', NaN, Infinity]) expect(roomWith([20, rtt], loop).change(t, { chords: [0, 5, 3, 4] })).toBe(near)
	// A claim of a million seconds counts as 300 ms one way, 690 ms of lead: the bar after, and no later.
	expect(roomWith([20, 1e9], loop).change(t, { chords: [0, 5, 3, 4] })).toBe(near + 2500)
	expect(SCHEDULED + reach(300)).toBe(690)
})

// A relay on this machine, 100 ms (±20%) each way, and two tabs' transports talking to it.
// a port nothing else holds: on a taken one the relay dies unheard, and the tabs talk to whoever is there
const probe = createServer().listen(0)
await once(probe, 'listening')
const PORT = probe.address().port
probe.close()
let relay
const tabs = []
afterAll(() => {
	for (const t of tabs) t.close()
	relay?.kill()
})

test('over a slow relay, the change reaches both tabs before either has scheduled its bar', async () => {
	relay = spawn('node', [new URL('../jam/sync/server.js', import.meta.url).pathname], {
		env: { ...process.env, PORT, LAG: 100 },
		stdio: 'ignore',
	})
	globalThis.location ??= { href: `http://localhost:${PORT}/` }
	await sleep(500)
	const open = (name) => {
		const t = createTransport({ url: `ws://localhost:${PORT}`, room: `relay-test-${process.pid}`, name })
		tabs.push(t)
		// what the tab knew when the change arrived: its bar line, and how far off that was
		t.heard = []
		const setLoop = t.clock.setLoop
		t.clock.setLoop = (loop, from) => {
			if (from > 0) t.heard.push({ at: from, ahead: from - t.clock.now(), chords: loop.chords })
			return setLoop(loop, from)
		}
		return t
	}
	const a = open('a')
	const b = open('b')
	// clocks lock on the relay's, and the relay has heard how far each is
	await sleep(3600)
	expect(a.debug()).toMatchObject({ connected: true, locked: true, peers: 2 })
	expect(b.debug().locked).toBe(true)
	const rtt = a.clock.stats().rtt
	expect(rtt).toBeGreaterThan(150)
	// a faster loop, so a bar is a second
	a.setLoop({ bpm: 240 })
	await sleep(1800)
	expect(b.clock.loopAt().bpm).toBe(240)
	for (const tab of [a, b]) tab.heard.length = 0
	// The worst moment: the change gets to the relay about 195 ms before a bar line. That bar is too close
	// for tabs 100 ms away, so it must be the one after.
	const line = a.clock.nextBar(a.clock.now() + 400)
	await sleep(line - 195 - rtt / 2 - a.clock.now())
	a.setLoop({ chords: [0, 5, 3, 4] })
	await sleep(700)
	for (const tab of [a, b]) {
		expect(tab.heard).toHaveLength(1)
		const [{ at, ahead, chords }] = tab.heard
		expect(chords).toEqual([0, 5, 3, 4])
		expect(at).toBe(line + 1000)
		expect(ahead).toBeGreaterThanOrEqual(SCHEDULED)
	}
}, 15_000)
