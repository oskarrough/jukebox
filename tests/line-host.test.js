// Contour on a real track, on the host's clock. Offline only.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { parseKey } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { end } from '../src/player.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { cutContour, playContour } from '../src/track/contour.js'
import { madeBy } from '../src/track/surfaces.js'
import { createTake, yours } from '../src/track/take.js'

const rate = 44100
const key = parseKey('Am')
const start = 0.1
const dur = 0.125
const at = (i) => start + i * dur
function line(audio = new OfflineAudioContext(1, 1, rate), strike = () => {}) {
	const pending = [],
		recent = [],
		attacks = []
	const clock = { steps: 64, stepDur: dur, startTime: start, playing: true, now: () => start, pos: () => 0 }
	const track = createTrack('Line', 'contour', {
		audio,
		clock,
		playNote(n) {
			playContour(n, key, start, pending, (_, note, time) => {
				attacks.push(note)
				strike(note.event, time)
			})
		},
		stopNote({ time }) {
			cutContour(track, time, pending, recent)
		},
	})
	const { surface } = track.active
	function step(i) {
		surface.step(i % 64, at(i), dur)
	}
	function select(sound) {
		surface.pause()
		track.instrument = track.instrument.change({ sound: { inst: sound } })
	}
	return { track, surface, step, select, pending, recent, attacks }
}

test('one drawing, every sound: two breaths, a key per pitch run or three landings', () => {
	const { track, surface, step, select, pending, attacks } = line()
	track.active.example()
	const snapshot = surface.snapshot()
	const play = () => {
		pending.length = attacks.length = 0
		for (let i = 0; i < 64; i++) step(i)
	}
	play()
	expect(attacks.map((n) => [n.inst, n.slot])).toEqual([
		['flute', 0],
		['flute', 46],
	])
	const pitches = pending.map((n) => [n.slot, n.midi, n.event.t, n.event.d])
	expect(pitches.length).toBeGreaterThan(20)
	expect(pitches.length).toBeLessThan(56)
	for (const sound of sounds) {
		select(sound.inst)
		play()
		expect(attacks.every((n) => n.voice === sound)).toBe(true)
		expect(surface.snapshot()).toEqual(snapshot)
		expect(
			track
				.controls()
				.filter((c) => c.owner === 'surface')
				.map((c) => c.name),
		).toEqual(sound.drum ? [] : ['octave', 'range'])
		if (sound.drum) {
			expect(attacks.map((n) => n.slot)).toEqual([0, 20, 46])
			expect(attacks.every((n) => !n.event.m && n.interpretation === 'landings')).toBe(true)
		} else {
			expect(pending.map((n) => [n.slot, n.midi, n.event.t, n.event.d])).toEqual(pitches)
			if (sound.inst !== 'flute') expect(attacks.length).toBe(pitches.length)
		}
	}
})

test('one actual flute attack across the seam, one take origin per pitch, even after switching sounds', async () => {
	const audio = new OfflineAudioContext(1, 10 * rate, rate)
	const session = createSynth(audio, audio.destination, { raw: true, strict: true }).session(
		{ voices: sounds },
		audio.destination,
		audio.createGain(),
	)
	let airs = 0
	const source = audio.createBufferSource.bind(audio)
	audio.createBufferSource = () => {
		airs++
		return source()
	}
	const { surface, step, select, pending, attacks } = line(audio, (event, t) => session.play(event, t))
	surface.setState({ ys: Array.from({ length: 64 }, (_, i) => (i >= 61 ? 0.8 : i < 2 ? 0.6 : i < 5 ? 0.35 : null)) })
	for (let i = 60; i < 72; i++) step(i)
	expect(airs).toBe(1)
	expect(attacks).toHaveLength(1)
	const first = attacks[0].event
	expect({ ...first }.slur).toBeUndefined()
	expect(first.slur.run).toHaveLength(3)
	const take = createTake()
	pending.forEach((n, i) => {
		expect(n.event).toBe(first.slur.run[i])
		expect(n.time).toBeCloseTo(n.event.t + start)
		take.add(n, n.voice)
	})
	select('kick')
	surface.clear()
	take.show(5, false)
	const { events } = yours.take
	expect(events.map((e) => e.source.slot)).toEqual([61, 0, 2])
	expect(events.map((e) => e.source.inst)).toEqual(['flute', 'flute', 'flute'])
	expect(madeBy(events[1].source).full).toContain('Breath from step 62 · Step 1 · 40% up')
	take.reset()
	const samples = (await audio.startRendering()).getChannelData(0)
	for (const i of [62, 65, 68]) expect(samples.slice(at(i) * rate, at(i + 0.5) * rate).some((x) => Math.abs(x) > 0.01)).toBe(true)
})

test('a cut keeps earlier pitches, removes the unheard tail and leaves the other track alone', () => {
	const { track, surface, step, select, pending, recent } = line()
	surface.setState({ ys: Array.from({ length: 64 }, (_, i) => (i < 4 ? 0.8 : i < 10 ? 0.5 : 0.3)) })
	step(0)
	recent.unshift(pending.shift())
	const other = line()
	other.track.active.example()
	other.step(0)
	pending.push(...other.pending)
	expect(cutContour(track, at(2.5), pending, recent)).toBe(true)
	expect(pending).toEqual(other.pending)
	expect(recent[0].event.d).toBeCloseTo(2.5 * dur)
	select('piano')
	step(3)
	expect(pending.at(-1)).toMatchObject({ inst: 'piano', time: at(3), event: { d: dur } })
	step(4)
	surface.state.ys[5] = null
	step(5)
	expect(pending.at(-1).event.d).toBeCloseTo(dur)
})

test('a cut inside the lookahead fades the old breath at its step, not when scheduled', async () => {
	const audio = new OfflineAudioContext(1, rate, rate)
	const level = audio.createGain(),
		wet = audio.createGain()
	level.connect(audio.destination)
	const session = createSynth(audio, audio.destination, { raw: true, strict: true }).session({ voices: sounds }, level, wet)
	const { surface, step } = line(audio, (event, t) => session.play(event, t))
	surface.setState({ ys: Array(64).fill(0.7) })
	step(0)
	end({ level, wet, session, tone: audio.createBiquadFilter(), pan: audio.createStereoPanner() }, audio, 0.005, at(4))
	const samples = (await audio.startRendering()).getChannelData(0)
	expect(samples.slice(at(3) * rate, at(4) * rate).some((x) => Math.abs(x) > 0.01)).toBe(true)
	expect(samples.slice(at(5) * rate).every((x) => Math.abs(x) < 0.0001)).toBe(true)
})
