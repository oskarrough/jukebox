// Contour under a host's own sounds, silently: drawn through its own pointer, stepped as Jam steps it, and the
// breaths played by the real flute offline.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { OfflineAudioContext } from 'node-web-audio-api'
import contour from '../jam/src/instruments/contour.js'
import { interpret, interpretationOf } from '../jam/src/instruments/lib/contour-interpretation.js'
import { SLOTS, val } from '../jam/src/instruments/lib/util.js'

const SR = 44100
const SLOT = 0.125 // a 16th at 120 bpm: four bars to the loop
const START = 0.1
const audio = new OfflineAudioContext(1, 1, SR)

// Contour with a host that writes down what it is told. Strokes are [slot, y] points; rubbed ones are Shift-dragged.
function setup({ as = 'breath', steps = 64, range = 12 } = {}) {
	const told = []
	const params = Object.fromEntries(Object.entries(contour.params).map(([k, spec]) => [k, val(spec)]))
	Object.assign(params, { octave: 1, range })
	const host = { as }
	const stepDur = (SLOT * SLOTS) / steps
	const clock = { steps, stepDur, startTime: START, playing: true, now: () => START, pos: () => 0 }
	const surface = contour.create({
		audio,
		clock,
		params,
		interpretation: () => host.as,
		playNote: (n) => told.push(n),
		stopNote: (n) => told.push({ stop: n.time }),
		previewNote: (n) => told.push({ preview: n }),
	})
	const drag = (points, alt = false) => {
		points.forEach(([s, y], i) => surface.pointer({ type: i ? 'move' : 'down', x: (s + 0.5) / SLOTS, y, w: 640, h: 400, alt }))
		surface.pointer({ type: 'up', x: 0, y: 0, w: 640, h: 400 })
	}
	const draw = (...strokes) => {
		for (const s of strokes) drag(s)
		told.length = 0
	}
	const rub = (...slots) => {
		for (const s of slots) drag([[s, 0.5]], true)
	}
	// steps from..to, counted from the start of the jam
	const play = (from, to) => {
		told.length = 0
		for (let i = from; i < to; i++) surface.step(i % steps, START + i * stepDur, stepDur)
		return told.slice()
	}
	return { surface, host, params, told, drag, draw, rub, play }
}
// one height per slot, as a slow hand draws
const curve = (from, to, y) => Array.from({ length: to - from }, (_, i) => [from + i, y(i / (to - from - 1))])
const hill = (u) => 0.8 - 0.6 * Math.sin(u * Math.PI)
const slotAt = (time) => Math.round((time - START) / SLOT)
// what was told, by slot: a start as its slot, a stop as 'x' and its slot
const heard = (told) => told.map((n) => ('stop' in n ? `x${slotAt(n.stop)}` : slotAt(n.time)))
const landings = (ys) => interpret(ys, 'landings').map((p) => p.slot)
const heights = (f) => Array.from({ length: SLOTS }, (_, s) => f(s))

