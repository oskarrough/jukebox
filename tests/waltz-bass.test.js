import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { kit } from '../src/surfaces/lib/kit.js'
import { createSynth } from '../src/synth.js'
import { drawing } from '../src/ui/surface-draft.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../src/play/backings.js'
import { createTrack } from '../src/track/instrument.js'
import { recover, snapshot } from '../src/track/recovery.js'

const on = loadBacking(readFileSync('music/nocturne-in-g-minor.song', 'utf8'), WHOLE)
const waltz = drawingTime(on.sections[0])
const four = drawingTime({ tempo: 96, beats: 4, barDur: 2.5 })
const dur = 60 / 68 / 4
function bass(time = waltz) {
	const clock = { ...time, startTime: 0.1, playing: false, now: () => 0, pos: () => 0 }
	const audio = new OfflineAudioContext(2, 22050, 22050)
	Object.assign(kit(audio).key, { root: 'G', scale: 'minor pent' })
	const notes = [],
		preview = []
	const make = (name, id) =>
		createTrack(name, id, {
			audio,
			clock,
			playNote: (n) => notes.push(n.track.note(n, on.song.key, clock.startTime)),
			previewNote: (n) => preview.push(n),
		})
	const track = make('Your track', 'bass')
	const { surface } = track.active
	function touch(type, at, y) {
		surface.pointer({ type, x: 0.03 + (0.94 * at) / clock.gridSteps, y, w: 960, h: 400, shape: 'sheet' })
	}
	function tap(step, degree) {
		for (const type of ['down', 'up']) touch(type, step + 0.5, 0.88 * (1 - (degree + 0.5) / 8))
	}
	function pull(to) {
		touch('down', surface.state.len ?? clock.gridSteps, 0.94)
		touch('move', to, 0.94)
		touch('up', to, 0.94)
	}
	function play(laps) {
		notes.length = 0
		for (let tick = 0; tick <= laps * clock.ticks; tick++) stepDrawing(clock, tick, track.active)
	}
	return { clock, audio, track, surface, notes, preview, make, tap, pull, play }
}

test('all 48 Bass cells preview and replay their written G minor pitches without a chord row', () => {
	const { clock, track, surface, tap, play, notes, preview } = bass()
	expect(clock.fits('bass')).toBe(true)
	expect(track.active.count()).toBe(0)
	for (let i = 0; i < 48; i++) tap(i, i % 8)
	expect(surface.state.riff).toBe('01234567'.repeat(6))
	play(1)
	expect(preview).toHaveLength(48)
	expect(notes).toHaveLength(49)
	for (const [i, n] of notes.entries()) {
		const cell = i % 48
		const midi = [31, 34, 36, 38, 41, 43, 46, 48][cell % 8]
		expect(preview[cell]).toMatchObject({ cell, midi, duration: dur })
		expect(n).toMatchObject({ step: cell, cell, inst: 'synbass', event: { m: [midi] } })
		expect(n.event.t).toBeCloseTo(i * dur, 10)
	}
})

test('the knot halves a waltz without rounding off the last pickup at the B to A seam', async () => {
	const { track, surface, audio, tap, play, notes, pull } = bass()
	tap(0, 0)
	tap(47, 3)
	pull(24)
	expect(surface.state.riff.length).toBe(48)
	play(3)
	expect(notes).toHaveLength(13)
	for (const [i, n] of notes.entries()) {
		const pickup = i % 2
		expect(n.cell).toBe(pickup ? 47 : 0)
		expect(n.event.t).toBeCloseTo((Math.floor(i / 2) * 24 + pickup * 23.5) * dur, 10)
		expect(n.event.d).toBeCloseTo(dur / 2, 10)
	}
	expect(notes.at(-1).event.t).toBeCloseTo(on.song.intro.dur + on.song.loop.dur, 10)
	// Keep the pickup's release out of the downbeat channel so we can measure both attacks.
	const synth = createSynth(audio, audio.createGain(), { strict: true })
	const stereo = audio.createChannelMerger(2)
	stereo.connect(audio.destination)
	const seam = notes.slice(-2)
	for (const [channel, n] of seam.entries()) {
		const session = synth.session({ voices: track.voices })
		session.ch[n.event.v].input.connect(stereo, 0, channel)
		session.play(n.event, 0.1 + n.time - seam[0].time)
	}
	const wave = await audio.startRendering()
	for (const [channel, at] of [0.1, 0.1 + dur / 2].entries()) {
		const attack = wave.getChannelData(channel).findIndex((v) => Math.abs(v) > 0.0001) / audio.sampleRate
		expect(attack).toBeCloseTo(at, 2)
	}
	pull(48)
	play(1)
	expect(notes.map((n) => n.step)).toEqual([0, 47, 0])
})

test('a 48-cell riff in four stays separate from a waltz with its own knot on reload and clear', () => {
	const { clock, track, make, surface, tap, pull, play, notes } = bass(four)
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, s) => (saved = s), removeItem: () => (saved = null) } }
	const store = drawing('song', tab)
	const reload = () => {
		store.save([snapshot(track)], 0, true)
		return recover(store, make).editing.active.surface
	}
	pull(48)
	tap(47, 5)
	pull(59)
	const old = surface.state
	expect(old.riff.length).toBe(48)
	Object.assign(clock, waltz)
	expect(reload().state.riff).toBe('.'.repeat(48))
	track.active.example()
	play(1)
	expect(notes.filter((n) => n.step % 12 === 0).map((n) => n.label)).toEqual(['G1', 'C2', 'D2', 'D2', 'G1'])
	pull(13)
	play(1)
	expect(notes.filter((n) => n.cell === 0).map((n) => n.step)).toEqual([0, 13, 26, 39, 0])
	const both = reload()
	expect(both.state).toMatchObject({ riff: surface.state.riff, len: 13 })
	const damaged = store.draft
	damaged.tracks[0].drawings.bass.state.waltz.len = 49
	saved = JSON.stringify(damaged)
	expect(recover(store, make).editing.active.count()).toBe(0)
	tap(1, 7)
	expect(surface.state.riff.length).toBe(13)
	surface.clear()
	const hidden = reload()
	Object.assign(clock, four)
	for (const page of [both, hidden, surface]) expect(page.state).toEqual(old)
})
