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
function crash() {
	return new RingingDrum(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')), rate, 27119, 'crash')
}

test('one crash carries a quiet stroke into an accent, in live blocks, the score and a Jam seat', async () => {
	await ready
	const song = compile('tempo 120\nvoice edge crash vol=1 rev=0\npattern A\nedge | ..o. X..o x... .... |\nloop A')
	expect(song.errors).toEqual([])
	expect(isPhysical('crash')).toBe(true)
	const audio = new OfflineAudioContext(2, rate * 2, rate)
	const merge = audio.createChannelMerger(2)
	merge.connect(audio.destination)
	const session = createSynth(audio, audio.createGain(), { strict: true }).session(song)
	session.ch[0].input.connect(merge, 0, 0)
	const out = audio.createGain()
	out.connect(merge, 0, 1)
	const hit = sound('crash')
	const plate = crash()
	for (const ev of song.loop.events.toReversed()) {
		session.play(ev, ev.t)
		hit({ audio, out }, 60, ev.t, ev.d, ev.vel)
		plate.queue({ frame: Math.round(ev.t * rate), spot: 0.9, vel: ev.vel, tail: 9 * rate })
	}
	const buffer = await audio.startRendering()
	const score = buffer.getChannelData(0).slice()
	const jam = buffer.getChannelData(1).slice()
	const blocks = new Float32Array(score.length)
	for (let i = 0; i < blocks.length; i += 128) plate.read(blocks.subarray(i, i + 128), i)
	plate.free()
	expect(score.some((x) => Math.abs(x) > 0.1)).toBe(true)
	expect(score.every((v, i) => v === jam[i] && Math.abs(v - blocks[i] * 0.61) < 1e-6)).toBe(true)
})

test.each(['hand', 'score'])('plain HTTP: close %s strokes strike one moving crash 16 ms apart', async (source) => {
	const hand = source === 'hand'
	const first = Math.round(rate * (hand ? 0.005 : 0.05))
	const audio = new OfflineAudioContext(1, first + Math.round(rate * 0.03), rate)
	const plate = crash()
	const send = bufferedHat(audio, audio.destination, plate, hand ? plate.prime() : null)
	const reference = crash()
	for (const [tapMs, vel] of [
		[0, 0.42],
		[16, 1.05],
	]) {
		const hit = { frame: first + Math.round((tapMs * rate) / 1000), vel, spot: 0.9, tail: 9 * rate }
		// A coarse device clock can give the same frame to two distinct taps.
		send(hand ? { ...hit, frame: first, tapMs } : { ...hit })
		reference.queue(hit)
		if (hand) await Promise.resolve()
	}
	await Promise.resolve()
	send(null)
	const expected = new Float32Array(audio.length)
	reference.read(expected, 0)
	reference.free()
	const actual = (await audio.startRendering()).getChannelData(0).slice()
	expect(actual.findIndex((x) => Math.abs(x) > 1e-6)).toBe(first)
	expect(actual.every((x, i) => Math.abs(x - expected[i]) < 1e-6)).toBe(true)
})

test('a crash after the full decay starts as it would on a fresh track', () => {
	const plate = crash()
	const length = 9 * rate
	for (const frame of [0, length + 128]) plate.queue({ frame, spot: 0.9, vel: 1.05, tail: length })
	const pcm = new Float32Array(length + 128 + 4096)
	plate.read(pcm, 0)
	plate.free()
	expect(pcm.subarray(length, length + 128).every((x) => x === 0)).toBe(true)
	expect(pcm.subarray(length + 128).every((x, i) => x === pcm[i])).toBe(true)
})

test('the crash demo opens with the two exposed strokes, then a short phrase', () => {
	const song = compile(readFileSync('music/crash.song', 'utf8'))
	expect(song.errors).toEqual([])
	expect(song.loop.dur).toBe((4 * song.beats * 60) / song.tempo)
	expect(song.voices.map((v) => v.inst)).toEqual(['crash'])
	expect(song.loop.events.map((e) => [e.t, e.vel])).toEqual([
		[0, 0.42],
		[3, 1.05],
		[6, 0.8],
		[7.5, 0.42],
		[7.875, 0.42],
		[8.25, 1.05],
	])
})
