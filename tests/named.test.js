// Putting a named instrument on another track, silently: what comes along, and what stays where it was.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { parseKey } from '../src/score.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { canTry, describe, fit, tryOn } from '../src/track/named.js'
import { playable } from '../src/track/surfaces.js'

const key = parseKey('Dm')
const stepDur = 0.125
const sound = (inst) => sounds.find((v) => v.inst === inst)
function track(surface) {
	const clock = { steps: 64, beats: 4, stepDur, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const notes = []
	const t = createTrack(surface, surface, { audio: new OfflineAudioContext(1, 1, 44100), clock, playNote: (n) => notes.push(n) })
	const play = () => {
		notes.length = 0
		for (let i = 0; i < 64; i++) t.active.surface.step(i, i * stepDur, stepDur)
		return notes.map((n) => t.note(n, key, 0))
	}
	return { t, play }
}
const phrase = (...at) => ({ v: 2, len: 16, s: Array.from({ length: 16 }, (_, k) => (at.includes(k) ? [k % 12, 2, 7, 9] : 0)) })
const drawings = (t) => JSON.stringify(Object.values(t.surfaces).map(({ surface }) => surface.snapshot?.() ?? surface.state))

test('a swung, swelling flute plays another track’s own phrase, at that track’s own level', () => {
	const from = track('steps')
	from.t.active.surface.setState(phrase(0, 1, 2, 3))
	from.t.instrument = from.t.instrument.change({ sound: sound('flute') })
	from.t.setControl('flute.breath', 'swell')
	from.t.setControl('steps.swing', 0.31)
	from.t.setControl('steps.octave', 0)
	Object.assign(from.t, { level: 0.9, muted: true, kept: [7] })
	const flute = describe(from.t)
	expect(JSON.parse(JSON.stringify(flute))).toEqual(flute)

	const to = track('steps')
	to.t.active.surface.setState(phrase(5, 9, 12))
	to.t.instrument = to.t.instrument.change({ surface: 'drums', row: 1, sound: sound('clap') }).change({ surface: 'steps' })
	to.t.level = 0.35
	const [before, drawn, rows] = [to.play(), drawings(to.t), to.t.instrument.rows]
	to.t.instrument = fit(to.t, flute)
	const after = to.play()
	expect(drawings(to.t)).toBe(drawn)
	expect(after.map((n) => n.step)).toEqual(before.map((n) => n.step))
	expect(after.every((n) => n.inst === 'flute' && n.event.breath[0].shape === '<>')).toBe(true)
	after.forEach((n, i) => {
		expect(n.event.t - n.step * stepDur - Math.floor(i / 3) * 16 * stepDur).toBeCloseTo(n.step % 2 ? 0.31 * stepDur : 0, 9)
		expect(n.event.m[0]).toBe(before[i].event.m?.[0] === undefined ? n.event.m[0] : before[i].event.m[0] + 12)
	})
	expect([to.t.level, to.t.muted, to.t.kept]).toEqual([0.35, false, undefined])
	expect(to.t.instrument.rows).toEqual(rows)

	// It's a copy: neither track, nor the name, follows the others.
	to.t.setControl('flute.breath', 'fall')
	to.t.setControl('steps.swing', 0.1)
	expect(from.t.tones.flute.breath).toBe('swell')
	expect(from.t.surfaces.steps.params.swing).toBe(0.31)
	expect(flute).toMatchObject({ params: { swing: 0.31 }, tones: { flute: { breath: 'swell' } } })
})

test('a kit comes whole, with each row’s settings, and leaves the beat alone', () => {
	const from = track('drums')
	for (const [row, inst] of [
		[0, 'dum'],
		[1, 'trumpet'],
		[2, 'guitar'],
	])
		from.t.instrument = from.t.instrument.change({ row, sound: sound(inst) })
	from.t.tones.trumpet.breath = 'rise'
	from.t.tones.guitar.pick = 'steel'
	const kit = describe(from.t)
	const to = track('drums')
	to.t.active.example()
	const before = to.play().map((n) => [n.row, n.event.t])
	to.t.instrument = fit(to.t, kit)
	const after = to.play()
	expect(after.map((n) => [n.row, n.event.t])).toEqual(before)
	expect(new Set(after.map((n) => `${n.row} ${n.inst}`))).toEqual(new Set(['0 dum', '1 trumpet', '2 guitar']))
	expect(to.t.tones).toMatchObject({ trumpet: { breath: 'rise' }, guitar: { pick: 'steel' } })
	// Its rows survive a trip to the other kit surface.
	expect(to.t.instrument.change({ surface: 'gears' }).rows.map((v) => v.inst)).toEqual(['dum', 'trumpet', 'guitar'])
})

test('on every surface, the settings carried never change the drawing underneath', () => {
	for (const { id } of playable) {
		const from = track(id)
		const { params, specs } = from.t.active
		for (const [name, spec] of Object.entries(specs)) if ('min' in spec) params[name] = spec.min
		const to = track(id)
		to.t.active.example()
		const [drawn, count] = [drawings(to.t), to.t.active.count()]
		const is = describe(from.t)
		to.t.instrument = fit(to.t, is)
		expect([id, drawings(to.t), to.t.active.count()]).toEqual([id, drawn, count])
		for (const name of ['outer', 'middle', 'inner', 'life', 'seed', 'count']) expect(is.params).not.toHaveProperty(name)
	}
})

test('a dropped clip isn’t named', () => {
	const { t } = track('steps')
	const name = describe(t)
	t.instrument = t.instrument.change({ sample: { dispose() {} } })
	expect(canTry(t, name)).toBe(false)
	expect(describe(t)).toBeNull()
})

test('trying one on and letting go leaves the track exactly as it was, on every surface', () => {
	for (const { id } of playable) {
		const from = track(id)
		for (const [name, spec] of Object.entries(from.t.active.specs)) if ('max' in spec) from.t.active.params[name] = spec.max
		from.t.instrument = from.t.instrument.change({ sound: sound('trumpet') })
		from.t.tones.trumpet.breath = 'fall'
		const is = describe(from.t)
		const to = track(id)
		to.t.active.example()
		to.t.instrument = to.t.instrument.change({ sound: sound('flute') })
		to.t.tones.flute.breath = 'rise'
		const all = () =>
			JSON.stringify([to.t.tones, to.t.level, to.t.muted, Object.values(to.t.surfaces).map((s) => s.params), drawings(to.t)])
		const [before, instrument] = [all(), to.t.instrument]
		expect(canTry(to.t, is)).toBe(true)
		const trial = tryOn(to.t, is)
		expect(trial.instrument.sound().inst).toBe('trumpet')
		expect(to.t.tones.trumpet.breath).toBe('fall')
		expect(trial.back()).toBe(instrument)
		expect(all()).toBe(before)
	}
	expect(canTry(track('steps').t, describe(track('drums').t))).toBe(false)
})

test('hold needs a next attack, in both directions', () => {
	for (const id of ['sweep', 'drift', 'bloom']) {
		const { t } = track(id)
		t.instrument = t.instrument.change({ sound: sound('strings') })
		const chord = describe(t)
		t.instrument = t.instrument.change({ sound: sound('piano') })
		const piano = describe(t)
		expect(canTry(t, chord)).toBe(false)
		expect(canTry(t, piano)).toBe(true)
		t.instrument = fit(t, chord)
		expect(canTry(t, piano)).toBe(false)
	}
})

test('a name restores the kit’s own strike points, and older names restore the original strikes', () => {
	const { t } = track('drums')
	for (const [row, inst, strike] of [
		[0, 'atom', 'rim'],
		[1, 'asnare', 'centre'],
	]) {
		t.instrument = t.instrument.change({ row, sound: sound(inst) })
		expect(t.setControl(`${inst}.strike`, strike)).toBe(true)
	}
	const kit = describe(t)
	const other = track('drums').t
	other.instrument = fit(other, kit)
	const heard = [0, 1].map((row) => other.note({ row }, key))
	expect(heard.map((n) => n.voice.spot)).toEqual([1, 0])
	other.instrument = fit(other, { ...kit, tones: {} })
	expect([0, 1].map((row) => other.note({ row }, key).voice.spot)).toEqual([null, null])
	expect(heard.map((n) => n.voice.spot)).toEqual([1, 0])
})

test('Swarm names carry pitch and length, not flight paths or trails', () => {
	const { t, play } = track('swarm')
	t.active.example()
	const drawn = drawings(t)
	expect(t.setControl('swarm.range', 14)).toBe(true)
	expect(t.setControl('swarm.decay', 0.37)).toBe(true)
	expect(t.setControl('swarm.seed', 8)).toBe(true)
	const notes = play().map((n) => n.event)
	expect(notes[0].d).toBe(0.37)
	expect(t.setControl('swarm.trails', false)).toBe(true)
	expect(play().map((n) => n.event)).toEqual(notes)
	expect(drawings(t)).toBe(drawn)
	const pitched = describe(t)
	expect(pitched.params).toEqual({ range: 14, decay: 0.37 })
	t.instrument = t.instrument.change({ sound: sound('kick') })
	expect(t.controls().map((c) => c.id)).toEqual(['swarm.seed', 'swarm.trails'])
	expect(describe(t).params).toEqual({})
	expect(t.setControl('swarm.decay', 1)).toBe(false)
	expect(t.active.params.decay).toBe(0.37)
	const other = track('swarm').t
	other.instrument = fit(other, pitched)
	expect(other.active.params).toMatchObject({ range: 14, decay: 0.37, seed: 1, trails: true })
})