// Give the real flute what Contour told the host, in node as the other sound tests do. Restruck is the same
// notes without the slur. Gives the wave's loudness every 10 ms, and its pitch in the middle of the slots asked for.
function render(told, slots, { restruck = false, pitches = [] } = {}) {
	const code = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { breathEvents } from './jam/src/instruments/lib/contour-interpretation.js'
		import { compile } from './src/score.js'
		import { createSynth } from './src/synth.js'
		const [SR, SLOT, START] = [${SR}, ${SLOT}, ${START}]
		const ctx = new OfflineAudioContext(2, Math.ceil(SR * (START + ${slots} * SLOT + 0.5)), SR)
		let airs = 0
		const make = ctx.createBufferSource.bind(ctx)
		ctx.createBufferSource = () => (airs++, make())
		const song = compile('reverb 0\\nvoice a flute glide=0.05 rev=0\\npattern A\\na | C5--------------- |\\nloop A')
		const session = createSynth(ctx, ctx.destination, { raw: true, strict: true }).session(song)
		for (const note of ${JSON.stringify(told)}) {
			const run = breathEvents(note, { t: note.time })
			for (const e of ${restruck} ? run.map((e) => ({ ...e })) : [run[0]]) session.play(e, e.t)
		}
		const wave = (await ctx.startRendering()).getChannelData(0)
		if (!wave.every(Number.isFinite)) throw new Error('non-finite sample')
		const levels = []
		const w = SR / 100
		for (let i = START * SR; i + w <= wave.length; i += w) levels.push(Math.sqrt(wave.subarray(i, i + w).reduce((s, x) => s + x * x, 0) / w))
		// by counting whole cycles
		const midis = ${JSON.stringify(pitches)}.map((slot) => {
			const i0 = Math.round((START + (slot + 0.5) * SLOT) * SR)
			const ups = []
			for (let i = i0; i < i0 + SR * 0.05; i++) if (wave[i - 1] <= 0 && wave[i] > 0) ups.push(i - wave[i] / (wave[i] - wave[i - 1]))
			return 69 + 12 * Math.log2(((ups.length - 1) * SR) / (ups.at(-1) - ups[0]) / 440)
		})
		console.log(JSON.stringify({ airs, levels, midis }))
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	const { airs, levels, midis } = JSON.parse(r.stdout)
	return { airs, midis, loud: (a, b) => levels.slice(Math.ceil(a * SLOT * 100), Math.floor(b * SLOT * 100)) }
}
const dip = (loud) => Math.min(...loud) / loud.toSorted((a, b) => a - b)[loud.length >> 1]

test('a sound says how it takes the line', () => {
	expect([{ inst: 'flute' }, { inst: 'piano' }, { inst: 'kick', drum: true }].map(interpretationOf)).toEqual([
		'breath',
		'notes',
		'landings',
	])
})

test('breath: an unbroken curve comes whole, its notes touch, and a gap starts another', () => {
	const { draw, rub, play } = setup()
	draw(curve(4, 24, hill))
	const [breath, ...rest] = play(0, 64)
	expect(rest).toEqual([])
	expect(breath).toMatchObject({ interpretation: 'breath', slot: 4, step: 4, duration: 20 * SLOT, midi: breath.notes[0].midi })
	let end = 0
	for (const note of breath.notes) {
		expect(note.at).toBeCloseTo(end)
		end += note.duration
	}
	expect(end).toBeCloseTo(20 * SLOT)
	rub(14)
	expect(play(64, 128).map((n) => [n.slot, n.duration / SLOT])).toEqual([
		[4, 10],
		[15, 9],
	])
})

test('notes: one strike for each pitch the line comes to, not one a slot', () => {
	const { surface, play } = setup({ as: 'notes' })
	surface.setState({ ys: heights((s) => (s < 8 ? 0.5 : s < 16 ? 0.25 : null)) })
	const notes = play(0, 64)
	expect(notes.map((n) => [n.slot, n.duration / SLOT])).toEqual([
		[0, 8],
		[8, 8],
	])
	expect(notes[1].midi).toBeGreaterThan(notes[0].midi)
	expect(notes[0].notes).toBeUndefined()
})

test('landings: the start of each line and the bottom of each hill, however high or steep', () => {
	const wave = (depth, turns) => heights((s) => (s < 60 ? 0.5 - (depth / 2) * Math.cos((s / 60) * turns * 2 * Math.PI) : null))
	for (const depth of [0.1, 0.4, 1]) expect(landings(wave(depth, 3))).toEqual([0, 10, 30, 50])
	// one long climb is one hit, and so is one long fall
	expect(landings(heights((s) => (s < 60 ? 1 - s / 60 : null)))).toEqual([0])
	expect(landings(heights((s) => (s < 60 ? s / 60 : null)))).toEqual([0])
	// a flat valley counts once, where the line gets there
	expect(landings(heights((s) => (s < 10 ? s / 20 : s < 30 ? 0.5 : s < 40 ? 0.5 - (s - 30) / 20 : null)))).toEqual([0, 10])
	// a shaky hand adds nothing
	expect(landings(heights((s) => (s < 60 ? 0.5 + (s % 2) * 0.03 : null)))).toEqual([0])
	const { draw, play, params } = setup({ as: 'landings' })
	draw(wave(0.4, 3).flatMap((y, s) => (y === null ? [] : [[s, y]])))
	for (params.range of [5, 20]) expect(play(0, 64).map((n) => n.slot)).toEqual([0, 10, 30, 50])
	expect(play(0, 64)[0].midi).toBeUndefined()
})

