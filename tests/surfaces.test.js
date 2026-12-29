// Flip's playing surfaces, silently: offline contexts, and a playNote that only writes notes down.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { registry } from '../jam/src/instruments/index.js'
import { createSurfaces, madeBy, stepsGesture } from '../tools/surfaces.js'

const DUR = 0.15625 // a 16th at 96 bpm
const START = 0.1

function setup(swing = 0, previewHit) {
	const notes = []
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { bpm: 96, steps: 64, stepDur: DUR, startTime: START, playing: true, now: () => 0, pos: () => 0 }
	const all = createSurfaces({ audio, clock, swing, previewHit, playNote: (n) => notes.push(n) })
	for (const { example } of Object.values(all)) example()
	const play = ({ surface }, from = 0, to = 64) => {
		notes.length = 0
		for (let i = from; i < to; i++) surface.step(i % 64, START + i * DUR, DUR)
		return notes.slice()
	}
	return { ...all, play, notes }
}
const bar = (notes) => Array.from({ length: 16 }, (_, k) => notes[k] ?? 0)
const draw = ({ surface }, notes) => surface.setState({ v: 2, len: 16, s: bar(notes) })
const touch = ({ surface }, type, x, y, more) => surface.pointer({ type, x, y, w: 800, h: 400, shape: 'sheet', ...more })

test('Steps hands over each note: pitch, swung time, length and loudness', () => {
	const { steps, play } = setup(0.26)
	draw(steps, { 0: [5, 1, 9, 9], 3: [0, 4, 0, 9] })
	const [a, b] = play(steps, 0, 16)
	expect(a).toEqual({ midi: 69, time: START, duration: DUR * 0.55, velocity: 0.95, step: 0, surface: 'steps' })
	expect(b.midi).toBe(57)
	expect(b.time).toBeCloseTo(START + 3.26 * DUR)
	expect(b.duration).toBeCloseTo(4 * DUR - 0.03)
	expect(b.velocity).toBeCloseTo(0.35)
	expect(b.step).toBe(3)
})

test('a tail ends where the next note plays, swing included, also over the loop seam', () => {
	const { steps, play } = setup(0.5)
	draw(steps, { 0: [5, 1, 7, 9], 4: [5, 8, 7, 9], 7: [6, 1, 7, 9], 14: [7, 6, 7, 9] })
	const notes = play(steps, 48, 64)
	expect(notes.map((n) => n.step)).toEqual([0, 4, 7, 14])
	expect(notes[1].duration).toBeCloseTo(3.5 * DUR)
	expect(notes[3].duration).toBeCloseTo(2 * DUR)
})

test('fog skips the same notes each time, and a skipped note cuts nothing', () => {
	const { steps, play } = setup()
	draw(steps, { 0: [5, 8, 7, 9], 4: [6, 1, 7, 4] })
	const notes = play(steps, 0, 640)
	expect(play(steps, 0, 640)).toEqual(notes)
	const foggy = notes.filter((n) => n.step === 4).length
	expect(foggy).toBeGreaterThan(8)
	expect(foggy).toBeLessThan(32)
	notes.forEach((n, i) => {
		if (n.step === 0) expect(n.duration).toBeCloseTo(notes[i + 1]?.step === 4 ? 4 * DUR : 8 * DUR - 0.03)
	})
})

test("Steps' own gestures draw, mist, clear and swing", () => {
	const { steps } = setup()
	const { surface, params } = steps
	const at = (k) => (k + 0.5) / 16
	surface.clear()
	touch(steps, 'down', at(2), 0.45)
	touch(steps, 'up', at(2), 0.45)
	expect(surface.state.s[2]).toEqual([7, 1, 7, 9])
	surface.ink = 'fog'
	touch(steps, 'down', at(2), 0.45)
	touch(steps, 'up', at(2), 0.45)
	expect(surface.state.s[2][3]).toBe(7)
	touch(steps, 'down', at(2), 0.45, { alt: true })
	touch(steps, 'up', at(2), 0.45, { alt: true })
	expect(surface.state.s[2][3]).toBe(9)
	surface.ink = 'pluck'
	touch(steps, 'down', 0.5, 0.95)
	touch(steps, 'move', 0.5 + 0.25 / 16, 0.95)
	touch(steps, 'up', 0.5 + 0.25 / 16, 0.95)
	expect(params.swing).toBe(0.25)
})

test('a note names its surface and what made it; a gesture says what it did', () => {
	const { swarm, steps, play } = setup()
	expect(madeBy(play(swarm)[0]).short).toBe('W1')
	expect(madeBy(play(steps)[0])).toEqual({ short: 'S1', full: 'Step 1' })
	const was = bar({ 1: [5, 1, 7, 9] })
	expect(stepsGesture(was, structuredClone(was))).toBeNull()
	expect(stepsGesture(was, bar({ 1: [5, 1, 7, 7] }))).toEqual({ action: 'Fogged a note', detail: 'Step 2' })
	expect(stepsGesture(was, bar({}))).toEqual({ action: 'Erased a note', detail: 'Step 2' })
	expect(stepsGesture(bar({}), bar({ 1: [5, 1, 7, 9], 2: [5, 1, 7, 9] }))).toEqual({ action: 'Drew notes', detail: 'Steps 2, 3' })
})

