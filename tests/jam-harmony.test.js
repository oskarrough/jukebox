// Jam schedules notes a little ahead of when they sound. A chord that changes on a bar line belongs to
// the notes from that bar line on, and to none before it, while what's drawn still shows the loop playing now.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { loopTimeline } from '../jam/sync/sync.js'
import { createEngine } from '../jam/src/engine.js'
import { registry } from '../jam/src/instruments/index.js'
import { kit } from '../jam/src/instruments/lib/kit.js'

// Any audio node, param or buffer: every call and property is another one, and it counts as zero.
const anything = () =>
	new Proxy(function () {}, {
		get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : anything()),
		set: () => true,
		apply: () => anything(),
		construct: () => anything(),
	})
const wall = () => performance.timeOrigin + performance.now()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const globals = ['window', 'document']
const before = globals.map((k) => globalThis[k])

let audio
beforeAll(() => {
	const t0 = wall()
	// an audio clock that runs with the wall clock, zero at t0
	audio = new Proxy(function () {}, { get: (_, key) => (key === 'currentTime' ? (wall() - t0) / 1000 : anything()), set: () => true })
	audio.t0 = t0
	globalThis.window = {
		AudioContext: function () {
			return audio
		},
	}
	globalThis.document = { createElement: anything() }
})
afterAll(() => globals.forEach((k, i) => (globalThis[k] = before[i])))

test('a chord change lands on the bar line: the notes before keep the old chord, the downbeat has the new', async () => {
	const t0 = wall()
	const timeline = loopTimeline(wall)
	const clock = { ...timeline, now: wall, toAudio: (_, ms) => (ms - t0) / 1000 }
	const transport = { clock, on() {}, edit() {} }
	// 240 bpm: a step is 62.5 ms, a bar one second
	const first = { bpm: 240, beatsPerBar: 4, bars: 4, root: 'A', scale: 'minor pent', chords: [0, 0, 0, 0], origin: t0 }
	timeline.setLoop(first)
	// A seat that asks for its chord and its root the way Strum and Bass do, on every step.
	const heard = []
	registry.set('probe', {
		id: 'probe',
		params: {},
		create: ({ audio, clock: seat }) => ({
			state: null,
			setState() {},
			step(i, time) {
				const abs = Math.round((time - seat.startTime) / seat.stepDur)
				heard.push({ ms: Math.round(time * 1000), i, chord: kit(audio).chord(abs).name, root: kit(audio).degree(0), asked: wall() - t0 })
			},
		}),
	})
	const engine = createEngine(transport, { seatIds: ['a'], instruments: ['probe'] })
	engine.setSound(true)
	try {
		// Bar 2 starts at 1000 ms. Its new chord and key are known 300 ms before, as a transport tells it.
		await sleep(700 - (wall() - t0))
		timeline.setLoop({ ...first, root: 'C', chords: [0, 3, 3, 3] }, t0 + 1000)
		// Inside the lookahead (200 ms) and after the 'loop' notice (120 ms before): the downbeat is already
		// scheduled, and what's drawn is still in the old bar.
		await sleep(930 - (wall() - t0))
		const drawn = { chord: kit(audio).chord(15).name, bpm: engine.seats[0].clock.bpm, loop: engine.loop() }
		await sleep(1300 - (wall() - t0))
		const step = (i) => heard.find((h) => h.i === i)
		// every step once, none skipped
		expect(heard.map((h) => h.i)).toEqual(heard.map((_, k) => heard[0].i + k))
		for (const h of heard) expect([h.ms, h.chord, h.root]).toEqual(h.ms < 1000 ? [h.ms, 'i', 57] : [h.ms, 'iv', 48])
		// the last note of the old bar and the downbeat, both scheduled before the bar line
		expect(step(15)).toMatchObject({ ms: 938, chord: 'i' })
		expect(step(16)).toMatchObject({ ms: 1000, chord: 'iv' })
		expect(step(16).asked).toBeLessThan(1000)
		expect(drawn).toEqual({ chord: 'i', bpm: 240, loop: first })
		expect(engine.stats.staleLoops).toBe(0)
	} finally {
		engine.setSound(false)
		registry.delete('probe')
	}
})
