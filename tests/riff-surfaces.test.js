// Bass, Bell and Orbits under a host's own sound, silently: offline contexts and hooks that only write notes down.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { registry } from '../src/surfaces/index.js'
import { val } from '../src/surfaces/lib/util.js'

const DUR = 0.125
const START = 0.1
const EMPTY = { bass: { riff: '.'.repeat(64), ink: '0'.repeat(64) }, bell: { marbles: '' }, orbits: { planets: [] } }
const ids = Object.keys(EMPTY)

function setup(id, { state = EMPTY[id], audio = new OfflineAudioContext(1, 1, 44100), ...more } = {}) {
	const played = []
	const previewed = []
	const { params: specs, create } = registry.get(id)
	const params = Object.fromEntries(Object.entries(specs).map(([k, spec]) => [k, val(spec)]))
	const clock = { bpm: 120, steps: 64, stepDur: DUR, startTime: START, playing: false, now: () => 0, pos: () => 0 }
	const send = { playNote: (n) => played.push(n), previewNote: (n) => previewed.push(n) }
	const surface = create({ audio, out: audio.destination, clock, params, color: '#d64a28', ...send, ...more })
	surface.setState(structuredClone(state))
	return {
		surface,
		params,
		played,
		previewed,
		play(steps = 64) {
			played.length = 0
			for (let i = 0; i < steps; i++) surface.step(i, START + i * DUR, DUR)
			return played.slice()
		},
		touch: (type, x, y, w = 800, h = 400) => surface.pointer({ type, x, y, w, h, shape: 'sheet' }),
	}
}
const riff = (notes) => Array.from({ length: 64 }, (_, k) => notes[k] ?? '.').join('')

test('Bass hands over its riff, and the knot stretches it', () => {
	const { surface, params, play } = setup('bass', { state: { riff: riff({ 0: 0, 6: 5 }) } })
	expect(play()).toEqual([
		{ midi: 33, time: START, duration: DUR, velocity: 0.7, cell: 0, step: 0 },
		{ midi: 45, time: START + 6 * DUR, duration: DUR, velocity: 0.7, cell: 6, step: 6 },
	])
	params.octave = 1
	expect(play()[0].midi).toBe(45)
	// half the length: the riff comes round twice, its notes between the steps too
	surface.setState({ riff: riff({ 0: 0, 7: 5 }), len: 32 })
	const notes = play()
	expect(notes.map((n) => [n.cell, n.step])).toEqual([
		[0, 0],
		[7, 3],
		[0, 32],
		[7, 35],
	])
	expect(notes[1].time).toBeCloseTo(START + 3.5 * DUR)
	expect(notes[1].duration).toBeCloseTo(DUR / 2)
})

test('Bell hands over every bounce, quieter and closer, over the loop seam too', () => {
	const { play } = setup('bell', { state: { marbles: '0.9688,0,0.5,2' } })
	const notes = play().sort((a, b) => a.bounce - b.bounce)
	expect(notes.length).toBeGreaterThan(4)
	expect(notes[0]).toMatchObject({ midi: 69, velocity: 0.75, marble: 0, bounce: 0, step: 62 })
	expect(notes[0].duration).toBeCloseTo(4 * DUR)
	expect(notes[1].step).toBe(2)
	notes.slice(1).forEach((n, k) => expect(n.velocity).toBeCloseTo(notes[k].velocity * 0.74))
	expect(notes.at(-1).duration).toBeCloseTo(2 * DUR)
})

test('Orbits hands over each pass, big planets lower and louder', () => {
	const planets = [
		{ r: 1, a: 0, m: 1 },
		{ r: 0.15, a: -0.5, m: 0 },
	]
	const { params, play } = setup('orbits', { state: { planets } })
	const notes = play()
	const [big, small] = [0, 1].map((k) => notes.filter((n) => n.planet === k))
	expect(big).toEqual([{ midi: 57, time: START, duration: 0.7, velocity: 1, planet: 0, step: 0 }])
	expect(small.map((n) => n.step)).toEqual([4, 12, 20, 28, 36, 44, 52, 60])
	expect(small[0].time).toBeCloseTo(START + 4 * DUR)
	expect(small[0].midi).toBeGreaterThan(57)
	expect(small[0].velocity).toBe(0.5)
	params.decay = 1.5
	expect(play()[0].duration).toBe(1.5)
})

