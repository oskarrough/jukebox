// The player’s routes into Sweep, including the filter a scheduled strike must pass to session.play.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createTrack, sounds } from '../src/track/instrument.js'
import { madeBy } from '../src/track/surfaces.js'
import { keep, whyNotKeep } from '../src/keep/keep.js'

function setup(chord = () => ({ tones: [50, 53, 57, 60, 64] })) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: false, now: () => 0, pos: () => 0 }
	const notes = [],
		holds = [],
		preview = []
	const track = createTrack('Test', 'sweep', {
		audio,
		clock,
		chord,
		holdNote(n, i) {
			const held = { n, inst: sounds[i].inst, ends: [] }
			holds.push(held)
			return { set() {}, end: (t) => held.ends.push(t) }
		},
		playNote: (n) => notes.push(track.note(n, { pc: 2, minor: true })),
		previewNote: (n) => preview.push(track.note(n, { pc: 2, minor: true })),
	})
	const { surface } = track.active
	function select(inst) {
		surface.pause()
		track.instrument = track.instrument.change({ sound: { inst } })
	}
	function step(i) {
		clock.playing = true
		surface.step(i % 64, i * clock.stepDur, clock.stepDur)
	}
	const point = (type, x, y) => surface.pointer({ type, x, y, w: 640, h: 320, shape: 'sheet' })
	return { surface, track, notes, holds, preview, select, step, point, clock }
}

test('Sweep: an empty loop is silent; all three held notes share one filter until Stop, then take up the recorded moves on a fresh one', () => {
	const { surface, track, notes, holds, step, point, clock } = setup()
	expect(track.instrument.sound().inst).toBe('saw')
	expect(track.controls().map((c) => c.name)).toEqual(['octave', 'pump'])
	step(0)
	expect([...notes, ...holds]).toEqual([])
	point('down', 0.05, 0.9)
	clock.pos = () => 12
	point('move', 0.9, 0.05)
	point('up', 0.9, 0.05)
	expect(track.active.count()).toBe(13)
	expect(holds.map((h) => h.n.midi)).toEqual([38, 41, 45])
	const first = holds[0].n.through
	expect(first.input.type).toBe('lowpass')
	expect(holds.every((h) => h.n.through === first && h.inst === 'saw')).toBe(true)
	surface.pause()
	expect(holds.every((h) => h.ends.length === 1)).toBe(true)
	step(64)
	expect(holds).toHaveLength(6)
	expect(holds[3].n.through).not.toBe(first)
	expect(holds[3].n.through.input.Q.value).toBeCloseTo(0.4 + 16 * 0.9)
	surface.clear()
	expect(holds.every((h) => h.ends.length === 1)).toBe(true)
	expect(notes).toEqual([])
})

test('Sweep: preview, chord strikes and drum hits all carry the filter, not a graph in the event or an unfiltered Keep', () => {
	const { track, notes, preview, holds, step, point, select } = setup()
	select('piano')
	expect(track.controls().map((c) => c.name)).toEqual(['octave', 'tone'])
	point('down', 0.5, 0.4)
	point('up', 0.5, 0.4)
	expect(preview).toHaveLength(3)
	expect(preview.every((n) => n.through.input.type === 'lowpass')).toBe(true)
	expect(track.active.count()).toBe(0)
	track.active.surface.pause() // Play releases the preview before the new take starts.
	track.active.example()
	for (let i = 0; i < 8; i++) step(i)
	expect(notes.map((n) => n.step)).toEqual([0, 0, 0, 4, 4, 4])
	expect(notes.every((n) => n.through === notes[0].through && !n.event.through)).toBe(true)
	expect(madeBy(notes[0]).full).toContain('resonance')
	const song = { intro: { dur: 0 }, loop: { dur: 8 } }
	const take = { events: notes.map((source) => ({ source })) }
	expect(whyNotKeep(take, track, song)).toContain('filter')
	expect(keep(take, track, song)).toBeNull()
	select('kick')
	expect(track.controls()).toEqual([])
	step(8)
	expect(notes).toHaveLength(7)
	expect(notes[6].through).not.toBe(notes[0].through)
	expect(notes[6].event.m).toBeUndefined()
	expect(holds).toEqual([])
})

test('Sweep: a rest has no pitched sound to filter, but drums still hit', () => {
	const { track, notes, holds, step, select } = setup(() => null)
	track.active.example()
	step(0)
	select('piano')
	step(4)
	expect([...notes, ...holds]).toEqual([])
	select('hat')
	step(8)
	expect(notes.map((n) => n.inst)).toEqual(['hat'])
})
