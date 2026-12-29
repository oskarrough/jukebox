import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { isPhysical } from '../src/dsp.js'
import { DSP_WASM_B64 } from '../src/dsp-wasm.js'
import { RingingDrum, bufferedHat } from '../src/hat.js'
import { ready, sound } from '../jam/src/instruments/lib/sounds.js'

const rate = 44100

test('soft and open tones and slaps share one conga in the score and in a Jam seat', async () => {
	await ready
	const song = compile('tempo 120\nvoice hands conga vol=1 rev=0\npattern A\nhands | x.oX oo.x .Xoo x... |\nloop A')
	expect(song.errors).toEqual([])
	expect(isPhysical('conga')).toBe(true)
	const audio = new OfflineAudioContext(3, rate * 2, rate)
	const merger = audio.createChannelMerger(3)
	merger.connect(audio.destination)
	const seat = audio.createGain()
	seat.connect(merger, 0, 1)
	const neighbour = audio.createGain()
	neighbour.connect(merger, 0, 2)
	const session = createSynth(audio, audio.createGain(), { strict: true }).session(song)
	session.ch[0].input.connect(merger, 0, 0)
	const drum = new RingingDrum(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')), rate, 78871, 'conga')
	const hit = sound('conga')
	for (const ev of song.loop.events.toReversed()) {
		session.play(ev, ev.t)
		hit({ audio, out: seat }, 60, ev.t, ev.d, ev.vel)
		drum.queue({ frame: Math.round(ev.t * rate), vel: ev.vel, slap: ev.vel === 1.05 ? 1 : 0, tail: 2 * rate })
	}
	hit({ audio, out: neighbour }, 60, 1, 0.1, 1.05)
	const rendered = await audio.startRendering()
	const [score, jam, other] = [0, 1, 2].map((i) => rendered.getChannelData(i).slice())
	const live = new Float32Array(score.length)
	for (let i = 0; i < live.length; i += 128) drum.read(live.subarray(i, i + 128), i)
	drum.free()
	expect(other.slice(0, rate).every((v) => v === 0)).toBe(true)
	expect(other.slice(rate).some((v) => Math.abs(v) > 0.1)).toBe(true)
	expect(score.some((v) => Math.abs(v) > 0.1)).toBe(true)
	expect(score.every((v, i) => v === jam[i] && Math.abs(v - live[i] * 1.24) < 1e-6)).toBe(true)
})

test('the conga demo plays all three strengths on the one head', () => {
	const song = compile(readFileSync('music/conga.song', 'utf8'))
	expect(song.errors).toEqual([])
	expect(song.voices.map((v) => v.inst)).toEqual(['conga'])
	expect([...new Set(song.loop.events.map((e) => e.vel))].sort()).toEqual([0.42, 0.8, 1.05])
})

test.each([0, 384])('plain HTTP: slaps 16 ms apart on one tick keep ringing through a %i-frame clock jump', async (jump) => {
	const module = new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64'))
	const rate = 48000
	const audio = new OfflineAudioContext(1, 3800, rate)
	const drum = new RingingDrum(module, rate, 78871, 'conga')
	let now = 0
	const clock = {
		sampleRate: rate,
		get currentTime() {
			return now
		},
		createBuffer: audio.createBuffer.bind(audio),
		createBufferSource: audio.createBufferSource.bind(audio),
	}
	const send = bufferedHat(clock, audio.destination, drum, drum.prime())
	const reference = new RingingDrum(module, rate, 78871, 'conga')
	for (const [tapMs, frame, expected, vel] of [
		[0, 240, 240, 0.42],
		[32, 1776, 1776 + jump, 1.05],
		[48, 1776, 2544 + jump, 1.05],
	]) {
		const event = { frame, tapMs, vel, slap: vel > 0.95 ? 1 : 0, tail: 2 * rate }
		if (tapMs === 32) now = 1536 / rate
		// The device advances as the first slap is being queued.
		if (tapMs === 32 && jump)
			clock.createBufferSource = () => {
				now = (1776 + jump) / rate
				return audio.createBufferSource()
			}
		send(event)
		reference.queue({ ...event, frame: expected })
		await Promise.resolve()
	}
	send(null)
	const expected = new Float32Array(audio.length)
	reference.read(expected, 0)
	reference.free()
	const actual = (await audio.startRendering()).getChannelData(0).slice()
	expect(actual.findIndex((v) => Math.abs(v) > 1e-6)).toBe(241)
	expect(actual.every((v, i) => Math.abs(v - expected[i]) < 1e-6)).toBe(true)
})
