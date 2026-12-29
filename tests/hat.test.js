import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { strikeHat } from '../src/dsp.js'
import { RingingDrum, bufferedHat } from '../src/hat.js'
import { DSP_WASM_B64 } from '../src/dsp-wasm.js'
import { ready } from '../jam/src/instruments/lib/sounds.js'
import drums from '../jam/src/instruments/drums.js'
import gears from '../jam/src/instruments/gears.js'

const rate = 44100
function pair() {
	const audio = new OfflineAudioContext(2, rate, rate)
	const merger = audio.createChannelMerger(2)
	merger.connect(audio.destination)
	const outs = [0, 1].map((i) => {
		const out = audio.createGain()
		out.connect(merger, 0, i)
		return out
	})
	return { audio, outs }
}
const rms = (y, a, b) => {
	const w = y.slice(Math.round(a * rate), Math.round(b * rate))
	return Math.sqrt(w.reduce((s, x) => s + x * x, 0) / w.length)
}

test('a hi-hat is ready before frame zero even when suspension cannot register in time', async () => {
	const audio = new OfflineAudioContext(1, rate / 2, rate)
	// The native renderer can finish before its thread registers suspend(0).
	audio.suspend = () => new Promise(() => {})
	const start = audio.startRendering
	strikeHat(audio, audio.destination, 0, 0.8, 'open')
	await Promise.resolve() // The foot can still arrive after a microtask checkpoint.
	strikeHat(audio, audio.destination, 0.125, 0, 'foot')
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	expect(audio.startRendering).toBe(start)
	expect(rms(pcm, 0, 0.02)).toBeGreaterThan(0.005)
	expect(rms(pcm, 0.4, 0.5)).toBeLessThan(0.001)
})

test('the pedal closes its own pair and leaves an adjacent open track untouched', async () => {
	const { audio, outs } = pair()
	const song = compile(`tempo 120
voice a hat vol=0.5 rev=0
voice b ohat vol=0.5 rev=0
pattern A
a | O.p. .... .... .... |
b | x... .... .... .... |
loop A`)
	expect(song.errors).toEqual([])
	const session = createSynth(audio, audio.createGain(), { strict: true }).session(song)
	session.ch.forEach((c, i) => c.input.connect(outs[i]))
	for (const e of song.loop.events) session.play(e, e.t)
	const sound = await audio.startRendering()
	const [closed, open] = [0, 1].map((i) => sound.getChannelData(i).slice())
	expect(closed.slice(0, 11025)).toEqual(open.slice(0, 11025))
	expect(rms(closed, 0.26, 0.29)).toBeGreaterThan(rms(open, 0.26, 0.29))
	expect(rms(open, 0.5, 0.7)).toBeGreaterThan(0.001)
	expect(rms(closed, 0.5, 0.7)).toBeLessThan(0.001)
})

test('the live 128-frame stream matches the score across a late hand strike and pedal', async () => {
	const song = compile(readFileSync('tests/fixtures/last-train.song', 'utf8'))
	expect(song.errors).toEqual([])
	const audio = new OfflineAudioContext(1, 2.4 * rate, rate)
	const session = createSynth(audio, audio.createGain(), { strict: true }).session(song)
	session.ch[0].input.connect(audio.destination)
	const hat = new RingingDrum(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')), rate, 981273)
	for (const ev of song.loop.events.filter((e) => e.t < 2.4).reverse()) {
		session.play(ev, ev.t)
		hat.queue({ frame: Math.round(ev.t * rate), hat: ev.hat, vel: ev.vel, pressure: 1, tail: rate })
	}
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	const live = new Float32Array(pcm.length)
	for (let i = 0; i < live.length; i += 128) hat.read(live.subarray(i, i + 128), i)
	hat.free()
	expect(rms(live, 0.6, 0.7)).toBeGreaterThan(3 * rms(live, 0.3, 0.4))
	const level = session.ch[0].input.gain.value
	expect(live.every((x, i) => Math.abs(x * level - pcm[i]) < 0.000001)).toBe(true)
})

test('native Jam Drums and Gears play the same hat in separate seats', async () => {
	await ready
	const { audio, outs } = pair()
	const clock = { steps: 16, stepDur: 0.125, startTime: 0, now: () => 0 }
	const drum = drums.create({ audio, out: outs[0], clock, params: { decay: 0.045 } })
	const gear = gears.create({ audio, out: outs[1], clock, params: { outer: 16, middle: 16, inner: 16, hatOpen: true } })
	drum.setState({ hits: Array(16).fill(4), vel: Array.from({ length: 16 }, () => [6, 6, 4]) })
	gear.setState({
		gears: [
			{ k: 16, rot: 0 },
			{ k: 0, rot: 0 },
			{ k: 0, rot: 0 },
		],
	})
	for (const i of [0, 2]) for (const part of [drum, gear]) part.step(i, i / 8, 0.125)
	const sound = await audio.startRendering()
	const [tick, ring] = [0, 1].map((i) => sound.getChannelData(i).slice())
	expect(tick.slice(0, 11025)).toEqual(ring.slice(0, 11025))
	expect(rms(tick, 0, 0.02)).toBeGreaterThan(0.005)
	expect(rms(ring, 0.5, 0.7)).toBeGreaterThan(10 * rms(tick, 0.5, 0.7))
})

test('plain HTTP: a 5 ms tap and a late pedal replace only the unplayed ring', async () => {
	const rate = 48000
	const module = new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64'))
	const audio = new OfflineAudioContext(1, 2880, rate)
	const send = bufferedHat(audio, audio.destination, new RingingDrum(module, rate, 981273))
	const reference = new RingingDrum(module, rate, 981273)
	// Queue a future strike, then intervene twice inside the same buffer.
	for (const [frame, hat] of [
		[240, 'open'],
		[1270, 'closed'],
		[864, 'foot'],
		[732, 'open'],
	]) {
		const event = { frame, hat, vel: 0.8, pressure: 1, tail: rate }
		send({ ...event })
		reference.queue(event)
		await Promise.resolve()
	}
	send(null)
	const expected = new Float32Array(audio.length)
	reference.read(expected, 0)
	reference.free()
	const actual = (await audio.startRendering()).getChannelData(0).slice()
	expect(actual.findIndex((x) => x !== 0)).toBe(240)
	expect(actual.every((x, i) => Math.abs(x - expected[i]) < 1e-6)).toBe(true)
})
