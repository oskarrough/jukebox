// Jam's relay lands a loop change (a chord, a key, a tempo) on a bar line. A tab has already scheduled the
// next 200 ms of notes, so the bar it picks must still be further off than that when the change arrives,
// for every tab: otherwise the bar's first notes sound in the old loop. No sound, and only a relay on this machine.
import { expect, test } from 'bun:test'
import { inOrder } from '../jam/sync/lag.js'
import { PROTOCOL, SCHEDULED, createRoom, reach } from '../jam/sync/room.js'
import { createTransport } from '../jam/sync/sync.js'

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
		room.message(id, { t: 'hello', protocol: PROTOCOL }, peers.get(id))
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

// The public 'loop' event fires just before playback, not when the change arrives.
function observe(clock) {
	const changes = []
	const { setLoop } = clock
	clock.setLoop = (loop, at) => {
		changes.push({ loop, at, received: clock.now() })
		setLoop(loop, at)
	}
	return { clock, changes }
}

test('a late chord change skips exactly one bar for both players, with time to schedule', async () => {
	const deadline = performance.now() + 12_000 // leave room for the bar, delivery window and teardown
	let port
	const relay = Bun.spawn(['node', `${import.meta.dir}/jam-relay-server.js`], {
		env: { ...process.env, PORT: '0', LAG: '100' },
		stdout: 'ignore',
		stderr: 'inherit',
		serialization: 'json',
		ipc(value) {
			port = value
		},
	})
	async function until(description, ready) {
		while (!ready()) {
			if (relay.exitCode !== null) throw new Error(`Relay exited while waiting for ${description}`)
			if (performance.now() > deadline) throw new Error(`Timed out waiting for ${description}`)
			await Bun.sleep(10)
		}
	}

	const room = crypto.randomUUID()
	const players = []
	function join(name) {
		const url = `ws://127.0.0.1:${port}/sync/relay`
		// The browser transport resolves its URL against location.href on connect.
		const needsLocation = !('location' in globalThis)
		if (needsLocation) globalThis.location = { href: url }
		try {
			const player = createTransport({ name, room, url })
			players.push(player)
			return player
		} finally {
			if (needsLocation) delete globalThis.location
		}
	}

	try {
		await until('relay', () => port)
		const sender = join('sender')
		const receiver = join('receiver')
		await until('clock lock and both peers', () => sender.peers.length === 2 && players.every((p) => p.clock.stats().locked))
		expect(sender.debug()).toMatchObject({ connected: true, peers: 2, locked: true })
		expect(receiver.debug().locked).toBe(true)

		sender.setLoop({ bpm: 240 })
		await until('240 BPM on both current loops', () => players.every((p) => p.clock.loopAt().bpm === 240))
		for (const { clock } of players) {
			expect(clock.loopAt()).toMatchObject({ bpm: 240, beatsPerBar: 4 })
			expect(clock.barMs(clock.loopAt())).toBe(1000)
		}

		const deliveries = players.map(({ clock }) => observe(clock))
		const { clock } = sender
		const { rtt } = sender.debug()
		expect(rtt).toBeGreaterThan(150)
		const lead = 195 + rtt / 2
		const bar = clock.nextBar(clock.now() + lead)
		await Bun.sleep(Math.ceil(bar - lead - clock.now()))
		sender.setLoop({ chords: [0, 5, 3, 4] })
		await Bun.sleep(700) // keep recording even after both replies

		for (const { clock, changes } of deliveries) {
			expect(changes).toHaveLength(1)
			const [{ loop, at, received }] = changes
			expect(loop.chords).toEqual([0, 5, 3, 4])
			expect(at).toBe(bar + 1000)
			expect(at - received).toBeGreaterThanOrEqual(SCHEDULED)
			expect(clock.loopAt(at - 1).chords).not.toEqual(loop.chords)
			expect(clock.loopAt(at).chords).toEqual(loop.chords)
		}
	} finally {
		for (const player of players) player.close()
		relay.kill()
		await relay.exited
	}
}, 15_000)
