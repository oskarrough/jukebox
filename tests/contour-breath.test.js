// Contour's line on the real flute, silently: drawn through Contour's own pointer, played by the synth offline.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import contour from '../jam/src/instruments/contour.js'
import { breathEvents, breathFrom, breathsOf } from '../jam/src/instruments/lib/contour-breath.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { SLOTS, val } from '../jam/src/instruments/lib/util.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'

const SR = 44100
const SLOT = 0.125 // a 16th at 120 bpm: four bars to the loop
const START = 0.1

const audio = new OfflineAudioContext(1, 1, SR)
const params = Object.fromEntries(Object.entries(contour.params).map(([k, spec]) => [k, val(spec)]))
// the pitch Contour itself gives a height
const midiOf = (y) => kit(audio).degree(Math.round((1 - y) * params.range), 1)

// Strokes of [slot, y] points, the last ones shift-dragged to erase.
function draw(strokes, rubbed = []) {
	const clock = { steps: SLOTS, stepDur: SLOT, startTime: 0, now: () => 0, pos: () => 0 }
	const surface = contour.create({ audio, out: audio.destination, clock, params })
	const drag = (points, alt) => {
		points.forEach(([s, y], i) => surface.pointer({ type: i ? 'move' : 'down', x: (s + 0.5) / SLOTS, y, w: 640, h: 400, alt }))
		surface.pointer({ type: 'up', x: 0, y: 0, w: 640, h: 400 })
	}
	for (const s of strokes) drag(s, false)
	for (const s of rubbed) drag(s, true)
	return surface.state.ys
}
// one height per slot, as a slow hand draws
const curve = (from, to, y) => Array.from({ length: to - from }, (_, i) => [from + i, y(i / (to - from - 1))])
const hill = (u) => 0.8 - 0.6 * Math.sin(u * Math.PI)
const spans = (ys) => breathsOf(ys, midiOf).map((b) => [b.slot, b.len])

// Play slots from..to of the looping line on the flute. Restruck is the same notes without the slur.
async function play(ys, from, to, { restruck = false } = {}) {
	const ctx = new OfflineAudioContext(2, Math.ceil(SR * (START + (to - from) * SLOT + 0.5)), SR)
	let airs = 0
	const make = ctx.createBufferSource.bind(ctx)
	ctx.createBufferSource = () => (airs++, make())
	const song = compile('reverb 0\nvoice a flute glide=0.05 rev=0\npattern A\na | C5--------------- |\nloop A')
	expect(song.errors).toEqual([])
	const session = createSynth(ctx, ctx.destination, { raw: true, strict: true }).session(song)
	const breaths = breathsOf(ys, midiOf)
	for (let abs = from; abs < to; abs++) {
		const slot = abs % SLOTS
		const breath = abs === from ? breathFrom(breaths, slot, SLOTS) : breaths.find((b) => b.slot === slot)
		if (!breath) continue
		const events = breathEvents(breath, { slotDur: SLOT })
		const at = START + (abs - from) * SLOT
		if (restruck) for (const e of events) session.play({ ...e }, at + e.t)
		else session.play(events[0], at)
	}
	const wave = (await ctx.startRendering()).getChannelData(0)
	expect(wave.every(Number.isFinite)).toBe(true)
	// loudness in 10 ms windows over slots a..b, counted from the start of play
	const loud = (a, b) => {
		const out = []
		const w = Math.round(SR * 0.01)
		for (let i = Math.round((START + a * SLOT) * SR); i + w <= (START + b * SLOT) * SR; i += w)
			out.push(Math.sqrt(wave.subarray(i, i + w).reduce((s, x) => s + x * x, 0) / w))
		return out
	}
	// the pitch in the middle of a slot, by counting whole cycles
	const pitch = (slot) => {
		const i0 = Math.round((START + (slot + 0.5) * SLOT) * SR)
		const ups = []
		for (let i = i0; i < i0 + SR * 0.05; i++) if (wave[i - 1] <= 0 && wave[i] > 0) ups.push(i - wave[i] / (wave[i] - wave[i - 1]))
		return 69 + 12 * Math.log2(((ups.length - 1) * SR) / (ups.at(-1) - ups[0]) / 440)
	}
	return { airs, loud, pitch }
}
const dip = (loud) => Math.min(...loud) / loud.toSorted((a, b) => a - b)[loud.length >> 1]

