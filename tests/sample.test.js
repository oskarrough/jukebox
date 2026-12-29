import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import Steps from '../jam/src/instruments/steps.js'
import Scribble, { grainOf } from '../jam/src/instruments/scribble.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { wav } from '../scripts/render.js'
import { loadSample } from '../tools/sample-sound.js'
import { createTrack, sounds } from '../tools/instrument.js'
import { drawing } from '../src/ui/surface-draft.js'
import { recover } from '../tools/recovery.js'

const rate = 44100
const offline = () => new OfflineAudioContext(1, rate, rate)
const file = (pcm) => new File([wav([pcm])], 'impulse.wav')
// Two isolated impulses 40 ms apart, after a lead-in longer than a step.
function impulses() {
	const pcm = new Float32Array(rate / 2)
	pcm[8820] = 1
	pcm[10584] = -1
	return file(pcm)
}

test('Steps plays one local clip at original and double speed, on the clock', async () => {
	const audio = offline()
	const sound = await loadSample(audio, impulses())
	const clock = { startTime: 0.1, stepDur: 0.15 }
	Object.assign(kit(audio).key, { root: 'C', scale: 'minor' })
	const steps = Steps.create({ audio, clock, params: { octave: -1, swing: 0 }, playNote: (n) => sound.play(audio.destination, n) })
	for (const [k, y] of [
		[0, 0.45],
		[2, 0],
	]) {
		for (const type of ['down', 'up']) steps.pointer({ type, shape: 'sheet', w: 640, h: 320, x: (k + 0.5) / 16, y })
		steps.step(k, clock.startTime + k * clock.stepDur, clock.stepDur)
	}
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	const hits = []
	for (let i = 0; i < pcm.length; i++) if (Math.abs(pcm[i]) > 0.005 && i / rate - (hits.at(-1) ?? 0) > 0.001) hits.push(i / rate)
	expect(hits).toHaveLength(4)
	expect(hits[0]).toBeCloseTo(0.105, 3)
	expect(hits[1] - hits[0]).toBeCloseTo(0.04, 3)
	expect(hits[2]).toBeCloseTo(0.4025, 3)
	expect(hits[3] - hits[2]).toBeCloseTo(0.02, 3)
})

test('a stopped Steps edit previews the same clip gesture as playback without advancing the clock', async () => {
	const audio = offline()
	const clock = { steps: 64, stepDur: 0.15, startTime: 0.1, playing: false }
	Object.assign(kit(audio).key, { root: 'D', scale: 'minor pent' })
	const previews = [],
		played = []
	const track = createTrack('Track 2', 'steps', { audio, clock, playNote: (n) => played.push(n), previewNote: (n) => previews.push(n) })
	track.instrument = track.instrument.change({ sample: await loadSample(audio, impulses()) })
	const sheet = track.active.surface
	sheet.state.s[1] = [4, 8, 8, 9]
	sheet.state.s[3] = [9, 2, 3, 9]
	for (const k of [1, 2, 3]) sheet.preview(k)
	expect(clock.startTime).toBe(0.1)
	expect(played).toHaveLength(0)
	expect(previews.map((n) => n.midi)).toEqual([60, 72])
	for (const k of [1, 2, 3]) sheet.step(k, clock.startTime + k * clock.stepDur, clock.stepDur)
	expect(previews.map((n) => track.note(n).event)).toEqual(played.map((n) => track.note(n, null, n.time).event))
	expect(previews[0].duration).toBeCloseTo(0.3)
	expect(previews[0].velocity).toBeGreaterThan(previews[1].velocity)
})

test('velocity is bounded, a short note cuts the second impulse, and stop cancels pending hits', async () => {
	const audio = offline()
	const sound = await loadSample(audio, impulses())
	const play = (time, velocity) => sound.play(audio.destination, { midi: 60, velocity, duration: 0.03, time })
	play(0.8, 1)
	sound.stop()
	play(0.1, 1)
	play(0.2, 0.5)
	for (let i = 0; i < 10; i++) play(0.3, 10)
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	const peak = (a, b) => Math.max(...pcm.slice(a * rate, b * rate).map(Math.abs))
	expect(peak(0.1, 0.12)).toBeGreaterThan(0.01)
	expect(peak(0.13, 0.19)).toBe(0)
	expect(peak(0.2, 0.3)).toBeCloseTo(peak(0.1, 0.12) / 2, 3)
	expect(peak(0.3, 0.4)).toBeLessThan(0.49)
	expect(peak(0.4, 1)).toBe(0)
})

test('rejects oversize files before reading, undecodable files, long clips and silence', async () => {
	const audio = offline()
	await expect(loadSample(audio, { size: 2_000_001 })).rejects.toThrow('2 MB')
	await expect(loadSample(audio, new File(['invalid'], 'bad.wav'))).rejects.toThrow('WAV')
	await expect(loadSample(audio, file(new Float32Array(6 * rate)))).rejects.toThrow('5 seconds')
	await expect(loadSample(audio, file(new Float32Array(rate)))).rejects.toThrow('silent')
})