test('nothing doubles at the seam, whatever the sound', () => {
	const over = heights((s) => (s >= 56 || s < 8 ? 0.4 : null))
	const full = heights(() => 0.4)
	// falls into the seam and rises out of it
	const valley = heights((s) => 0.5 + 0.4 * Math.cos((s / 64) * 2 * Math.PI))
	const late = heights((s) => 0.5 + 0.4 * Math.cos(((s + 2) / 64) * 2 * Math.PI))
	for (const as of ['breath', 'notes', 'landings']) {
		const { surface, play } = setup({ as })
		surface.setState({ ys: over })
		expect(heard(play(50, 50 + 128))).toEqual([56, 120])
		surface.pause()
		surface.setState({ ys: full })
		expect(heard(play(0, 128))).toEqual([0, 64])
	}
	expect(landings(valley)).toEqual([0])
	expect(landings(late)).toEqual([0])
})

test('Play inside a line picks up what is left of it, and pause() lets it be picked up again', () => {
	for (const as of ['breath', 'notes']) {
		const { surface, play } = setup({ as })
		surface.setState({ ys: heights((s) => (s < 20 ? 0.4 : null)) })
		expect(play(5, 10).map((n) => [n.slot, n.duration / SLOT])).toEqual([[5, 15]])
		expect(play(10, 12)).toEqual([])
		surface.pause()
		expect(play(12, 14).map((n) => [n.slot, n.duration / SLOT])).toEqual([[12, 8]])
	}
	const { surface, play } = setup({ as: 'landings' })
	surface.setState({ ys: heights((s) => (s < 20 ? 0.4 : null)) })
	expect(play(5, 64)).toEqual([])
})

test('an edit is heard when the playhead gets to it, and never two notes at once', () => {
	for (const as of ['breath', 'notes']) {
		const { surface, play, rub, drag } = setup({ as })
		surface.setState({ ys: heights((s) => (s < 20 ? 0.4 : null)) })
		expect(heard(play(0, 5))).toEqual([0])
		rub(10)
		expect(heard(play(5, 14))).toEqual(['x10', 11])
		drag([[16, 0.1]])
		expect(heard(play(14, 24))).toEqual(['x16', 16, ...(as === 'notes' ? [17] : [])])
		surface.clear()
		expect(play(24, 128)).toEqual([])
	}
})

test('changing sound mid-line keeps the drawing and its place', () => {
	const { surface, host, play } = setup()
	const ys = heights((s) => (s < 20 ? 0.4 : null))
	surface.setState({ ys })
	expect(heard(play(0, 5))).toEqual([0])
	host.as = 'notes'
	expect(heard(play(5, 8))).toEqual(['x5', 5])
	host.as = 'landings'
	expect(heard(play(8, 64))).toEqual(['x8'])
	expect(play(64, 128).map((n) => n.slot)).toEqual([0])
	expect(surface.state.ys).toEqual(ys)
	expect(surface.snapshot()).toEqual({ ys })
})

test('loops of one bar and of eight play the same line', () => {
	for (const steps of [16, 128]) {
		const { surface, play } = setup({ steps })
		surface.setState({ ys: heights((s) => (s >= 3 && s < 21 ? 0.4 : null)) })
		const [breath, ...rest] = play(0, steps)
		expect(rest).toEqual([])
		expect([breath.slot, slotAt(breath.time), breath.duration / SLOT]).toEqual([3, 3, 18])
	}
})

