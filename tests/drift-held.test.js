// Drift under a host's own sounds, silently: pressed through its own pointer and stepped as Jam steps it, then the same
// gestures bending one of the jukebox's own sounds offline.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import drift from '../jam/src/instruments/drift.js'
import { brightness, pitchRatio, renderAll, rms } from './fixtures/held-audio.js'
import { val } from '../jam/src/instruments/lib/util.js'

const DUR = 0.125
const STEPS = 16
const AHEAD = 0.05 // how far before a step sounds it's scheduled

// A host that writes down what it's told, by note. The surface's audio throws if it builds a sound of its own.
function setup({ playing = true, as = 'held' } = {}) {
	const audio = {
		currentTime: 0,
		sampleRate: 100,
		createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }), // the kit's noise
	}
	const clock = {
		steps: STEPS,
		stepDur: DUR,
		startTime: 0,
		playing,
		now: () => audio.currentTime,
		pos: () => (audio.currentTime / DUR) % STEPS,
	}
	const params = Object.fromEntries(Object.entries(drift.params).map(([k, spec]) => [k, val(spec)]))
	const notes = []
	const strikes = []
	const previews = []
	const host = { as }
	const surface = drift.create({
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
	return { audio, clock, params, surface, notes, strikes, previews, host, until, point, live }
}
const told = (note, key) => note.sets.filter((s) => key in s)
const STONES = [
	{ x: 0.2, y: 0.8 },
	{ x: 0.7, y: 0.6 },
]
const two = () => {
	const s = setup()
	s.surface.setState({ stones: STONES })
	s.until(0.5)
	return s
}

test('dragging one stone slides and colours its own note, once started, and leaves the other alone', () => {
	const { surface, notes, until, point, live } = two()
	point('down', 0.2, 0.8)
	for (let i = 1; i <= 20; i++) {
		until(0.5 + i * 0.05)
		point('move', 0.2 + i * 0.02, 0.8 - i * 0.03)
	}
	point('up', 0.6, 0.2)
	until(3)
	expect(notes.length).toBe(2)
	const [moved, still] = notes
	const midis = [moved.start.midi, ...told(moved, 'midi').map((s) => s.midi)]
	expect(midis.length).toBe(5) // four scale notes along, not one for each move
	expect(midis).toEqual(midis.toSorted((a, b) => a - b))
	expect(told(moved, 'tone').at(-1).tone).toBeCloseTo(0.8)
	// the hand isn't kept waiting by the breath, which goes out a step ahead
	expect(told(moved, 'tone')[0].time).toBeCloseTo(0.55)
	expect(still.sets.every((s) => Object.keys(s).join() === 'level,time')).toBe(true)
	expect(live().length).toBe(2)
	expect(surface.state).toEqual({ stones: [{ x: expect.closeTo(0.6), y: expect.closeTo(0.2) }, STONES[1]] })
})

test('lifting, erasing, a sixth stone, clearing, Stop and disposal each let go of exactly what they should, once', () => {
	const lifted = two()
	lifted.point('down', 0.2, 0.8)
	lifted.point('up', 0.2, 0.8)
	expect(lifted.notes.map((n) => n.ends)).toEqual([[0.5], []])

	const erased = two()
	erased.point('down', 0.2, 0.8, { alt: true })
	erased.until(1)
	expect(erased.notes.map((n) => n.ends)).toEqual([[0.5], []]) // the one left isn't started again or bent
	expect(told(erased.notes[1], 'midi')).toEqual([])

	const sixth = two()
	for (const x of [0.1, 0.3, 0.45, 0.9]) {
		sixth.point('down', x, 0.1)
		sixth.point('up', x, 0.1)
	}
	expect(sixth.notes.map((n) => n.ends.length)).toEqual([1, 0, 0, 0, 0, 0])

	for (const how of ['clear', 'pause', 'dispose']) {
		const { surface, notes, point } = two()
		point('down', 0.2, 0.8)
		surface[how]()
		surface[how]()
		expect(notes.map((n) => n.ends)).toEqual([[0.5], [0.5]])
	}
	const cleared = two()
	cleared.point('down', 0.2, 0.8)
	cleared.surface.clear()
	cleared.point('move', 0.5, 0.5)
	cleared.point('up', 0.5, 0.5)
	expect(cleared.live()).toEqual([])
})

test('after Stop the next step takes the stones up again, as they lie', () => {
	const { surface, clock, notes, until, live } = two()
	clock.playing = false
	surface.pause()
	expect(live()).toEqual([])
	clock.playing = true
	until(1)
	expect(notes.length).toBe(4)
	expect(live().map((n) => n.start.midi)).toEqual(notes.slice(0, 2).map((n) => n.start.midi))
})

test('with the clock stopped you hear the stone under your finger, until you let go or the press is lost', () => {
	for (const end of ['up', 'cancel']) {
		const { surface, notes, point, live } = setup({ playing: false })
		surface.setState({ stones: STONES })
		expect(notes).toEqual([])
		point('down', 0.4, 0.3)
		point('move', 0.6, 0.3)
		expect(live().length).toBe(1)
		expect(told(notes[0], 'midi').length).toBeGreaterThan(0)
		point(end, 0.6, 0.3)
		expect([notes.length, live().length, surface.state.stones.length]).toEqual([1, 0, 3])
	}
	const { surface, notes, point, live } = setup({ playing: false })
	surface.setState({ stones: STONES })
	point('down', 0.2, 0.8)
	point('cancel', 0.2, 0.8, { alt: true })
	expect([notes.length, live().length, surface.state.stones.length]).toEqual([1, 0, 2])
})

test('undo or another player moving a stone bends it; a new range bends without a touch', () => {
	const { surface, params, notes, until } = two()
	surface.setState({ stones: [{ x: 0.4, y: 0.5 }, STONES[1]] })
	expect(notes.length).toBe(2)
	expect(told(notes[0], 'midi').length).toBe(1)
	expect(told(notes[1], 'midi')).toEqual([])
	surface.setState({ stones: [STONES[1]] })
	expect(notes.map((n) => n.ends.length)).toEqual([1, 0])
	params.range = 16
	until(1)
	expect(told(notes[1], 'midi').length).toBe(1)
	expect(notes.length).toBe(2)
})

test('struck: each stone once a loop at the crest of its breath, in turn, and a drag waits for the next', () => {
	const { surface, notes, strikes, previews, until, point } = setup({ as: 'struck' })
	surface.setState({ stones: [...STONES, { x: 0.5, y: 0 }] })
	until(4 - AHEAD - 0.01) // two loops
	const at = strikes.map((n) => n.time / DUR)
	for (const [i, step] of [8, 8 / 3, 40 / 3]
		.toSorted((a, b) => a - b)
		.flatMap((s, i) => [
			[i, s],
			[i + 3, s + STEPS],
		]))
		expect(at[i]).toBeCloseTo(step)
	expect(strikes.length).toBe(6)
	const loudness = (x) => strikes.find((n) => n.x === x).velocity
	expect(loudness(0.5)).toBeGreaterThan(loudness(0.2))
	expect(notes).toEqual([])
	const first = strikes.find((n) => n.x === 0.2)
	point('down', 0.2, 0.8)
	point('move', 0.6, 0.8)
	point('up', 0.6, 0.8)
	expect([strikes.length, previews.length]).toEqual([6, 0])
	until(6 - AHEAD - 0.01)
	expect(strikes.length).toBe(9)
	expect(strikes.slice(6).find((n) => n.x === 0.6).midi).toBeGreaterThan(first.midi)
	// a fresh stone is heard as it lands; it moves the others' crests, and still none sounds twice in half a loop
	point('down', 0.9, 0.1)
	expect(previews.length).toBe(1)
	until(10)
	for (const x of [0.6, 0.7, 0.5]) {
		const times = strikes.filter((n) => n.x === x).map((n) => n.time / DUR)
		for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(STEPS / 2)
	}
})

test('hits: x is the step, height is how hard, and stones on one step are one hit', () => {
	const { surface, strikes, until } = setup({ as: 'hits' })
	surface.setState({
		stones: [
			{ x: 0.25, y: 0.9 },
			{ x: 0.26, y: 0.2 },
			{ x: 1, y: 0.5 },
		],
	})
	until(2 - AHEAD - 0.01)
	expect(strikes.map((n) => [n.step, n.time])).toEqual([
		[4, 4 * DUR],
		[15, 15 * DUR],
	])
	expect(strikes[0].y).toBe(0.2)
	expect(strikes[0].velocity).toBeGreaterThan(strikes[1].velocity)
	expect('midi' in strikes[0]).toBe(false)
})

test('a change of sound lets go of what is held before anything is struck, and back again', () => {
	const { host, notes, strikes, until, live } = two()
	host.as = 'struck'
	until(2.5)
	expect([notes.length, live().length]).toEqual([2, 0])
	expect(strikes.length).toBeGreaterThan(1)
	host.as = 'held'
	until(3)
	expect(live().length).toBe(2)
})

test('a host with only playNote gets strikes', () => {
	const strikes = []
	const { audio, clock, params } = setup()
	const surface = drift.create({ audio, clock, params, playNote: (n) => strikes.push(n) })
	surface.setState({ stones: STONES })
	for (let i = 0; i < STEPS; i++) surface.step(i, i * DUR, DUR)
	expect(strikes.map((n) => [n.interpretation, n.step])).toEqual([
		['struck', 0],
		['struck', 8],
	])
})

test('a drawing put back before there is a clock to play it stays silent, with or without holdNote', () => {
	for (const held of [true, false]) {
		const told = []
		const clock = { steps: 64 }
		const { audio, params } = setup()
		const surface = drift.create({
			audio,
			clock,
			params,
			playNote: (n) => told.push(n),
			...(held && { holdNote: (n) => void told.push(n) }),
		})
		surface.setState({ stones: STONES })
		surface.clear()
		surface.setState({ stones: STONES })
		expect(told).toEqual([])
		Object.assign(clock, { startTime: 0, stepDur: DUR })
		surface.step(0, 0, DUR)
		expect(told.length).toBeGreaterThan(0)
	}
})

// What Drift asked for, played by the jukebox's own strings through session.hold.
test('the real strings slide under one attack while the other stone holds, and nothing is left after Stop', async () => {
	const { notes, until, point, surface } = two()
	point('down', 0.2, 0.8)
	for (let i = 1; i <= 20; i++) {
		until(1 + i * 0.05)
		point('move', 0.2 + i * 0.02, 0.8 - i * 0.03)
	}
	point('up', 0.6, 0.2)
	until(3.5)
	surface.pause()
	// Replay the surface's timestamped gestures. Pointer moves are not audio-clock suspensions.
	const tracks = await renderAll(
		5,
		notes.map(({ start, sets, ends }) => ({ openSession }) => {
			const h = openSession('strings').hold(start)
			for (const { time, ...changes } of sets) h.set(changes, time)
			h.end(ends[0])
			return {
				initMidi: start.midi,
				finalMidi: sets.findLast((s) => 'midi' in s)?.midi ?? start.midi,
			}
		}),
	)
	const [movingSamples, stationarySamples] = tracks.map((t) => t.samples)
	const [movingNote, stationaryNote] = tracks.map((t) => ({ ...t.extra, oscs: t.oscs }))
	expect(notes).toHaveLength(2)
	expect(movingNote.oscs).toBeGreaterThan(0)
	expect(movingNote.oscs).toBe(stationaryNote.oscs)

	// Moving stone: higher final pitch, >5x pitch dominance before & after, >2x brightness.
	expect(movingNote.finalMidi).toBeGreaterThan(movingNote.initMidi)
	expect(pitchRatio(movingSamples, 0.6, 0.95, movingNote.initMidi, movingNote.finalMidi, 15)).toBeGreaterThan(5)
	expect(pitchRatio(movingSamples, 2.8, 3.4, movingNote.finalMidi, movingNote.initMidi, 15)).toBeGreaterThan(5)
	expect(brightness(movingSamples, 2.8, 3.4) / brightness(movingSamples, 0.6, 0.95)).toBeGreaterThan(2)

	// Stationary stone: unchanged pitch, stable brightness ratio within 0.5 of 1.
	expect(stationaryNote.finalMidi).toBe(stationaryNote.initMidi)
	expect(Math.abs(brightness(stationarySamples, 2.8, 3.4) / brightness(stationarySamples, 0.6, 0.95) - 1)).toBeLessThan(0.5)

	// Both notes: positive level on every 50 ms window in 1–2, decayed < 1/1000 by 4.5–5.
	for (const samples of [movingSamples, stationarySamples]) {
		for (let k = 0; k < 20; k++) {
			expect(rms(samples, 1 + k * 0.05, 1 + (k + 1) * 0.05)).toBeGreaterThan(0)
		}
		const active = rms(samples, 0.6, 3.4)
		expect(active).toBeGreaterThan(0.01)
		expect(rms(samples, 4.5, 5)).toBeLessThan(active / 1000)
	}
})

test("Jam's own Drift still builds its own voices and keeps the same state", () => {
	const audio = new OfflineAudioContext(2, 1, 44100)
	let voices = 0
	const make = audio.createOscillator.bind(audio)
	audio.createOscillator = () => (voices++, make())
	const params = Object.fromEntries(Object.entries(drift.params).map(([k, spec]) => [k, val(spec)]))
	const clock = { steps: STEPS, stepDur: DUR, startTime: 0 }
	const surface = drift.create({ audio, out: audio.destination, clock, params })
	surface.setState({ stones: STONES })
	surface.step(0, 0, DUR)
	expect(voices).toBe(4)
	expect(surface.state).toEqual({ stones: STONES })
	surface.dispose()
})
