// The real Bloom surface, with a host that can only write down the gestures. No sound device.
import { expect, test } from 'bun:test'
import bloom from '../jam/src/instruments/bloom.js'
import { val } from '../jam/src/instruments/lib/util.js'

const dur = 0.125
const slots = (...ys) => Array.from({ length: 64 }, (_, i) => ys[i] ?? null)
const Am = [33, 45, 52, 60, 67, 71, 76] // doubled root, fifth, high third, seventh, ninth, shimmer
const C = [36, 48, 55, 64, 71, 74, 79]

function setup({ playing = true, steps = 64, chord } = {}) {
	const audio = { currentTime: 0, sampleRate: 100, createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }) }
	const params = Object.fromEntries(Object.entries(bloom.params).map(([k, s]) => [k, val(s)]))
	const clock = { playing, steps, startTime: 0, stepDur: dur, now: () => audio.currentTime, pos: () => (audio.currentTime / dur) % steps }
	const notes = []
	const surface = bloom.create({
		audio,
		params,
		clock,
		chord,
		holdNote(start) {
			const n = { start, now: { ...start }, sets: [], ends: [] }
			notes.push(n)
			return {
				set(changes, time) {
					n.sets.push({ ...changes, time })
					Object.assign(n.now, changes)
				},
				end(time) {
					n.ends.push(time)
				},
			}
		},
	})
	const live = () => notes.filter((n) => !n.ends.length)
	const pitches = () => live().map((n) => n.now.midi)
	function step(i) {
		audio.currentTime = Math.max(0, i * dur - 0.05)
		surface.step(i % steps, i * dur, dur)
		return pitches()
	}
	const point = (type, slot, y, alt = false) => surface.pointer({ type, x: (slot + 0.5) / 64, y, w: 640, h: 320, alt })
	return { surface, notes, step, point, live, pitches, params, audio, clock }
}

test('Bloom: a rise adds only a seventh, ninth and shimmer, then sheds them in reverse', () => {
	const { surface, notes, step } = setup()
	surface.setState({ ys: slots(0.85, 0.7, 0.61, 0.5, 0.4, 0.28, 0.1, 0.4, 0.65, 0.85) })
	const heard = Array.from({ length: 11 }, (_, i) => step(i))
	expect(heard).toEqual([4, 4, 5, 5, 6, 6, 7, 6, 5, 4, 0].map((n) => Am.slice(0, n)))
	expect(notes.map((n) => n.start.time / dur)).toEqual([0, 0, 0, 0, 2, 4, 6])
	expect(notes.map((n) => n.ends)).toEqual([10, 10, 10, 10, 9, 8, 7].map((i) => [i * dur]))
	expect(notes[4].start.level).toBeCloseTo((0.5 * (0.45 + 0.75 * 0.39)) / 1.2)
	expect(notes[0].sets[5]).toMatchObject({ tone: 0.9, time: 6 * dur })
	expect(notes[0].sets[5].level).toBeGreaterThan(notes[0].start.level)
	expect(notes.flatMap((n) => n.sets).every((x) => !('midi' in x))).toBe(true)
})

test('a held line changes chords, including over a loop seam, without striking again', () => {
	const { surface, notes, step, params } = setup({ steps: 16 })
	surface.setState({ ys: Array(64).fill(0.05) })
	for (let i = 0; i < 16; i++) expect(step(i)).toEqual(Am)
	expect(step(16)).toEqual(C)
	expect(notes.length).toBe(7)
	notes.forEach((n, i) => expect(n.sets).toEqual([{ time: 2, midi: C[i] }]))
	params.octave += 1
	expect(step(17)).toEqual(C.map((m) => m + 12))
	surface.pause()
	expect(notes.every((n) => n.ends.length === 1)).toBe(true)
})

test('a backing can change harmony mid-bar or go silent under a full line', () => {
	const { surface, step, notes } = setup({
		chord: (i) => (i === 2 ? null : { tones: i === 0 ? [57, 60, 64, 67, 71] : [50, 53, 57, 60, 64] }),
	})
	surface.setState({ ys: Array(64).fill(0.35) })
	expect(step(0)).toEqual(Am.slice(0, 6))
	expect(step(1)).toEqual([26, 38, 45, 53, 60, 64])
	expect(notes).toHaveLength(6)
	expect(step(2)).toEqual([])
	expect(step(3)).toEqual([26, 38, 45, 53, 60, 64])
	expect(notes).toHaveLength(12)
})

test('a stopped drag is one chord until lift or cancel; stored heights are the ones played', () => {
	for (const lift of ['up', 'cancel']) {
		const { surface, notes, point, pitches, step, clock } = setup({ playing: false })
		point('down', 0, 0.95)
		for (let i = 1; i <= 12; i++) point('move', i, 0.95 - 0.07 * i)
		expect(pitches()).toEqual(Am)
		expect(notes).toHaveLength(7)
		expect(notes[0].sets).toHaveLength(12)
		point(lift, 12, 0.11)
		expect(pitches()).toEqual([])
		expect(surface.state.ys.slice(0, 4)).toEqual([0.88, 0.81, 0.74, 0.67])
		clock.playing = true
		expect(step(0)).toEqual(Am.slice(0, 4))
		expect(step(12)).toEqual(Am)
		expect(step(13)).toEqual([])
	}
})

test('filter ink holds its triad, opening and closing without retrigger; erasing removes both inks', () => {
	const { surface, notes, point, step } = setup()
	surface.ink = 'filter'
	point('down', 0, 0.9)
	point('move', 1, 0.6)
	point('move', 2, 0.2)
	point('up', 2, 0.2)
	expect(notes).toEqual([])
	expect(step(0)).toEqual([45, 48, 52])
	expect(step(1)).toEqual([45, 48, 52])
	expect(notes[0].sets).toEqual([{ tone: 0.8, time: dur }])
	expect(notes).toHaveLength(3)
	point('down', 2, 0.5, true)
	point('up', 2, 0.5, true)
	expect(step(2)).toEqual([])
})

test('blank, clear, Stop and disposal leave nothing held, including a start sent ahead', () => {
	for (const done of ['clear', 'pause', 'dispose']) {
		const { surface, step, notes, audio, point } = setup()
		expect(step(0)).toEqual([])
		point('down', 1, 0.1)
		expect(step(1)).toEqual(Am)
		surface[done]()
		surface[done]()
		expect(notes.map((n) => n.ends)).toEqual(Am.map(() => [audio.currentTime]))
		expect(audio.currentTime).toBeLessThan(notes[0].start.time)
	}
})

test('a chord can change between slots of a long loop; erasing the last mark lets go now', () => {
	const { notes, step, point, pitches } = setup({
		steps: 128,
		chord: (i) => ({ tones: i ? [60, 64, 67, 71, 74] : [57, 60, 64, 67, 71] }),
	})
	point('down', 0, 0.1)
	point('up', 0, 0.1)
	expect(step(0)).toEqual(Am)
	expect(step(1)).toEqual(C)
	expect(notes).toHaveLength(7)
	point('down', 0, 0.5, true)
	expect(pitches()).toEqual([])
})

test('a lost preview press after clearing cannot bring the chord back', () => {
	const { surface, notes, point, pitches } = setup({ playing: false })
	point('down', 1, 0.1)
	surface.clear()
	point('move', 2, 0.4)
	expect(pitches()).toEqual([])
	expect(notes).toHaveLength(7)
	expect(surface.state.ys).toEqual(slots())
})
