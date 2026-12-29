// Sweep under a host’s own sounds, pressed and stepped as Jam steps it. See held-audio.test.js for the rendered filter.
import { expect, test } from 'bun:test'
import sweep from '../jam/src/instruments/sweep.js'
import { SLOTS, val } from '../jam/src/instruments/lib/util.js'

const DUR = 0.125
const STEPS = 16
const AHEAD = 0.05

// A param or node that remembers what it was asked; making an oscillator is an error.
const param = (value) => {
	const calls = []
	const p = { value, calls }
	for (const name of ['setValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) p[name] = (...a) => calls.push([name, ...a])
	return p
}
function setup({ playing = true, ...more } = {}) {
	const filters = []
	const audio = {
		currentTime: 0,
		sampleRate: 100,
		createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }), // the kit's noise
		createBiquadFilter: () => (filters.push({ frequency: param(0), Q: param(0), connect() {} }), filters.at(-1)),
		createGain: () => ({ gain: param(1), connect() {} }),
	}
	const clock = {
		steps: STEPS,
		stepDur: DUR,
		startTime: 0,
		playing,
		now: () => audio.currentTime,
		pos: () => (audio.currentTime / DUR) % STEPS,
	}
	const params = Object.fromEntries(Object.entries(sweep.params).map(([k, spec]) => [k, val(spec)]))
	const notes = []
	const host = { as: 'held' }
	const strikes = []
	const previews = []
	const surface = sweep.create({
		audio,
		clock,
		params,
		interpretation: () => host.as,
		playNote: (n) => strikes.push(n),
		previewNote: (n) => previews.push(n),
		holdNote(start) {
			const note = { start, sets: [], ends: [] }
			notes.push(note)
			return { set: (changes, time) => note.sets.push({ ...changes, time }), end: (time) => note.ends.push(time) }
		},
		...more,
	})
	let next = 0
	const until = (time) => {
		for (; next * DUR - AHEAD <= time; next++) {
			audio.currentTime = Math.max(0, next * DUR - AHEAD)
			surface.step(next % STEPS, next * DUR, DUR)
		}
		audio.currentTime = time
	}
	const point = (type, x, y, more) => surface.pointer({ type, x, y, w: 400, h: 400, ...more })
	const live = () => notes.filter((n) => !n.ends.length)
	return { audio, clock, params, surface, notes, strikes, previews, filters, host, until, point, live }
}
const moves = (f) => ({ auto: Array.from({ length: SLOTS }, (_, s) => f(s)) })

test('an empty sheet holds nothing and makes no filter', () => {
	const { notes, filters, until } = setup()
	until(4)
	expect([notes.length, filters.length]).toEqual([0, 0])
})

test('a minute of moving is three notes and one filter, bent only by a new chord', () => {
	const { surface, notes, filters, until, point, live } = setup()
	point('down', 0.5, 0.5)
	for (let i = 1; i < 200; i++) {
		until(i * 0.01)
		point('move', 0.5 + 0.4 * Math.sin(i / 9), 0.5 + 0.4 * Math.cos(i / 7))
	}
	point('up', 0.5, 0.5)
	expect(surface.state.auto.filter(Boolean).length).toBeGreaterThan(SLOTS * 0.9)
	until(60)
	expect([notes.length, live().length, filters.length]).toEqual([3, 3, 1])
	expect(notes[0].sets.length).toBeGreaterThan(0)
	for (const n of notes) for (const { time, ...changes } of n.sets) expect(Object.keys(changes)).toEqual(['midi'])
})

test('your hand drops moves already sent ahead, and is where the filter goes', () => {
	const { surface, filters, until, point } = setup()
	surface.setState(moves(() => [0.9, 0]))
	until(0.5)
	const { calls } = filters[0].frequency
	const before = calls.length
	point('down', 1, 0)
	expect(calls.slice(before)).toEqual([
		['cancelScheduledValues', 0.5],
		['setTargetAtTime', expect.closeTo(60 * 2 ** 7.5), 0.5, 0.015],
	])
	until(1)
	expect(calls.length).toBe(before + 2) // nothing replays under your finger
})

test('clearing, rubbing it all out, Stop, another sound and disposal let go of all three, once', () => {
	const ways = {
		clear: ({ surface }) => surface.clear(),
		pause: ({ surface }) => surface.pause(),
		dispose: ({ surface }) => surface.dispose(),
		rub: ({ point }) => {
			point('down', 0, 0.5, { alt: true })
			point('move', 1, 0.5, { alt: true })
			point('up', 1, 0.5, { alt: true })
		},
		sound: ({ host, until }) => {
			host.as = 'struck'
			until(1.2)
		},
	}
	for (const way of Object.values(ways)) {
		const s = setup()
		s.surface.setState(moves((i) => (i % 2 ? [0.3, 0.5] : null)))
		s.until(1)
		expect(s.live().length).toBe(3)
		way(s)
		way(s)
		expect(s.notes.map((n) => n.ends.length)).toEqual([1, 1, 1])
	}
	const { surface, point, live } = setup()
	point('down', 0.5, 0.5)
	surface.clear()
	point('move', 0.6, 0.5)
	expect([live().length, surface.state.auto.some(Boolean)]).toEqual([0, false])
})

