import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { INSTRUMENTS } from '../src/instruments.js'
import { parseKey } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { createInstrument, createTrack, sounds } from '../src/track/instrument.js'
import { createSurfaces, playable, madeBy } from '../src/track/surfaces.js'
import { createTake, yours } from '../src/track/take.js'

const sound = (name) => sounds.find((v) => v.inst === name)
const key = parseKey('Eb')
const cello = sound('cello')
const kick = sound('kick')
const startTime = 1
const stepDur = 0.125
const hit = (row) => ({ surface: 'drums', time: startTime, duration: stepDur, velocity: 1.1, row, step: 0 })

// Take real gestures from each example, without rendering the palette.
function examples() {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, bpm: 120, stepDur, startTime, playing: true, now: () => 0, pos: () => 0 }
	const notes = []
	const all = createSurfaces({ audio, clock, playNote: (n) => notes.push(n) })
	for (const { example, surface } of Object.values(all)) {
		example()
		for (let i = 0; i < 64; i++) surface.step(i, startTime + i * stepDur, stepDur)
	}
	return notes
}

test('every surface plays every sound, chosen in either order', () => {
	const notes = examples()
	const ids = new Set(notes.map((n) => n.surface))
	expect(ids).toEqual(new Set(playable.map((it) => it.id)))
	expect(sounds.map((v) => v.inst)).toEqual(INSTRUMENTS.map((v) => v.name))
	for (const surface of ids) {
		const gesture = notes.find((n) => n.surface === surface && (n.row ?? 0) === 0)
		for (const voice of sounds) {
			const a = createInstrument().change({ surface }).change({ sound: voice })
			const b = createInstrument().change({ sound: voice }).change({ surface })
			const n = a.note(gesture, key, startTime)
			expect(b.note(gesture, key, startTime)).toEqual(n)
			expect(sounds[n.event.v]).toBe(voice)
			expect(n.voice).toBe(voice)
			expect(n.event.vel).toBe(gesture.velocity)
			expect(n.event.t).toBe(gesture.time - startTime)
			expect(n.event.d).toBeGreaterThan(0)
			expect(madeBy(n)).toEqual(madeBy(gesture))
			if (voice.drum) {
				expect(n.event).not.toHaveProperty('m')
				expect(n.title).toBe(voice.inst)
			} else expect(n.event.m).toEqual([gesture.midi ?? 51])
		}
	}
})

test('defaults yield even to an explicit pick of the current sound; choosing a row never overwrites it', () => {
	const start = createInstrument()
	expect(start.sound().inst).toBe('vibes')
	expect(start.change({ surface: 'strum' }).sound().inst).toBe('guitar')
	const first = start.change({ sound: start.sound() }).change({ surface: 'strum' }).change({ surface: 'drums' })
	expect(first.rows.map((v) => v.inst)).toEqual(['vibes', 'snare', 'hat'])
	const second = first.change({ row: 1 })
	expect(second.sound().inst).toBe('snare')
	const next = second.change({ surface: 'steps' }).change({ sound: cello }).change({ surface: 'drums' })
	expect(next.rows.map((v) => v.inst)).toEqual(['vibes', 'cello', 'hat'])
	expect(next.change({ surface: 'strum' }).sound()).toBe(cello)
	expect(start.rows.map((v) => v.inst)).toEqual(['kick', 'snare', 'hat'])
})

test('three cellos sound together on distinct pitches; previews agree and follow the key', async () => {
	let track = createInstrument().change({ surface: 'steps', sound: cello }).change({ surface: 'drums' })
	for (const row of [1, 2]) track = track.change({ row, sound: cello })
	const audio = new OfflineAudioContext(2, 22050, 44100)
	const session = createSynth(audio, audio.destination, { strict: true }).session({ voices: sounds })
	for (const { input, v } of session.ch) input.gain.value *= track.gain(v)
	for (const row of [0, 1, 2]) {
		const n = track.note(hit(row), key, startTime)
		expect(n.voice).toBe(cello)
		expect(n.event.m).toEqual([[51, 58, 63][row]])
		expect(n.event.d).toBe(2 * stepDur)
		expect(track.note({ row, velocity: 1.1, duration: stepDur }, key).event).toEqual(n.event)
		expect(track.note(hit(row), parseKey('Dm')).event.m[0]).toBe(n.event.m[0] - 1)
		session.play(n.event, 0.01)
	}
	const peak = Math.max(...(await audio.startRendering()).getChannelData(0).map(Math.abs))
	expect(peak).toBeGreaterThan(0.01)
	expect(peak).toBeLessThan(1)
})

test('a strummed kick keeps string order and its origin, not a sounding chord or pitch', () => {
	const track = createInstrument().change({ sound: kick, surface: 'strum' })
	const down = examples().filter((n) => n.surface === 'strum' && n.slot === 0)
	const notes = down.map((n) => track.note({ ...n, chord: 'Am' }, key, startTime))
	expect(notes.map((n) => n.string)).toEqual([0, 1, 2, 3, 4, 5])
	expect(notes.map((n) => n.event.t)).toEqual(down.map((n) => n.time - startTime))
	expect(notes.every((n) => n.title === 'kick' && !n.event.m && n.chord === 'Am')).toBe(true)
	expect(notes.reduce((sum, n) => sum + n.event.vel * track.gain(n.voice), 0)).toBeLessThan(1)
})