test('the press is heard: every new pitch as notes, once as a breath or a landing, and never rubbing out', () => {
	for (const [as, times] of [
		['breath', 1],
		['notes', 3],
		['landings', 1],
	]) {
		const { drag, rub, told } = setup({ as })
		drag([
			[4, 0.9],
			[5, 0.9],
			[6, 0.5],
			[7, 0.1],
		])
		expect(told.map((n) => n.preview.interpretation)).toEqual(Array(times).fill(as))
		rub(5)
		expect(told.length).toBe(times)
	}
})

// Every mark a frame makes, by slot.
function marksOf(as, ys) {
	const { surface } = setup({ as })
	surface.setState({ ys })
	const dots = []
	const keys = []
	const g = new Proxy(
		{},
		{
			get: (_, name) => (x, y, w) => {
				if (name === 'arc') dots.push(x)
				if (name === 'fillRect') keys.push([Math.round(x / 10), Math.ceil(w / 10)])
			},
			set: () => true,
		},
	)
	surface.frame(g, 640, 400, { steps: 64, pos: () => 0, now: () => 0, playing: false }, 'sheet')
	return { dots: dots.map((x) => Math.round(x / 10)), keys }
}

test('what is marked on the line is what plays', () => {
	const ys = heights((s) => (s >= 4 && s < 60 ? 0.5 - 0.2 * Math.cos(((s - 4) / 28) * 2 * Math.PI) : null))
	const played = (as) => {
		const { surface, play } = setup({ as })
		surface.setState({ ys })
		return play(0, 64)
	}
	for (const as of ['breath', 'landings']) expect(marksOf(as, ys)).toEqual({ dots: played(as).map((n) => n.slot), keys: [] })
	expect(marksOf('landings', ys).dots).toEqual([4, 18, 46])
	expect(marksOf('notes', ys)).toEqual({ dots: [], keys: played('notes').map((n) => [n.slot, Math.round(n.duration / SLOT)]) })
})

test('the flute plays a curve on one breath: every pitch, and no attack between them', () => {
	const { draw, play } = setup()
	draw(curve(0, 20, hill))
	const told = play(0, 24)
	const { notes } = told[0]
	const slurred = render(told, 24, { pitches: notes.map((x) => x.slot) })
	const restruck = render(told, 24, { restruck: true })
	expect(slurred.airs).toBe(1)
	expect(restruck.airs).toBe(notes.length)
	// away from the first attack and the release
	expect(dip(slurred.loud(1, 19.5))).toBeGreaterThan(0.75)
	expect(dip(restruck.loud(1, 19.5))).toBeLessThan(0.6)
	notes.forEach((x, i) => expect(Math.abs(slurred.midis[i] - x.midi)).toBeLessThan(0.35))
})

test('a gap of one slot is heard, and the line comes back on a second breath', () => {
	const { draw, rub, play } = setup()
	draw(curve(0, 20, hill))
	rub(10)
	const { airs, loud } = render(play(0, 24), 24)
	expect(airs).toBe(2)
	const line = Math.max(...loud(2, 9))
	expect(Math.min(...loud(10, 11))).toBeLessThan(line * 0.05)
	expect(Math.min(...loud(12, 19))).toBeGreaterThan(line * 0.5)
})

test('the seam is not heard in a breath drawn over it', () => {
	const { draw, play } = setup()
	draw(
		curve(56, 64, (u) => 0.8 - 0.3 * u),
		curve(0, 8, (u) => 0.5 - 0.3 * u),
	)
	const { airs, loud } = render(play(50, 140), 140)
	expect(airs).toBe(2)
	for (const seam of [64, 128]) expect(dip(loud(seam - 6, seam + 6))).toBeGreaterThan(0.75)
})