test('Scribble scans the same impulse pair in stroke order: height changes spacing, speed isolates one hit', async () => {
	const audio = new OfflineAudioContext(1, rate * 3, rate)
	const sound = await loadSample(audio, impulses())
	Object.assign(kit(audio).key, { root: 'C', scale: 'minor' })
	const clock = { steps: 16, stepDur: 0.15 }
	const sheet = Scribble.create({
		audio,
		clock,
		params: { octave: 0, range: 14, density: 1, grain: 0.09 },
		playNote: (n) => sound.play(audio.destination, n),
	})
	// Two strokes, each with its pace on the first point. The second runs right to left.
	sheet.setState({
		pts: [
			[0.4, 0.5, 1, grainOf(0.1)],
			[0.4, 0, 0],
			[0.48, 0.5, 1, grainOf(1.6)],
			[0.4, 0.5, 0],
		],
	})
	for (let i = 0; i < clock.steps; i++) sheet.step(i, 0.1 + i * clock.stepDur, clock.stepDur)
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	const hits = []
	for (let i = 0; i < pcm.length; i++)
		if (Math.abs(pcm[i]) > 0.004 && i / rate - (hits.at(-1)?.time ?? 0) > 0.001) hits.push({ time: i / rate, sign: Math.sign(pcm[i]) })
	expect(hits.map((h) => h.sign)).toEqual([1, -1, 1, -1, -1, 1])
	expect(hits[1].time - hits[0].time).toBeCloseTo(0.04, 3)
	expect(hits[3].time - hits[2].time).toBeCloseTo(0.02, 3)
	expect(hits[4].time).toBeCloseTo(1.3 + 0.4 * 0.022, 3)
	expect(hits[5].time).toBeCloseTo(1.9 + 0.4 * 0.022, 3)
})

test('a Scribble tap previews a grain immediately; erasing neither previews nor replays it', async () => {
	const audio = offline()
	const sound = await loadSample(audio, impulses())
	Object.assign(kit(audio).key, { root: 'C', scale: 'minor' })
	const heard = []
	function play(note) {
		heard.push(note)
		sound.play(audio.destination, note)
	}
	const sheet = Scribble.create({
		audio,
		clock: { steps: 16 },
		params: { octave: 0, range: 14, density: 1, grain: 0.09 },
		playNote: play,
		previewNote: play,
	})
	for (const alt of [false, true]) for (const type of ['down', 'up']) sheet.pointer({ type, x: 0.4, y: 0.5, w: 800, h: 240, alt })
	sheet.step(0, 0.5, 0.15)
	expect(heard).toEqual([{ time: 0, midi: 60, scan: 0.4, duration: 0.32 }])
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	expect(Math.max(...pcm.slice(0, rate / 2))).toBeGreaterThan(0.005)
	expect(Math.max(...pcm.slice(rate / 2).map(Math.abs))).toBe(0)
})

test('a local clip strikes on Drift and Bloom; only the ordinary sound survives recovery', async () => {
	const audio = offline()
	const sample = await loadSample(audio, impulses())
	const clock = { steps: 64, stepDur: 0.125, bpm: 120, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const notes = []
	const held = []
	const make = (name, id) =>
		createTrack(name, id, {
			audio,
			clock,
			holdNote(n) {
				held.push(n)
			},
			playNote(n) {
				notes.push(n.track.note(n))
			},
		})
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, value) => (saved = value) } }
	const setup = recover(drawing('song', tab), make)
	const track = setup.mine[1]
	const drums = setup.add()
	track.instrument = track.instrument.change({ sound: { inst: 'sine' } }).change({ sample })
	expect(drums.instrument.sound().inst).toBe('kick')
	expect(track.audition().inst).toBe('sample')
	expect(track.audition(null, { inst: 'piano' }).inst).toBe('piano')
	for (const surface of ['drift', 'bloom']) {
		track.instrument = track.instrument.change({ surface })
		track.active.example()
		notes.length = 0
		for (let i = 0; i < clock.steps; i++) track.active.surface.step(i, i * clock.stepDur, clock.stepDur)
		expect(notes.length).toBeGreaterThan(0)
		for (const n of notes) {
			expect(n.interpretation).toBe('struck')
			expect(n.inst).toBe('sample')
			expect(n.event.m).toEqual([n.midi])
			expect(sounds[n.event.v]).toBeDefined()
		}
	}
	expect(held).toEqual([])
	clock.playing = false
	setup.remember(true, track)
	expect(saved).not.toMatch(/sample|impulse|\.wav|blob:/i)
	expect(recover(drawing('song', tab), make).editing.instrument.sound().inst).toBe('sine')
	expect(track.instrument.change({ sound: { inst: 'strings' } }).sample).toBeNull()
	expect(track.instrument.change({ surface: 'drums' }).sample).toBeNull()
})