test('the roll keeps the sound and source of each strike through changes to rows and score', () => {
	const track = createInstrument().change({ surface: 'drums', sound: cello })
	const pitched = track.note(hit(0), key, startTime)
	const tapped = track.change({ sound: kick }).note(hit(0), key, startTime)
	const swiped = track
		.change({ surface: 'strum', sound: kick })
		.note({ surface: 'strum', chord: 'Am', string: 2, midi: 57, time: startTime }, key, startTime)
	const take = createTake()
	for (const n of [pitched, tapped, swiped]) take.add(n, n.voice)
	for (const base of [1, 5]) {
		take.show(base, true)
		const { voices, events } = yours.take
		expect(voices).toEqual([cello, expect.objectContaining({ row: 0, drum: true }), kick])
		expect(events.map((e) => e.v)).toEqual([base, base + 1, base + 2])
		expect(events[0].m).toEqual([51])
		expect(events[0].source).toBe(pitched)
		expect(events[2].source).toBe(swiped)
		expect(events[2].m).toBeUndefined()
		expect(sounds[events[2].source.event.v]).toBe(kick)
	}
})

test('a blank second track joins a running drawing on the same clock, without borrowing its notes or sound', () => {
	const pending = []
	const clock = { steps: 64, bpm: 120, stepDur, startTime, playing: true, now: () => 0, pos: () => 0 }
	const ctx = { clock, audio: new OfflineAudioContext(1, 1, 44100), playNote: (n) => pending.push(n) }
	const beat = createTrack('Beat', 'drums', ctx)
	beat.active.example()
	beat.instrument = beat.instrument.change({ row: 1, sound: cello })
	const tune = createTrack('Tune', 'steps', ctx)
	const step = (at) => {
		pending.length = 0
		for (const track of [beat, tune]) track.active.surface.step(at, startTime + at * stepDur, stepDur)
		return pending.map((n) => n.track.instrument.note(n, key, startTime))
	}
	expect(new Set(step(0).map((n) => n.track.name))).toEqual(new Set(['Beat']))
	tune.active.example()
	const notes = step(16)
	expect(notes.some((n) => n.track === beat && n.surface === 'drums')).toBe(true)
	expect(notes.find((n) => n.track === tune)).toMatchObject({ surface: 'steps', inst: 'vibes', event: { t: 16 * stepDur } })
	expect(notes.every((n) => n.event.t === 16 * stepDur)).toBe(true)
	tune.instrument = tune.instrument.change({ surface: 'drums' })
	expect(tune.active.surface.state.hits.every((m) => !m)).toBe(true)
	expect(tune.instrument.rows[1].inst).toBe('snare')
	expect(beat.instrument.rows[1]).toBe(cello)
	tune.active.example()
	tune.active.surface.clear()
	expect(step(32).some((n) => n.track === beat)).toBe(true)
	tune.instrument = tune.instrument.change({ surface: 'steps' })
	expect(step(48).some((n) => n.track === tune && n.inst === 'vibes')).toBe(true)
})

test('new surfaces keep the gesture and sound that made each note, not the next selection', () => {
	const notes = examples()
	for (const [id, inst, source] of [
		['bass', 'synbass', 'Bass cell'],
		['bell', 'glock', 'Bounce 1'],
		['orbits', 'marimba', 'Planet'],
	]) {
		const gesture = notes.find((n) => n.surface === id && (id !== 'bell' || n.bounce === 1))
		const first = createInstrument(id)
		const note = first.note(gesture, key, startTime)
		expect(note.inst).toBe(inst)
		expect(madeBy(note).full).toContain(source)
		const changed = first.change({ sound: cello, surface: 'steps' })
		expect(changed.sound()).toBe(cello)
		expect(note.voice).toBe(sound(inst))
		expect(note.event.m).toEqual([gesture.midi])
	}
})

test('Gears and Drums share the kit, not the take’s gesture', () => {
	let kit = createInstrument('gears').change({ row: 2, sound: cello })
	const gears = examples().filter((n) => n.surface === 'gears')
	const outer = kit.note(
		gears.find((n) => n.row === 2),
		key,
		startTime,
	)
	expect(outer.voice).toBe(cello)
	expect(outer.event.m).toEqual([63])
	expect(madeBy(outer).full).toContain('Outer gear · Tooth')
	const inner = kit.note(
		gears.find((n) => n.row === 0),
		key,
		startTime,
	)
	expect(inner.voice).toBe(kick)
	kit = kit.change({ surface: 'drums' })
	expect(kit.sound()).toBe(cello)
	const bottom = kit.note(hit(0), key, startTime)
	const take = createTake()
	for (const n of [inner, bottom, outer]) take.add(n, n.voice)
	take.show(0, false)
	expect(yours.take.voices).toHaveLength(2)
	expect(yours.take.events.map((e) => e.source.surface)).toEqual(['gears', 'drums', 'gears'])
	expect(yours.take.events.map((e) => e.v)).toEqual([1, 1, 0])
})
