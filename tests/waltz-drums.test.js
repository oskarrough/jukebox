import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createSynth } from '../src/synth.js'
import { drawing } from '../src/ui/surface-draft.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../src/play/backings.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { recover, snapshot } from '../src/track/recovery.js'

const on = loadBacking(readFileSync('music/nocturne-in-g-minor.song', 'utf8'), WHOLE)
const waltz = drawingTime(on.sections[0])
const four = drawingTime({ tempo: 96, beats: 4, barDur: 2.5 })
function kit(time) {
	const clock = { ...time, startTime: 0.1, playing: true, now: () => 0, pos: () => 0 }
	const audio = new OfflineAudioContext(2, 22050, 22050)
	const notes = []
	const make = (name, id) =>
		createTrack(name, id, { clock, audio, playNote: (n) => notes.push(n.track.note(n, on.song.key, clock.startTime)) })
	const track = make('Your track', 'drums')
	const { surface } = track.active
	function tap(step, row, level) {
		const x = (step + 0.5) / clock.gridSteps
		const y = 1 - (row + 0.1 + (level / 9) * 0.68) / 3
		for (const type of ['down', 'up']) surface.pointer({ type, x, y })
	}
	return { audio, clock, notes, track, make, surface, tap }
}

test('Drums strikes the last sixteenth and next one once each across all four bars and the song seam', async () => {
	const { clock, track, tap, notes, audio } = kit(waltz)
	expect(clock.fits('drums')).toBe(true)
	for (let k = 0; k < 48; k++) tap(k, k % 3, 1 + (k % 9))
	for (let tick = 0; tick <= 3 * clock.ticks; tick++) stepDrawing(clock, tick, track.active)
	expect(notes).toHaveLength(145)
	for (const [i, n] of notes.entries()) {
		const k = i % 48
		expect([n.surface, n.step, n.row, n.level]).toEqual(['drums', k, k % 3, 1 + (k % 9)])
		expect(n.event.t).toBeCloseTo((i * 60) / 68 / 4, 10)
		expect(n.event.d).toBeCloseTo(60 / 68 / 4, 10)
	}
	expect(notes.at(-1).event.t).toBeCloseTo(on.song.intro.dur + on.song.loop.dur, 10)
	// Isolate just the hat at 48 and kick at 1, in their original spacing.
	const session = createSynth(audio, audio.createGain(), { strict: true }).session({ voices: track.voices })
	const merger = audio.createChannelMerger(2)
	merger.connect(audio.destination)
	const seam = notes.slice(-2)
	for (const [channel, n] of seam.entries()) {
		session.ch[n.event.v].input.connect(merger, 0, channel)
		session.play(n.event, 0.1 + n.time - seam[0].time)
	}
	const wave = await audio.startRendering()
	for (const [channel, at] of [0.1, 0.1 + 60 / 68 / 4].entries()) {
		const onset = wave.getChannelData(channel).findIndex((v) => Math.abs(v) > 0.0001) / audio.sampleRate
		expect(onset).toBeCloseTo(at, 2)
	}
})

test('Drums pages keep their own velocities, share the chosen kit and survive reload with the visible page cleared', () => {
	const { clock, track, make, surface, tap } = kit(four)
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, value) => (saved = value), removeItem: () => (saved = null) } }
	const store = drawing('song', tab)
	function reload() {
		store.save([snapshot(track)], 0, true)
		return recover(store, make).editing
	}
	track.instrument = track.instrument.change({ row: 1, sound: sounds.find((v) => v.inst === 'clap') })
	tap(63, 1, 7)
	const original = structuredClone(surface.state)
	Object.assign(clock, waltz)
	expect(surface.state.hits).toHaveLength(48)
	expect(reload().active.count()).toBe(0)
	expect(store.draft.tracks[0].drawings.drums.state).toEqual(original)
	tap(47, 1, 2)
	tap(47, 2, 9)
	const three = structuredClone(surface.state)
	expect(three.hits[47]).toBe(6)
	expect(three.vel[47]).toEqual([6, 2, 9])
	Object.assign(clock, four)
	const both = reload()
	expect(both.active.surface.state).toEqual(original)
	expect(original.hits).toHaveLength(64)
	expect(original.vel[63][1]).toBe(7)
	const damaged = store.draft
	damaged.tracks[0].drawings.drums.state.waltz.vel[47][1] = 10
	saved = JSON.stringify(damaged)
	expect(recover(store, make).editing.active.count()).toBe(0)
	surface.clear()
	const hidden = reload()
	expect(hidden.active.count()).toBe(0)
	Object.assign(clock, waltz)
	for (const restored of [both, hidden]) {
		expect(restored.active.surface.state).toEqual(three)
		expect(restored.instrument.rows[1].inst).toBe('clap')
		expect(restored.instrument.row).toBe(1)
	}
	surface.clear()
	const cleared = reload()
	expect(cleared.active.count()).toBe(0)
	Object.assign(clock, four)
	expect(cleared.active.count()).toBe(0)
})

test('The Drums example accents each waltz downbeat without replacing the other example', () => {
	const { clock, track, surface, notes } = kit(four)
	track.active.example()
	const original = structuredClone(surface.state)
	Object.assign(clock, waltz)
	track.active.example()
	for (let t = 0; t <= clock.ticks; t++) stepDrawing(clock, t, track.active)
	expect(notes.filter((n) => n.inst === 'kick').map((n) => n.step)).toEqual([0, 12, 24, 36, 0])
	expect(notes.at(-2)).toMatchObject({ inst: 'snare', step: 47, level: 3 })
	Object.assign(clock, four)
	expect(surface.state).toEqual(original)
})
