import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { registry } from '../jam/src/instruments/index.js'
import { createSynth } from '../src/synth.js'
import { drawing } from '../src/ui/surface-draft.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../tools/backings.js'
import { createTrack } from '../tools/instrument.js'
import { recover, snapshot } from '../tools/recovery.js'

const on = loadBacking(readFileSync(new URL('../music/nocturne-in-g-minor.song', import.meta.url), 'utf8'), WHOLE)
const waltz = drawingTime(on.sections[0])
const four = drawingTime({ tempo: 96, beats: 4, barDur: 2.5 })
const beat = 60 / 68
function setup(time = waltz) {
	const audio = new OfflineAudioContext(1, 3 * 22050, 22050)
	const clock = { ...time, startTime: 0.1, playing: true, now: () => 0, pos: () => 0 }
	const notes = []
	const make = (name, id) =>
		createTrack(name, id, { audio, clock, playNote: (n) => notes.push(n.track.note(n, on.song.key, clock.startTime)) })
	const track = make('Your track', 'steps')
	const { surface } = track.active
	function tap(k) {
		for (const type of ['down', 'up']) surface.pointer({ type, shape: 'sheet', w: 960, h: 400, x: (k + 0.5) / surface.state.len, y: 0.45 })
	}
	return { audio, clock, make, notes, track, surface, tap }
}

test('Steps plays all 48 sixteenths, not the nearest Swarm slices, across the intro and loop seam', () => {
	const { clock, notes, track, surface, tap } = setup()
	expect(surface.state.s).toHaveLength(12)
	for (let k = 0; k < 12; k++) tap(k)
	surface.state.s[11][1] = 4
	track.active.params.swing = 0.3
	for (let t = 0; t <= 3 * clock.ticks; t++) stepDrawing(clock, t, track.active)
	expect(notes).toHaveLength(145)
	for (const [i, n] of notes.entries()) {
		expect(n.surface).toBe('steps')
		expect(n.track).toBe(track)
		expect(n.step).toBe(i % 12)
		expect(n.event.t).toBeCloseTo(((i + (i % 2) * 0.3) * beat) / 4, 10)
		if (n.step === 11) expect(n.event.d).toBeCloseTo((0.7 * beat) / 4, 10)
	}
	expect(notes.at(-1).event.t).toBeCloseTo(on.song.intro.dur + on.song.loop.dur, 10)
})

test('the example sounds on all three beats and comes back on beat one', async () => {
	const { audio, clock, notes, track } = setup()
	track.active.example()
	for (let tick = 0; tick <= clock.ticks / 4; tick++) stepDrawing(clock, tick, track.active)
	expect(notes.map((n) => n.step)).toEqual([0, 4, 8, 0])
	const session = createSynth(audio, audio.destination, { strict: true }).session({ voices: track.voices })
	for (const n of notes) session.play(n.event, n.time)
	const data = (await audio.startRendering()).getChannelData(0)
	for (const [i, n] of notes.entries()) {
		expect(n.time).toBeCloseTo(clock.startTime + i * beat, 10)
		const at = Math.floor(n.time * audio.sampleRate)
		expect(data.subarray(at, at + 2205).some((v) => Math.abs(v) > 0.001)).toBe(true)
	}
})

test('turning, clearing and recovering a meter page keeps the other one, even when hidden and alone', () => {
	const { clock, track, make, surface, tap } = setup(four)
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, value) => (saved = value), removeItem: () => (saved = null) } }
	const store = drawing('song', tab)
	function reload() {
		store.save([snapshot(track)], 0, true)
		return recover(store, make).editing
	}
	tap(15)
	track.active.params.swing = 0.25
	const original = structuredClone(surface.state)
	Object.assign(clock, waltz)
	expect(reload().active.count()).toBe(0)
	expect(store.draft.tracks[0].drawings.steps.state).toEqual(original)
	tap(11)
	const three = structuredClone(surface.state)
	Object.assign(clock, four)
	expect(surface.state).toEqual(original)
	const both = reload()
	expect(both.active.surface.state).toEqual(original)
	const damaged = store.draft
	damaged.tracks[0].drawings.steps.state.waltz.s[11][1] = 13
	saved = JSON.stringify(damaged)
	expect(recover(store, make).editing.active.count()).toBe(0)
	surface.clear()
	const hidden = reload()
	expect(hidden.active.id).toBe('steps')
	expect(hidden.active.count()).toBe(0)
	Object.assign(clock, waltz)
	for (const restored of [both, hidden]) {
		expect(restored.active.surface.state).toEqual(three)
		expect(restored.active.params.swing).toBe(0.25)
	}
	surface.clear()
	const cleared = reload()
	expect(cleared.active.count()).toBe(0)
	Object.assign(clock, four)
	expect(cleared.active.count()).toBe(0)
})

test('Jam still starts with 16 steps; a host can explicitly request bars of 12', () => {
	const { audio, clock } = setup()
	for (const barSteps of [undefined, 12]) {
		const surface = registry.get('steps').create({ audio, clock, barSteps, params: {} })
		const length = barSteps ?? 16
		expect(surface.state.s).toHaveLength(length)
		surface.bars = 2
		expect(surface.state.s).toHaveLength(2 * length)
		surface.setState(structuredClone(surface.state))
		expect(surface.bars).toBe(2)
	}
})
