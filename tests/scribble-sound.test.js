import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import Scribble, { grainOf } from '../jam/src/instruments/scribble.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { sounds } from '../tools/instrument.js'
import { createScribbleSound } from '../tools/scribble-sound.js'

const rate = 44100
const voice = (inst) => sounds.find((v) => v.inst === inst)
const peak = (pcm) => Math.max(...pcm.map(Math.abs))

// Four points: two heights on a slow stroke, then the same two on a quick one.
async function draw(inst) {
	const audio = new OfflineAudioContext(1, rate * 2.4, rate)
	const sound = createScribbleSound(audio, OfflineAudioContext)
	expect(await sound.prepare(voice(inst))).toBe(true)
	Object.assign(kit(audio).key, { root: 'C', scale: 'minor' })
	const clock = { steps: 16, stepDur: 0.15 }
	const sheet = Scribble.create({
		audio,
		clock,
		params: { octave: 0, range: 14, density: 1, grain: 0.09 },
		playNote: (n) => sound.play(audio.destination, n),
	})
	sheet.setState({
		pts: [
			[0.5, 0.5, 1, grainOf(0.1)],
			[0.5, 0, 0],
			[0.5, 0.5, 1, grainOf(1.6)],
			[0.5, 0, 0],
		],
	})
	for (let i = 0; i < clock.steps; i++) sheet.step(i, i * clock.stepDur, clock.stepDur)
	const pcm = (await audio.startRendering()).getChannelData(0)
	sound.dispose()
	return Array.from({ length: 4 }, (_, i) => pcm.slice(i * rate * 0.6, (i + 1) * rate * 0.6))
}

test('Scribble transposes one dry C4 up an octave, and a fast stroke shortens the grain', async () => {
	const [low, high, quick] = await draw('sine')
	const hz = (wave) => wave.slice(rate * 0.05, rate * 0.25).filter((x, i, a) => x > 0 && a[i - 1] <= 0).length * 5
	expect(hz(low)).toBeCloseTo(262, -1)
	expect(hz(high)).toBeCloseTo(523, -1)
	expect(peak(low.slice(0.27 * rate))).toBeGreaterThan(0.001)
	expect(peak(quick)).toBeGreaterThan(0.001)
	expect(peak(quick.slice(0.023 * rate))).toBe(0)
})

test('the same stroke speeds up a single short hat hit instead of playing four new hits', async () => {
	const [low, high, quick] = await draw('hat')
	const last = (wave) => wave.findLastIndex((x) => Math.abs(x) > 0.00001)
	expect(last(low)).toBeGreaterThan(rate * 0.022)
	expect(last(high) / last(low)).toBeCloseTo(0.5, 1)
	expect(last(quick)).toBeLessThan(rate * 0.023)
	expect(peak(quick)).toBeGreaterThan(0.001)
})

test('a short hit fills the horizontal scan, including the last tenth', async () => {
	const audio = new OfflineAudioContext(1, rate, rate)
	const sound = createScribbleSound(audio, OfflineAudioContext)
	await sound.prepare(voice('hat'))
	for (let i = 0; i < 10; i++) sound.play(audio.destination, { time: i / 10, midi: 60, scan: i / 9, duration: 0.022 })
	const pcm = (await audio.startRendering()).getChannelData(0)
	for (let i = 0; i < 10; i++) expect(peak(pcm.slice((i * rate) / 10, ((i + 1) * rate) / 10))).toBeGreaterThan(0.001)
	sound.dispose()
})

test('superseded picks are silent, repeated grains share one physical render, stop keeps it, dispose drops it', async () => {
	const audio = new OfflineAudioContext(1, rate, rate)
	let renders = 0
	function Offline(...args) {
		renders++
		return new OfflineAudioContext(...args)
	}
	const sound = createScribbleSound(audio, Offline)
	const play = (time) => sound.play(audio.destination, { time, scan: 0.25, midi: 60, duration: 0.09 })
	const old = sound.prepare(voice('kick'))
	const pick = sound.prepare(voice('piano'))
	expect(play(0)).toBe(false)
	expect(await old).toBe(false)
	expect(await pick).toBe(true)
	play(0.1)
	sound.stop()
	expect(sound.prepare(voice('piano'))).toBe(pick)
	for (let i = 0; i < 200; i++) play(0.4)
	expect(renders).toBe(1)
	const pcm = (await audio.startRendering()).getChannelData(0)
	expect(peak(pcm.slice(0, rate * 0.3))).toBe(0)
	expect(peak(pcm)).toBeGreaterThan(0.001)
	expect(peak(pcm)).toBeLessThan(0.49)
	sound.dispose()
	expect(play(0.7)).toBe(false)
	expect(await sound.prepare(voice('hat'))).toBe(false)
})
