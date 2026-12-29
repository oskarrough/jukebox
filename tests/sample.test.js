import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import Steps from '../jam/src/instruments/steps.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { wav } from '../scripts/render.js'
import { loadSample } from '../tools/sample-sound.js'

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
	const pcm = (await audio.startRendering()).getChannelData(0)
	const hits = []
	for (let i = 0; i < pcm.length; i++) if (Math.abs(pcm[i]) > 0.005 && i / rate - (hits.at(-1) ?? 0) > 0.001) hits.push(i / rate)
	expect(hits).toHaveLength(4)
	expect(hits[0]).toBeCloseTo(0.105, 3)
	expect(hits[1] - hits[0]).toBeCloseTo(0.04, 3)
	expect(hits[2]).toBeCloseTo(0.4025, 3)
	expect(hits[3] - hits[2]).toBeCloseTo(0.02, 3)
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
	const pcm = (await audio.startRendering()).getChannelData(0)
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