test('a new note is heard under the hand, then once per change of pitch', () => {
	const bass = setup('bass')
	bass.touch('down', 0.1, 0.8)
	bass.touch('move', 0.102, 0.8)
	expect(bass.previewed).toMatchObject([{ midi: 33, duration: DUR, cell: 4, step: 4 }])
	bass.touch('move', 0.102, 0.5)
	expect(bass.previewed.length).toBe(2)
	bass.touch('up', 0.102, 0.5)
	// a tap lifts the note off in silence
	bass.touch('down', 0.102, 0.5)
	bass.touch('up', 0.102, 0.5)
	expect(bass.previewed.length).toBe(2)
	expect(bass.surface.state.riff).toBe(EMPTY.bass.riff)

	const bell = setup('bell')
	bell.touch('down', 0.5, 0.6)
	bell.touch('move', 0.5, 0.4)
	bell.touch('up', 0.5, 0.4)
	expect(bell.previewed).toMatchObject([{ velocity: 0.75, duration: 2 * DUR, marble: 0, bounce: 0, step: 32 }])
	bell.touch('down', 0.5, 0.6)
	bell.touch('move', 0.5, 0.2)
	expect(bell.previewed.length).toBe(2)
	expect(bell.previewed[1].midi).toBeGreaterThan(bell.previewed[0].midi)

	for (const [w, h, x, y] of [
		[800, 400, 0.6, 0.3],
		[800, 400, 0.3, 0.7],
	]) {
		const orbits = setup('orbits')
		orbits.touch('down', x, y, w, h)
		orbits.touch('move', x, y, w, h)
		expect(orbits.previewed).toMatchObject([{ midi: 72, velocity: 0.65, planet: 0 }])
		orbits.touch('move', x, y + 0.2, w, h)
		expect(orbits.previewed.length).toBe(2)
		expect(orbits.previewed[1].midi).toBeLessThan(72)
		orbits.touch('up', x, y + 0.2, w, h)
	}
	for (const { played } of [bass, bell]) expect(played).toEqual([])
})

test('an empty drawing is silent, null empties one, and a saved one comes back the same', () => {
	for (const id of ids) {
		const { surface, play } = setup(id)
		expect(play()).toEqual([])
		surface.setState(registry.get(id).sample(64))
		const notes = play()
		expect(notes.length).toBeGreaterThan(0)
		const again = setup(id, { state: JSON.parse(JSON.stringify(surface.state)) })
		expect(again.play()).toEqual(notes)
		surface.setState(null)
		expect(play()).toEqual([])
		again.surface.clear()
		expect(again.play()).toEqual([])
	}
})

test('Orbits keeps its drawing when handed one that does not fit', () => {
	const warn = console.warn
	console.warn = () => {}
	try {
		const good = { planets: [{ r: 0.5, a: 0.25, m: 0.3 }] }
		const { surface } = setup('orbits', { state: good })
		for (const a of [NaN, 1e300, '0']) surface.setState({ planets: [{ r: 0.5, a, m: 0.3 }] })
		surface.setState({ planets: 'x' })
		expect(surface.state).toEqual(good)
	} finally {
		console.warn = warn
	}
})

test('a surface sends notes to its track without doubling them on the audio output', async () => {
	for (const id of ids) {
		const audio = new OfflineAudioContext(1, 44100, 44100)
		const { touch, play } = setup(id, {
			audio,
			state: id === 'orbits' ? { planets: [{ r: 0.5, a: 0, m: 0.5 }] } : registry.get(id).sample(64),
		})
		touch('down', 0.52, 0.31)
		touch('up', 0.52, 0.31)
		expect(play(8).length).toBeGreaterThan(0)
		expect((await audio.startRendering()).getChannelData(0).every((x) => x === 0)).toBe(true)
	}
})

test('older drawings keep their seat’s ink', () => {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const ink = (id, voice, state) => {
		const part = registry.get(id).create({ audio, clock: { steps: 16 }, params: { voice } })
		part.setState(state)
		return part.state.ink
	}
	expect(ink('bass', 'upright', { riff: '0..3' })).toBe('4444')
	expect(ink('tide', 'harp', { tide: 'z'.repeat(256) })).toBe('3'.repeat(256))
})
