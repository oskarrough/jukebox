import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { drawing } from '../src/ui/surface-draft.js'
import { createTrack } from '../src/track/instrument.js'
import { keep, whyNotKeep } from '../src/keep/keep.js'
import { recover, snapshot } from '../src/track/recovery.js'
import { madeBy } from '../src/track/surfaces.js'

function setup() {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: false, now: () => 0, pos: () => 0 }
	const notes = [],
		previews = []
	const make = (name, id) =>
		createTrack(name, id, {
			audio,
			clock,
			playNote: (n) => notes.push(n.track.note(n, { pc: 2, minor: true })),
			previewNote: (n) => previews.push(n),
		})
	function play(track) {
		clock.playing = true
		for (let i = 0; i < 64; i++) track.active.surface.step(i, i * clock.stepDur, clock.stepDur)
		clock.playing = false
		return notes.splice(0)
	}
	return { make, play, previews, notes }
}

test('two full Scribble drawings fit alongside every other example, keeping exact pitch, stroke timing and grain length without storing the clip', () => {
	const { make, play, previews, notes } = setup()
	let raw
	const tab = { localStorage: { getItem: () => raw, setItem: (_, s) => (raw = s) } }
	const store = drawing('song', tab)
	const tracks = ['hat', 'piano'].map((inst, i) => {
		const t = make(`Track ${i + 1}`, 'scribble')
		for (const sheet of Object.values(t.surfaces)) sheet.example()
		t.instrument = t.instrument.change({ sound: { inst } })
		const range = 13 + i
		t.setControl('scribble.range', range)
		// Deliberately straddle pitch boundaries by one ulp: rounding y can move a note a whole scale degree.
		const pts = Array.from({ length: 400 }, (_, k) => {
			const x = ((k * Math.PI) / 12 + i / 3) % 1
			const y = 1 - ((k % range) + 0.5) / range + (k % 2 ? 1 : -1) * Number.EPSILON
			return [x, y, ...(k % 7 === 0 ? [1, (22 + (k % 299)) / 1000] : [0])]
		})
		t.active.surface.setState({ pts })
		return t
	})
	tracks[1].instrument = tracks[1].instrument.change({ sample: { name: 'not-in-draft', data: 'never-store-this' } })
	store.save(tracks.map(snapshot), 1, true)
	expect(raw.length).toBeLessThan(32768)
	expect(raw).not.toContain('not-in-draft')
	expect(raw).not.toContain('never-store-this')
	const { mine, editing } = recover(store, make)
	expect(editing).toBe(mine[1])
	expect(mine.map((t) => t.instrument.sound().inst)).toEqual(['hat', 'piano'])
	expect(notes).toEqual([])
	expect(previews).toEqual([])
	for (const [i, t] of mine.entries()) {
		const pts = t.active.surface.state.pts
		expect(pts).toHaveLength(400)
		expect(
			pts.every(([x, ...rest], k) => {
				const [before, ...other] = tracks[i].active.surface.state.pts[k]
				return Math.abs(before - x) * 5 < 0.00000026 && String(rest) === String(other)
			}),
		).toBe(true)
		const phrase = (t) => play(t).map(({ time, duration, midi }) => [time, duration, midi])
		const before = phrase(tracks[i])
		expect(before).toHaveLength(128)
		expect(phrase(t)).toEqual(before)
	}
})

test('Scribble scans a drum at the drawn pitch; changing sounds keeps the grains, never dry notes in Keep', () => {
	const { make, play, previews } = setup()
	const t = make('Track', 'scribble')
	expect(play(t)).toEqual([])
	t.instrument = t.instrument.change({ sound: { inst: 'hat' } })
	expect(t.controls().map((c) => c.name)).toEqual(['octave', 'range'])
	const { surface } = t.active
	for (const [type, x, y] of [
		['down', 0.2, 0.7],
		['move', 0.9, 0.1],
		['up', 0.9, 0.1],
	])
		surface.pointer({ type, x, y, w: 600, h: 300, shape: 'sheet' })
	expect(previews.map((n) => n.scan)).toEqual([0.2, 0.9])
	const hat = play(t)
	expect(hat[0].midi).toBeLessThan(hat[1].midi)
	expect(hat.every((n) => n.event.d === n.duration && !n.event.m)).toBe(true)
	expect(madeBy(hat[0]).full).toContain('20%')
	t.instrument = t.instrument.change({ sound: { inst: 'strings' } })
	const sustained = play(t)
	expect(sustained.map((n) => n.event.m[0])).toEqual(hat.map((n) => n.midi))
	expect(sustained.map((n) => n.scan)).toEqual([0.2, 0.9])
	const take = { events: sustained.map((source) => ({ source })) }
	const song = { intro: { dur: 0 }, loop: { dur: 8 } }
	expect(whyNotKeep(take, t, song)).toContain('grains')
	expect(keep(take, t, song)).toBeNull()
})
