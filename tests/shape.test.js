import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { parseKey } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { drawingTime } from '../tools/backings.js'
import { createPart, sounds } from '../tools/instrument.js'
import { madeBy } from '../tools/surfaces.js'
import { createStrumSound } from '../tools/strum-sound.js'

const rate = 44100
const key = parseKey('Am')
const clock = { steps: 64, bpm: 120, stepDur: 0.125, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
function setup(surface, seconds = 1) {
	const audio = new OfflineAudioContext(1, seconds * rate, rate)
	const notes = []
	const heard = []
	const part = createPart('Test', surface, {
		audio,
		clock,
		playNote: (n) => notes.push(n),
		previewNote: (n) => heard.push(part.note(n, key)),
		strings: () => ({ midi: [55], left: 8 }),
	})
	function step(i) {
		part.active.surface.step(i % 64, i * clock.stepDur, clock.stepDur)
		return part.note(notes.shift(), key)
	}
	const select = (inst, surface, row) => (part.instrument = part.instrument.change({ sound: { inst }, surface, row }))
	return { audio, part, step, select, heard }
}

test('Steps shares swing with the drawing, transposes previews and loops, and keeps its own register', () => {
	const { part, step, select } = setup('steps')
	part.active.surface.state.s[1] = [5, 3, 7, 9]
	expect(part.controls()).toMatchObject([
		{ id: 'steps.swing', owner: 'surface', target: 'next-note', value: 0, min: 0, max: 0.5, step: 0.01 },
		{ id: 'steps.octave', value: -1 },
	])
	const first = step(1)
	expect(part.setControl('steps.swing', 0.35)).toBe(true)
	expect(part.setControl('steps.octave', 0)).toBe(true)
	expect(part.setControl('steps.octave', 0.5)).toBe(false)
	const next = step(65)
	expect(next.event.t).toBeCloseTo((65 + 0.35) * clock.stepDur)
	expect(next.midi).toBe(first.midi + 12)
	expect(part.audition(key, undefined, first).event.m).toEqual([next.midi])
	for (const [type, x] of [
		['down', 0.5],
		['move', 0.5 - 0.1 / 16],
		['up', 0.5 - 0.1 / 16],
	])
		part.active.surface.pointer({ type, x, y: 0.95, w: 800, h: 400, shape: 'sheet' })
	select('kick')
	expect(part.controls().map((c) => c.value)).toEqual([0.25])
	select('cello', 'bass')
	expect(part.setControl('steps.octave', 1)).toBe(false)
	expect(part.setControl('bass.octave', -1)).toBe(true)
	select('cello', 'steps')
	expect(part.controls().map((c) => c.value)).toEqual([0.25, 0])
})

test('breaths belong to the sounding row and part, even while trying a different sound', () => {
	const { part, select } = setup('drums')
	select('trumpet')
	expect(part.controls()).toMatchObject([
		{ id: 'trumpet.breath', owner: 'sound', value: 'normal', options: ['normal', 'rise', 'fall', 'swell'] },
	])
	expect(part.audition(key).event.breath).toBeUndefined()
	part.setControl('trumpet.breath', 'rise')
	const played = part.note({ row: 0 }, key)
	part.setControl('trumpet.breath', 'fall')
	select('flute', 'drums', 1)
	expect(part.audition(key).event.breath).toBeUndefined()
	part.setControl('flute.breath', 'swell')
	expect(part.audition(key).event.breath[0].shape).toBe('<>')
	expect(part.audition(key, { inst: 'trumpet' }).event.breath[0].shape).toBe('>')
	expect(part.note({ row: 0 }, key).event.breath[0].shape).toBe('>')
	expect(played.event.breath).toMatchObject([{ at: 0, d: played.event.d, shape: '<' }])
	expect(setup('steps').part.audition(key, { inst: 'trumpet' }).event.breath).toBeUndefined()
})

// A dry part channel, with no room to carry one gesture over into the next.
const dry = (audio, part) => createSynth(audio, audio.destination, { strict: true }).session(part, audio.destination, audio.createGain())

test('a Steps trumpet swells once per note through the real synth, then returns to normal', async () => {
	const { audio, part, step, select } = setup('steps', 3)
	const session = dry(audio, part)
	select('trumpet')
	part.active.surface.state.s[0] = [7, 8, 8, 9]
	part.setControl('trumpet.breath', 'swell')
	session.play(step(0).event, 0)
	part.setControl('trumpet.breath', 'normal')
	session.play(step(16).event, 2)
	const samples = (await audio.startRendering()).getChannelData(0)
	const power = (t) => samples.slice(t * rate, (t + 0.08) * rate).reduce((sum, v) => sum + v * v, 0)
	expect(power(0.44)).toBeGreaterThan(4 * Math.max(power(0.08), power(0.82)))
	expect(power(2.08)).toBeGreaterThan(4 * power(0.08))
})

test('steel brightens the picker audition and the real Strum worker without changing the drawing or another guitar', async () => {
	const { audio, part, step, heard } = setup('strum', 6)
	const session = dry(audio, part)
	const strings = createStrumSound(audio)
	try {
		for (const type of ['down', 'up']) part.active.surface.pointer({ type, x: 0, y: 1 / 12, w: 800, h: 400, shape: 'sheet' })
		expect(heard[0].steel).toBe(false)
		for (const i of [0, 1]) {
			if (i) part.setControl('guitar.pick', 'steel')
			const n = step(i * 64)
			expect(n.steel).toBe(!!i)
			await strings.warm([n.midi], part.steel)
			strings.pluck(audio.destination, n, i * 1.5)
			session.play(part.audition(key, undefined, n).event, 3 + i * 1.5)
		}
		expect(part.active.surface.state.hits).toEqual([[0, 0, 0.6]])
		expect(sounds.find((v) => v.inst === 'guitar').bright).toBe(1)
		const samples = (await audio.startRendering()).getChannelData(0)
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
	const { part, step, select } = setup('embers')
	const controls = () => part.controls().map((c) => c.id)
	expect(controls()).toEqual(['embers.life', 'embers.range', 'embers.crackle'])
	expect(part.setControl('embers.tone', 1)).toBe(false)
	part.active.surface.setState({ sparks: [{ s: 1, x: 0.5, y: 0.25, born: -1 }] })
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
	const part = createPart('Fire', 'embers', {
		audio: new OfflineAudioContext(1, 1, rate),
		clock: time,
		playNote: (n) => notes.push(part.note(n, key)),
		previewNote: (n) => previews.push(part.note(n, key)),
		playFire: (n) => noise.push(n.kind),
	})
	part.instrument = part.instrument.change({ sound: { inst: 'marimba' } })
	const { surface } = part.active
	function fan() {
		for (const [type, y] of [
			['down', 0.8],
			['move', 0.3],
			['up', 0.3],
		])
			surface.pointer({ type, x: 0.5, y, w: 800, h: 400 })
	}
	part.setControl('embers.crackle', 0)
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
	part.setControl('embers.crackle', 0.35)
	surface.pointer({ type: 'down', x: 0.5, y: 0.8, w: 800, h: 400 })
	expect(noise).toEqual(['pop'])
})

test('silencing fire catches queued and scheduled noise without cutting the voice channel', async () => {
	const { audio, part } = setup('embers', 2)
	const input = audio.createGain()
	input.connect(audio.destination)
	const noise = { kind: 'pop', freq: 2500, q: 2, gain: 0.35, d: 0.07 }
	// The first has already gone to Web Audio; the second is waiting in the host queue.
	part.fire(input, { ...noise, time: 0.1 })
	part.setControl('embers.crackle', 0)
	part.fire(input, { ...noise, time: 0.4, kind: 'crackle' })
	part.fire(input, { ...noise, time: 0.6, kind: 'gust' })
	const voice = audio.createOscillator()
	voice.connect(input)
	voice.start(0.9)
	voice.stop(1)
	part.setControl('embers.crackle', 0.35)
	part.fire(input, { ...noise, time: 1.3 })
	const samples = (await audio.startRendering()).getChannelData(0)
	const peak = (start, end) => samples.slice(start * rate, end * rate).reduce((max, x) => Math.max(max, Math.abs(x)), 0)
	expect(peak(0, 0.8)).toBe(0)
	expect(peak(0.9, 1)).toBeGreaterThan(0.5)
	expect(peak(1.3, 1.5)).toBeGreaterThan(0.001)
})