test('a drawn curve is one breath whose notes touch, and a gap starts another', () => {
	const ys = draw([curve(4, 24, hill)])
	const [breath, ...rest] = breathsOf(ys, midiOf)
	expect(rest).toEqual([])
	expect([breath.slot, breath.len]).toEqual([4, 20])
	expect(breath.notes.length).toBeGreaterThan(8)
	let end = 0
	for (const note of breath.notes) {
		expect(note.at).toBe(end)
		end += note.len
	}
	expect(end).toBe(20)
	expect(spans(draw([curve(4, 24, hill)], [[[14, 0.5]]]))).toEqual([
		[4, 10],
		[15, 9],
	])
	expect(spans(draw([]))).toEqual([])
})

test('a line over the seam is one breath, and a line with no gap breathes once a loop', () => {
	const seam = draw([curve(56, 64, (u) => 0.8 - 0.3 * u), curve(0, 8, (u) => 0.5 - 0.3 * u)])
	expect(spans(seam)).toEqual([[56, 16]])
	expect(spans(draw([curve(0, 64, hill)]))).toEqual([[0, 64]])
	// a gap in the first or last slot is still a gap
	expect(spans(draw([curve(0, 64, hill)], [[[0, 0.5]]]))).toEqual([[1, 63]])
	expect(spans(draw([curve(0, 64, hill)], [[[63, 0.5]]]))).toEqual([[0, 63]])
})

test('Play inside a breath takes what is left of it, a held note included', () => {
	const breaths = [
		{
			slot: 60,
			len: 10,
			notes: [
				{ at: 0, len: 6, midi: 60 },
				{ at: 6, len: 4, midi: 63 },
			],
		},
	]
	expect(breathFrom(breaths, 0, 64)).toEqual({
		slot: 0,
		len: 6,
		notes: [
			{ at: 0, len: 2, midi: 60 },
			{ at: 2, len: 4, midi: 63 },
		],
	})
	expect(breathFrom(breaths, 60, 64)).toEqual(breaths[0])
	expect(breathFrom(breaths, 6, 64)).toBe(null)
})

test('the flute plays a curve on one breath: every pitch, and no attack between them', async () => {
	const ys = draw([curve(0, 20, hill)])
	const slurred = await play(ys, 0, 24)
	const restruck = await play(ys, 0, 24, { restruck: true })
	const { notes } = breathsOf(ys, midiOf)[0]
	expect(slurred.airs).toBe(1)
	expect(restruck.airs).toBe(notes.length)
	// away from the first attack and the release
	expect(dip(slurred.loud(1, 19.5))).toBeGreaterThan(0.75)
	expect(dip(restruck.loud(1, 19.5))).toBeLessThan(0.6)
	for (const x of notes) expect(Math.abs(slurred.pitch(x.at) - x.midi)).toBeLessThan(0.35)
})

test('a gap of one slot is heard, and the line comes back on a second breath', async () => {
	const { airs, loud } = await play(draw([curve(0, 20, hill)], [[[10, 0.5]]]), 0, 24)
	expect(airs).toBe(2)
	const line = Math.max(...loud(2, 9))
	expect(Math.min(...loud(10, 11))).toBeLessThan(line * 0.05)
	expect(Math.min(...loud(12, 19))).toBeGreaterThan(line * 0.5)
})

test('the seam is not heard in a line drawn over it, on every pass and from inside it', async () => {
	const ys = draw([curve(56, 64, (u) => 0.8 - 0.3 * u), curve(0, 8, (u) => 0.5 - 0.3 * u)])
	const twice = await play(ys, 50, 50 + 2 * SLOTS)
	expect(twice.airs).toBe(2)
	for (const seam of [14, 14 + SLOTS]) expect(dip(twice.loud(seam - 6, seam + 6))).toBeGreaterThan(0.75)
	const inside = await play(ys, SLOTS, SLOTS + 12)
	expect(inside.airs).toBe(1)
	expect(dip(inside.loud(1, 7))).toBeGreaterThan(0.75)
	const full = await play(draw([curve(0, 64, hill)]), 0, 2 * SLOTS)
	expect(full.airs).toBe(2)
})