test('after Stop the next step takes it up again through a new filter; stopped, it sounds only under your finger', () => {
	const { surface, clock, notes, filters, until, point, live } = setup()
	surface.setState(moves(() => [0.3, 0.5]))
	until(1)
	clock.playing = false
	surface.pause()
	for (const end of ['up', 'cancel']) {
		point('down', 0.5, 0.5)
		expect(live().length).toBe(3)
		point(end, 0.5, 0.5)
		expect(live().length).toBe(0)
	}
	point('down', 0.5, 0.5)
	point('cancel', 0.5, 0.5, { alt: true })
	expect(live().length).toBe(0)
	clock.playing = true
	until(1.5)
	expect([notes.length, live().length, filters.length]).toEqual([15, 3, 5])
})

test("the host's chord is the one held, and a rest lets go", () => {
	const chord = (abs) => (abs < 8 ? { tones: [50, 53, 57, 60, 64] } : abs < 12 ? null : { tones: [48, 52, 55, 59, 62] })
	const { surface, params, notes, until, live } = setup({ chord })
	params.octave = 0
	surface.setState(moves(() => [0.3, 0.5]))
	until(0.8)
	expect(notes.map((n) => n.start.midi)).toEqual([50, 53, 57])
	until(1.2)
	expect(live()).toEqual([])
	until(1.6)
	expect(live().map((n) => n.start.midi)).toEqual([48, 52, 55])
})

test('struck: the chord once on each beat through the one filter, and nothing from an empty sheet', () => {
	const { surface, notes, strikes, previews, filters, host, until, point } = setup()
	host.as = 'struck'
	until(0.9)
	expect([strikes.length, filters.length]).toEqual([0, 0])
	// pressed and swept while it plays: heard on the beats, not on the press or the moves
	point('down', 0.5, 0.5)
	for (let i = 1; i < 50; i++) {
		until(0.9 + i / 50)
		point('move', 0.5, 0.5 + i / 200)
	}
	point('up', 0.5, 0.7)
	expect(previews).toEqual([])
	expect(strikes.map((n) => n.step)).toEqual([8, 8, 8, 12, 12, 12])
	expect(new Set(strikes.slice(0, 3).map((n) => n.midi)).size).toBe(3)
	until(8)
	expect(strikes.length % 3).toBe(0)
	const beats = strikes.filter((_, i) => i % 3 === 0).map((n) => n.time)
	for (let i = 1; i < beats.length; i++) expect(beats[i] - beats[i - 1]).toBeCloseTo(4 * DUR)
	expect(new Set(strikes.map((n) => n.through)).size).toBe(1)
	expect(notes).toEqual([])
	expect(surface.state.auto.some(Boolean)).toBe(true)
})

test('hits are one a beat, over a rest too', () => {
	const { surface, strikes, host, until } = setup({ chord: () => null })
	host.as = 'hits'
	surface.setState(moves(() => [0.3, 0.5]))
	until(1.9)
	expect(strikes.map((n) => [n.step, 'midi' in n])).toEqual([0, 4, 8, 12].map((s) => [s, false]))
})

test('stopped, a press strikes at once and only once, and pressing Play straight after does not double it', () => {
	const { audio, clock, surface, strikes, previews, host, point } = setup({ playing: false })
	host.as = 'struck'
	point('down', 0.5, 0.5)
	for (let i = 0; i < 20; i++) point('move', 0.5, 0.5 + i / 50)
	expect([previews.length, strikes.length]).toEqual([3, 0])
	audio.currentTime = 0.05
	clock.playing = true
	clock.startTime = 0.1
	for (let i = 0; i < 5; i++) surface.step(i, 0.1 + i * DUR, DUR)
	expect(strikes.map((n) => n.step)).toEqual([4, 4, 4])
	expect(strikes[0].through).toBe(previews[0].through)
})

test('each silence, Stop and change of sound starts a new filter, and two sheets never share one', () => {
	const a = setup()
	const b = setup()
	const used = []
	for (const s of [a, b]) {
		s.surface.setState(moves(() => [0.3, 0.5]))
		s.until(0.4)
		used.push(s.notes.at(-1).start.through)
		s.surface.pause()
		s.host.as = 'struck'
		s.until(1.2)
		used.push(s.strikes.at(-1).through)
		s.host.as = 'hits' // told of no pause
		s.until(1.9)
		used.push(s.strikes.at(-1).through)
	}
	expect(new Set(used).size).toBe(6)
	expect(new Set(used.map((t) => t.output)).size).toBe(6)
	expect([a.live().length, b.live().length]).toEqual([0, 0])
})

test('a drawing put back before there is a clock to play it stays silent, with or without holdNote', () => {
	for (const held of [true, false]) {
		const told = []
		const clock = { steps: 64 }
		const { audio, params } = setup()
		const surface = sweep.create({
			audio,
			clock,
			params,
			playNote: (n) => told.push(n),
			...(held && { holdNote: (n) => void told.push(n) }),
		})
		surface.setState({ auto: Array(SLOTS).fill([0.3, 0.5]) })
		surface.clear()
		surface.setState({ auto: Array(SLOTS).fill([0.3, 0.5]) })
		expect(told).toEqual([])
		Object.assign(clock, { startTime: 0, stepDur: DUR })
		surface.step(0, 0, DUR)
		expect(told.length).toBeGreaterThan(0)
	}
})
