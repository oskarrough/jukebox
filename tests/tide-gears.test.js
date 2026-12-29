// Tide and Gears under a host's sound, silently: hooks that only write notes down.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import gears from '../jam/src/instruments/gears.js'
import tide, { tideOf, W } from '../jam/src/instruments/tide.js'
import { val } from '../jam/src/instruments/lib/util.js'

const DUR = 0.15625
const START = 0.1

function setup(mod, hooks) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { bpm: 96, steps: 64, stepDur: DUR, startTime: START, playing: true, now: () => START, pos: () => 0 }
	const params = Object.fromEntries(Object.entries(mod.params).map(([k, spec]) => [k, val(spec)]))
	const played = []
	const previewed = []
	const surface = mod.create({
		audio,
		clock,
		params,
		out: audio.destination,
		playNote: (n) => played.push(n),
		previewNote: (n) => previewed.push(n),
		...hooks,
	})
	const run = (from, to) => {
		for (let i = from; i < to; i++) surface.step(i, START + i * DUR, DUR)
	}
	return { surface, played, previewed, run }
}

test('gears are three rows, kick at the bottom, and an empty set is silent', () => {
	const { surface, played, run } = setup(gears)
	surface.setState({ gears: [0, 1, 2].map(() => ({ k: 0, rot: 0 })) })
	run(0, 64)
	expect(played).toEqual([])
	surface.setState({
		gears: [
			{ k: 1, rot: 2 },
			{ k: 1, rot: 1 },
			{ k: 1, rot: 0 },
		],
	})
	run(0, 3)
	expect(played.map((n) => [n.row, n.gear, n.step])).toEqual([
		[0, 2, 0],
		[1, 1, 1],
		[2, 0, 2],
	])
	expect(played[1]).toMatchObject({ tooth: 1, time: START + DUR, duration: DUR, velocity: 0.6 })
})

test('a tap that puts a pulse on a gear previews it, and taking it off is silent', () => {
	const { surface, previewed } = setup(gears)
	surface.clear()
	const tapTop = () => {
		for (const type of ['down', 'up']) surface.pointer({ type, x: 0.5, y: 0.06, w: 200, h: 200 })
	}
	tapTop()
	tapTop()
	expect(previewed.map((n) => [n.row, n.tooth])).toEqual([[2, 0]])
})

const flat = (y) => tideOf(Array(W).fill(y))

test("tide takes the host's chords, mid-bar changes and rests included", () => {
	const chords = (s) => (s < 8 ? { chord: 'C', midi: [48, 52, 55] } : s < 16 ? { chord: 'F#', midi: [54, 58, 61] } : null)
	const { surface, played, run } = setup(tide, { strings: chords })
	surface.setState({ tide: flat(0.5), ink: '3'.repeat(W) })
	run(0, 32)
	expect(played.map((n) => [n.step, n.chord])).toEqual([
		[0, 'C'],
		[8, 'F#'],
	])
	expect([0, 4, 7]).toContain(played[0].midi % 12)
	expect([6, 10, 1]).toContain(played[1].midi % 12)
	expect(played[0].duration).toBeCloseTo(8 * DUR)
	expect(played[1].time).toBeCloseTo(START + 8 * DUR)
})

test('ink does not change the notes, dry water is silent, and a hand previews', () => {
	const notes = (ink) => {
		const { surface, played, run } = setup(tide)
		surface.setState({ tide: flat(0.5), ink: ink.repeat(W) })
		run(0, 64)
		return played
	}
	expect(notes('0').length).toBe(4)
	expect(notes('4')).toEqual(notes('0'))
	const { surface, played, previewed, run } = setup(tide)
	surface.clear()
	run(0, 64)
	expect(played).toEqual([])
	surface.pointer({ type: 'down', x: 0.5, y: 0.9, w: 400, h: 200 })
	surface.pointer({ type: 'move', pressed: true, x: 0.5, y: 0.1, w: 400, h: 200 })
	expect(previewed.length).toBe(2)
	expect(previewed[1].midi).toBeGreaterThan(previewed[0].midi)
})

test('Tide uses the full width of the sheet, including distinct samples near each edge', () => {
	const { surface, previewed } = setup(tide)
	for (const [x, sample] of [
		[0, 0],
		[0.01, 2],
		[0.99, 253],
		[1, W - 1],
	]) {
		surface.clear()
		for (const type of ['down', 'up']) surface.pointer({ type, x, y: 0.5 })
		expect(previewed.at(-1)).toMatchObject({ sample, step: Math.floor(sample / 4) })
		expect(surface.state.tide.search(/[^.]/)).toBe(sample)
	}
})