test('every surface starts empty, so a song plays alone until you draw', () => {
	const notes = []
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { bpm: 96, steps: 64, stepDur: DUR, startTime: START, playing: true, now: () => 0, pos: () => 0 }
	const all = Object.values(createSurfaces({ audio, clock, playNote: (n) => notes.push(n) }))
	const round = () => all.forEach(({ surface }) => Array.from({ length: 64 }, (_, i) => surface.step(i, START + i * DUR, DUR)))
	round()
	expect(notes).toEqual([])
	all.forEach(({ example }) => example())
	round()
	expect(new Set(notes.map((n) => n.surface))).toEqual(new Set(all.map((sheet) => sheet.id)))
})

test('a lost press on Steps changes nothing', () => {
	const { steps } = setup()
	const before = structuredClone(steps.surface.state)
	touch(steps, 'down', 0.03, 0.45)
	steps.surface.pointer({ type: 'cancel', alt: true })
	touch(steps, 'up', 0.03, 0.45)
	expect(steps.surface.state).toEqual(before)
})

test('drawing and playing one surface leaves the other as it was', () => {
	const { swarm, steps, play } = setup(0.26)
	expect(steps.params.swing).toBe(0.26)
	const bars = play(steps)
	expect(bars.length).toBeGreaterThanOrEqual(12) // one bar, four times round
	const crossings = play(swarm)
	expect(crossings.length).toBeGreaterThan(0)
	touch(steps, 'down', 0.28, 0.2)
	touch(steps, 'up', 0.28, 0.2)
	expect(play(swarm)).toEqual(crossings)
	const drawn = structuredClone(steps.surface.state)
	const heard = play(steps)
	expect(heard).not.toEqual(bars)
	touch(swarm, 'down', 0.1, 0.2)
	touch(swarm, 'move', 0.9, 0.3)
	touch(swarm, 'up', 0.9, 0.3)
	expect(swarm.surface.state.wires).toHaveLength(2)
	expect(steps.surface.state).toEqual(drawn)
	expect(play(steps)).toEqual(heard)
})

test('Steps still plays its own sound when nobody takes its notes', async () => {
	const peak = async (extra) => {
		const audio = new OfflineAudioContext(1, 22050, 44100)
		const params = { wave: 'square', octave: 0, tone: 0.55, swing: 0 }
		const clock = { steps: 16, stepDur: DUR, startTime: 0 }
		const part = registry.get('steps').create({ audio, out: audio.destination, clock, params, ...extra })
		part.setState({ v: 2, len: 16, s: bar({ 0: [5, 2, 7, 9] }) })
		part.step(0, 0, DUR)
		return Math.max(...(await audio.startRendering()).getChannelData(0))
	}
	expect(await peak()).toBeGreaterThan(0.02)
	expect(await peak({ playNote() {} })).toBe(0)
})

test('Drums hands over simultaneous hits by row, step and loudness, across the seam', () => {
	const { drums, play } = setup()
	const { hits, vel } = drums.surface.state
	hits[0] = 7
	vel[0] = [9, 6, 2]
	const notes = play(drums, 64, 65)
	expect(notes.map((n) => [n.row, n.level, n.velocity])).toEqual([
		[0, 9, 1.1],
		[1, 6, 0.8],
		[2, 2, 0.4],
	])
	expect(notes[0]).toMatchObject({ surface: 'drums', time: START + 64 * DUR, duration: DUR, step: 0 })
	expect(madeBy(notes[1])).toEqual({ short: '■1', full: 'Middle row · Step 1' })
})

test('Painting a drum row previews changes without recording notes or touching the other drawings', () => {
	const previews = []
	const { drums, steps, swarm, play, notes } = setup(0, (...args) => previews.push(args))
	const before = [play(steps), play(swarm)]
	drums.surface.clear()
	play(drums)
	touch(drums, 'down', 0, 0.45)
	touch(drums, 'move', 3 / 64, 0.6)
	touch(drums, 'up', 3 / 64, 0.6)
	expect(notes).toEqual([])
	expect(previews.map(([row]) => row)).toEqual([1, 1])
	expect(previews[0][1]).toBeGreaterThan(previews[1][1])
	touch(drums, 'down', 0, 0.45, { alt: true })
	touch(drums, 'up', 0, 0.45)
	expect(play(drums).map((n) => [n.row, n.step])).toEqual([
		[1, 1],
		[1, 2],
		[1, 3],
	])
	expect([play(steps), play(swarm)]).toEqual(before)
})

test('Jam keeps its kit and 808 sounds unless the host takes the hits', async () => {
	const peak = async (ink, extra) => {
		const audio = new OfflineAudioContext(1, 22050, 44100)
		const drums = registry.get('drums').create({ audio, out: audio.destination, clock: { steps: 16 }, params: { decay: 0.045 }, ...extra })
		drums.setState({ hits: bar({ 0: 7 }), k: bar({ 0: ink }) })
		drums.step(0, 0, DUR)
		return Math.max(...(await audio.startRendering()).getChannelData(0))
	}
	for (const ink of [0, 7]) {
		expect(await peak(ink)).toBeGreaterThan(0.02)
		expect(await peak(ink, { playNote() {} })).toBe(0)
	}
})
