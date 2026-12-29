import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { parseKey } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { drawingTime } from '../tools/backings.js'
import { createTrack, sounds } from '../tools/instrument.js'
import { madeBy } from '../tools/surfaces.js'
import { createStrumSound } from '../tools/strum-sound.js'

const rate = 44100
const key = parseKey('Am')
const clock = { steps: 64, bpm: 120, stepDur: 0.125, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
function setup(surface, seconds = 1) {
	const audio = new OfflineAudioContext(1, seconds * rate, rate)
	const notes = []
	const heard = []
	const track = createTrack('Test', surface, {
		audio,
		clock,
		playNote: (n) => notes.push(n),
		previewNote: (n) => heard.push(track.note(n, key)),
		strings: () => ({ midi: [55], left: 8 }),
	})
	function step(i) {
		track.active.surface.step(i % 64, i * clock.stepDur, clock.stepDur)
		return track.note(notes.shift(), key)
	}
	const select = (inst, surface, row) => (track.instrument = track.instrument.change({ sound: { inst }, surface, row }))
	return { audio, track, step, select, heard }
}

test('Steps shares swing with the drawing, transposes previews and loops, and keeps its own register', () => {
	const { track, step, select } = setup('steps')
	track.active.surface.state.s[1] = [5, 3, 7, 9]
	expect(track.controls()).toMatchObject([
		{ id: 'steps.swing', owner: 'surface', target: 'next-note', value: 0, min: 0, max: 0.5, step: 0.01 },
		{ id: 'steps.octave', value: -1 },
		{ id: 'vibes.motor', value: 'normal' },
	])
	const first = step(1)
	expect(track.setControl('steps.swing', 0.35)).toBe(true)
	expect(track.setControl('steps.octave', 0)).toBe(true)
	expect(track.setControl('steps.octave', 0.5)).toBe(false)
	const next = step(65)
	expect(next.event.t).toBeCloseTo((65 + 0.35) * clock.stepDur)
	expect(next.midi).toBe(first.midi + 12)
	expect(track.audition(key, undefined, first).event.m).toEqual([next.midi])
	for (const [type, x] of [
		['down', 0.5],
		['move', 0.5 - 0.1 / 16],
		['up', 0.5 - 0.1 / 16],
	])
		track.active.surface.pointer({ type, x, y: 0.95, w: 800, h: 400, shape: 'sheet' })
	select('kick')
	expect(track.controls().map((c) => c.value)).toEqual([0.25])
	select('cello', 'bass')
	expect(track.setControl('steps.octave', 1)).toBe(false)
	expect(track.setControl('bass.octave', -1)).toBe(true)
	select('cello', 'steps')
	expect(track.controls().map((c) => c.value)).toEqual([0.25, 0, 'normal'])
})

test('breaths belong to the sounding row and track, even while trying a different sound', () => {
	const { track, select } = setup('drums')
	select('trumpet')
	expect(track.controls()).toMatchObject([
		{ id: 'trumpet.breath', owner: 'sound', value: 'normal', options: ['normal', 'rise', 'fall', 'swell'] },
	])
	expect(track.audition(key).event.breath).toBeUndefined()
	track.setControl('trumpet.breath', 'rise')
	const played = track.note({ row: 0 }, key)
	track.setControl('trumpet.breath', 'fall')
	select('flute', 'drums', 1)
	expect(track.audition(key).event.breath).toBeUndefined()
	track.setControl('flute.breath', 'swell')
	expect(track.audition(key).event.breath[0].shape).toBe('<>')
	expect(track.audition(key, { inst: 'trumpet' }).event.breath[0].shape).toBe('>')
	expect(track.note({ row: 0 }, key).event.breath[0].shape).toBe('>')
	expect(played.event.breath).toMatchObject([{ at: 0, d: played.event.d, shape: '<' }])
	expect(setup('steps').track.audition(key, { inst: 'trumpet' }).event.breath).toBeUndefined()
})

// A dry track channel, with no room to carry one gesture over into the next.
const dry = (audio, track) => createSynth(audio, audio.destination, { strict: true }).session(track, audio.destination, audio.createGain())

test('a Steps trumpet swells once per note through the real synth, then returns to normal', async () => {
	const { audio, track, step, select } = setup('steps', 3)
	const session = dry(audio, track)
	select('trumpet')
	track.active.surface.state.s[0] = [7, 8, 8, 9]
	track.setControl('trumpet.breath', 'swell')
	session.play(step(0).event, 0)
	track.setControl('trumpet.breath', 'normal')
	session.play(step(16).event, 2)
	const samples = (await audio.startRendering()).getChannelData(0).slice()
	const power = (t) => samples.slice(t * rate, (t + 0.08) * rate).reduce((sum, v) => sum + v * v, 0)
	expect(power(0.44)).toBeGreaterThan(4 * Math.max(power(0.08), power(0.82)))
	expect(power(2.08)).toBeGreaterThan(4 * power(0.08))
})

test('steel brightens the picker audition and the real Strum worker without changing the drawing or another guitar', async () => {
	const { audio, track, step, heard } = setup('strum', 6)
	const session = dry(audio, track)
	const strings = createStrumSound(audio)
	try {
		for (const type of ['down', 'up']) track.active.surface.pointer({ type, x: 0, y: 1 / 12, w: 800, h: 400, shape: 'sheet' })
		expect(heard[0].steel).toBe(false)
		for (const i of [0, 1]) {
			if (i) track.setControl('guitar.pick', 'steel')
			const n = step(i * 64)
			expect(n.steel).toBe(!!i)
			await strings.warm([n.midi], track.steel)
			strings.pluck(audio.destination, n, i * 1.5)
			session.play(track.audition(key, undefined, n).event, 3 + i * 1.5)
		}
		expect(track.active.surface.state.hits).toEqual([[0, 0, 0.6]])
		expect(sounds.find((v) => v.inst === 'guitar').bright).toBe(1)
		const samples = (await audio.startRendering()).getChannelData(0).slice()
		// Steepness relative to amplitude, not loudness.
		function edge(t) {
			const x = samples.slice(t * rate, (t + 0.3) * rate)
			return x.reduce((sum, v, i) => sum + (v - (x[i - 1] ?? 0)) ** 2, 0) / x.reduce((sum, v) => sum + v * v, 0)
		}
		for (const t of [0, 3]) expect(edge(t + 1.5)).toBeGreaterThan(edge(t) * 1.1)
	} finally {
		strings.dispose()
	}
})

test('Embers plays the chosen sound on each spark, even after changing it from a pitch to a hit', () => {
	const { track, step, select } = setup('embers')
	const controls = () => track.controls().map((c) => c.id)
	expect(controls()).toEqual(['embers.life', 'embers.range', 'embers.crackle'])
	expect(track.setControl('embers.tone', 1)).toBe(false)
	track.active.surface.setState({ sparks: [{ s: 1, x: 0.5, y: 0.25, born: -1 }] })
	const first = step(1)
	expect(first.inst).toBe('celesta')
	expect(madeBy(first).full).toContain('Spark 1 · Step 2')
	select('kick')
	expect(controls()).toEqual(['embers.life', 'embers.crackle'])
	const next = step(65)
	expect(next.inst).toBe('kick')
	expect(next.event.m).toBeUndefined()
	expect(madeBy(next)).toEqual(madeBy(first))
})

test('zero Crackle leaves the chosen sound on throws, fans and four-bar repeats', () => {
	const notes = [],
		previews = [],
		noise = []
	const time = { ...clock, ...drawingTime({ tempo: 96, beats: 4, barDur: 2.5 }), playing: false }
	const track = createTrack('Fire', 'embers', {
		audio: new OfflineAudioContext(1, 1, rate),
		clock: time,
		playNote: (n) => notes.push(track.note(n, key)),
		previewNote: (n) => previews.push(track.note(n, key)),
		playFire: (n) => noise.push(n.kind),
	})
	track.instrument = track.instrument.change({ sound: { inst: 'marimba' } })
	const { surface } = track.active
	function fan() {
		for (const [type, y] of [
			['down', 0.8],
			['move', 0.3],
			['up', 0.3],
		])
			surface.pointer({ type, x: 0.5, y, w: 800, h: 400 })
	}
	track.setControl('embers.crackle', 0)
	fan()
	expect(previews.map((n) => n.inst)).toEqual(['marimba'])
	time.playing = true
	fan()
	for (let i = 0; i < 6 * 64; i++) surface.step(i % 64, i * time.stepDur, time.stepDur)
	expect(noise).toEqual([])
	expect(notes.every((n) => n.inst === 'marimba')).toBe(true)
	// The live spark lands once now and returns four times. The preview starts its four repeats on Play.
	const times = (id) => notes.filter((n) => n.ember === id).map((n) => n.time)
	expect(times(previews[0].ember)).toEqual([0.3125, 10.3125, 20.3125, 30.3125])
	expect(times(notes[0].ember)).toEqual([0.3125, 10.3125, 20.3125, 30.3125, 40.3125])
	track.setControl('embers.crackle', 0.35)
	surface.pointer({ type: 'down', x: 0.5, y: 0.8, w: 800, h: 400 })
	expect(noise).toEqual(['pop'])
})

test('silencing fire catches queued and scheduled noise without cutting the voice channel', async () => {
	const { audio, track } = setup('embers', 2)
	const input = audio.createGain()
	input.connect(audio.destination)
	const noise = { kind: 'pop', freq: 2500, q: 2, gain: 0.35, d: 0.07 }
	// The first has already gone to Web Audio; the second is waiting in the host queue.
	track.fire(input, { ...noise, time: 0.1 })
	track.setControl('embers.crackle', 0)
	track.fire(input, { ...noise, time: 0.4, kind: 'crackle' })
	track.fire(input, { ...noise, time: 0.6, kind: 'gust' })
	const voice = audio.createOscillator()
	voice.connect(input)
	voice.start(0.9)
	voice.stop(1)
	track.setControl('embers.crackle', 0.35)
	track.fire(input, { ...noise, time: 1.3 })
	const samples = (await audio.startRendering()).getChannelData(0).slice()
	const peak = (start, end) => samples.slice(start * rate, end * rate).reduce((max, x) => Math.max(max, Math.abs(x)), 0)
	expect(peak(0, 0.8)).toBe(0)
	expect(peak(0.9, 1)).toBeGreaterThan(0.5)
	expect(peak(1.3, 1.5)).toBeGreaterThan(0.001)
})

test('changing a physical control reaches its channel but not another track or an earlier note', () => {
	const { track, select } = setup('steps')
	const other = setup('steps').track
	for (const [id, value, field, expected] of [
		['guitar.pick', 'steel', 'bright', 1.7],
		['piano.tone', 'mellow', 'bright', 0.4],
		['rhodes.pickup', 'bark', 'bright', 1.8],
		['upright.pluck', 'bridge', 'spot', 0],
		['vibes.motor', 'off', 'motor', 0],
		['atom.strike', 'rim', 'spot', 1],
		['asnare.strike', 'centre', 'spot', 0],
	]) {
		select(id.split('.')[0])
		const before = track.audition(key)
		const { v } = before.event
		const original = sounds[v][field]
		expect(track.setControl(id, value)).toBe(true)
		const played = track.note({ surface: 'steps' }, key)
		expect(track.voices[v][field]).toBe(expected)
		expect(other.voices[v][field]).toBe(original)
		expect(before.voice[field]).toBe(original)
		track.restoreTones({})
		expect(track.voices[v][field]).toBe(original)
		expect(played.voice[field]).toBe(expected)
	}
})
