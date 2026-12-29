import { expect, test } from 'bun:test'
import bloom from '../jam/src/instruments/bloom.js'
import { val } from '../jam/src/instruments/lib/util.js'

const dur = 0.125
const Am = [33, 45, 52, 60, 67, 71, 76]
const pitches = (notes) => notes.map((n) => n.midi)

// A piano only takes attacks. There is deliberately no way to stop a note or create a native oscillator.
function setup(ys, ctx = {}) {
	const audio = { currentTime: 0, sampleRate: 100, createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }) }
	const params = Object.fromEntries(Object.entries(bloom.params).map(([k, s]) => [k, val(s)]))
	const clock = { playing: true, steps: 64, startTime: 0, stepDur: dur }
	const played = [],
		previews = []
	const surface = bloom.create({ audio, params, clock, playNote: (n) => played.push(n), previewNote: (n) => previews.push(n), ...ctx })
	surface.setState({ ys: Array.from({ length: 64 }, (_, i) => ys[i] ?? null) })
	function step(i) {
		const start = played.length
		surface.step(i % clock.steps, i * dur, dur)
		return played.slice(start)
	}
	const point = (type, y, alt = false) => surface.pointer({ type, x: 0.01, y, w: 640, h: 320, alt })
	return { surface, clock, played, previews, point, step, params }
}

test('Bloom strikes the chord on entry, just the new pitches on a rise, and nothing on the way down', () => {
	const { step, played } = setup([0.8, 0.7, 0.69, 0.5, 0.49, 0.28, 0.27, 0.39, 0.61, 0.8, null, 0.1])
	expect(Array.from({ length: 12 }, (_, i) => pitches(step(i)))).toEqual([Am.slice(0, 4), [], [67], [], [71], [], [76], [], [], [], [], Am])
	expect(played[4]).toMatchObject({
		interpretation: 'struck',
		time: dur * 2,
		step: 2,
		slot: 2,
		y: 0.69,
		ink: 'glow',
		tone: 3,
		oct: 1,
		midi: 67,
	})
	expect(played.at(-1).velocity).toBeGreaterThan(played[4].velocity)
	expect(played.every((n) => n.duration === 4 * dur && n.velocity > 0 && n.velocity <= 1)).toBe(true)
})

test('wobbling at a thread is one attack; dipping below it and rising anew is two', () => {
	for (const [edge, midi] of [
		[70, 67],
		[50, 71],
		[28, 76],
	]) {
		const { step, played } = setup([1, 0, -1, 1, -1, 3, -2, 4, 0, -1].map((n) => (edge + n) / 100))
		for (let i = 0; i < 10; i++) step(i)
		expect(played.filter((n) => n.midi === midi).map((n) => n.slot)).toEqual([2, 9])
	}
})

test('a shared pitch strikes anew on a chord change, even between slots; a rest or Stop resets every pitch', () => {
	const { clock, step, surface, params } = setup(Array(64).fill(0.1), {
		chord: (i) => (i === 3 ? null : i === 0 ? { tones: [57, 60, 64, 67, 71] } : { tones: [60, 64, 67, 71, 74], chord: 'C' }),
	})
	clock.steps = 128
	const C = [36, 48, 55, 64, 71, 74, 79]
	expect(pitches(step(0))).toEqual(Am)
	const change = step(1)
	expect(pitches(change)).toEqual(C)
	expect(change[0]).toMatchObject({ slot: 0, step: 1, chord: 'C' })
	expect(step(2)).toEqual([])
	expect(step(3)).toEqual([])
	expect(pitches(step(4))).toEqual(C)
	surface.pause()
	expect(pitches(step(5))).toEqual(C)
	params.octave += 1
	expect(pitches(step(6))).toEqual(C.map((m) => m + 12))
})

test('a seam alone is not an attack; a gap inside a step is', () => {
	const { clock, step } = setup([0.8, null, 0.8, 0.2, ...Array(60).fill(0.8)], { chord: () => ({ tones: [57, 60, 64, 67, 71] }) })
	clock.steps = 16
	const opening = step(0)
	expect(opening.map((n) => n.time / dur)).toEqual([0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.75, 0.75, 0.75])
	for (let i = 1; i < 16; i++) expect(step(i)).toEqual([])
	expect(step(16).map((n) => n.slot)).toEqual([2, 2, 2, 2, 3, 3, 3])
})

test('a change halfway through a slot lands on the beat, not at the next thread', () => {
	const { clock, step } = setup([0.8, 0.1], { chord: (i) => ({ tones: i ? [60, 64, 67, 71, 74] : [57, 60, 64, 67, 71] }) })
	clock.steps = 96
	expect(pitches(step(0))).toEqual(Am.slice(0, 4))
	const change = step(1)
	expect(pitches(change)).toEqual([36, 48, 55, 64, 71, 74, 79])
	expect(change.map((n) => n.time / dur)).toEqual([1, 1, 1, 1, 1.5, 1.5, 1.5])
})

test('two inks on the same piano key are one attack', () => {
	const { surface, step } = setup([])
	surface.setState({ ys: [0.9, 0.8, null, 0.2], fs: [0.6, 0.7, 0.3, 0.2] })
	expect(pitches(step(0))).toEqual([33, 45, 52, 60, 48])
	expect(step(1)).toEqual([])
	expect(step(2)).toEqual([])
	expect(pitches(step(3))).toEqual([33, 60, 67, 71, 76])
})

test('a stopped press previews without writing a take or swallowing the first scheduled chord', () => {
	const { clock, point, played, previews, step } = setup([])
	clock.playing = false
	point('down', 0.8)
	for (const y of [0.71, 0.69, 0.71, 0.69, 0.4, 0.1]) point('move', y)
	expect(pitches(previews)).toEqual(Am)
	point('cancel', 0.1)
	point('down', 0.1, true)
	point('up', 0.1, true)
	expect(pitches(previews)).toEqual(Am)
	point('down', 0.1)
	expect(pitches(previews)).toEqual([...Am, ...Am])
	expect(played).toEqual([])
	clock.playing = true
	expect(pitches(step(0))).toEqual(Am)
})

test('switching from held to struck releases first; hits collapse simultaneous attacks', () => {
	let as = 'held'
	const ends = []
	const { step } = setup([0.8, 0.8, 0.8, 0.1, 0.1, 0.1], {
		interpretation: () => as,
		holdNote: () => ({ set() {}, end: (t) => ends.push(t) }),
	})
	expect(step(0)).toEqual([])
	as = 'struck'
	expect(pitches(step(1))).toEqual(Am.slice(0, 4))
	expect(ends).toEqual(Array(4).fill(dur))
	as = 'hits'
	for (const i of [2, 3]) {
		const hits = step(i)
		expect(hits).toHaveLength(1)
		expect(hits[0].interpretation).toBe('hits')
		expect(hits[0]).not.toHaveProperty('midi')
	}
	expect(step(4)).toEqual([])
	as = 'held'
	expect(step(5)).toEqual([])
})
