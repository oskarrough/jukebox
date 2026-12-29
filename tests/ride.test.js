import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { nudge } from '../src/ui/nudge.js'
import { createSynth } from '../src/synth.js'
import { isPhysical } from '../src/dsp.js'
import { RingingDrum } from '../src/hat.js'
import { DSP_WASM_B64 } from '../src/dsp-wasm.js'
import { createScribbleSound } from '../tools/scribble-sound.js'

test('bell and bow share strengths but never switch a hat or a kick to ride', () => {
	const pattern = (inst) =>
		compile(`beats 2
voice top ${inst}
pattern A
top | xXo. bBO. | % |
loop A`)
	const song = pattern('ride')
	expect(song.errors).toEqual([])
	expect(isPhysical('ride')).toBe(true)
	const bar = [[0.8], [1.05], [0.42], [0.8, 'bell'], [1.05, 'bell'], [0.42, 'bell']]
	expect(song.loop.events.map(({ vel, ride }) => (ride ? [vel, ride] : [vel]))).toEqual([...bar, ...bar])
	expect(pattern('kick').errors.map((e) => e.word)).toEqual(['b', 'B', 'O'])
	expect(pattern('hat').errors.map((e) => e.word)).toEqual(['b', 'B'])
	for (const mark of 'bBO') expect(nudge(`h | x${mark}.. |`, 5, 1, false, new Set(['h']))).toBeNull()
})

test('the ride under the band is one ringing plate, the same in live blocks and offline', async () => {
	const song = compile(readFileSync('tests/fixtures/slow-lift.song', 'utf8'))
	expect(song.errors).toEqual([])
	const rate = 44100
	const audio = new OfflineAudioContext(1, rate * 5, rate)
	const session = createSynth(audio, audio.createGain(), { strict: true }).session(song)
	session.ch[0].input.connect(audio.destination)
	const plate = new RingingDrum(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')), rate, 736871, 'ride')
	for (const ev of song.loop.events.filter((e) => e.v === 0 && e.t < 5).reverse()) {
		session.play(ev, ev.t)
		plate.queue({ frame: Math.round(ev.t * rate), spot: ev.ride === 'bell' ? 0.16 : 0.67, vel: ev.vel, tail: rate * 4 })
	}
	const pcm = (await audio.startRendering()).getChannelData(0).slice()
	const live = new Float32Array(pcm.length)
	for (let i = 0; i < live.length; i += 128) plate.read(live.subarray(i, i + 128), i)
	plate.free()
	expect(live.some((v) => Math.abs(v) > 0.01)).toBe(true)
	expect(live.every((v, i) => Math.abs(v * session.ch[0].input.gain.value - pcm[i]) < 1e-6)).toBe(true)
})

test('Scribble can make a grain from a ringing ride without an opening worker', async () => {
	const audio = new OfflineAudioContext(1, 44100, 44100)
	const sound = createScribbleSound(audio, OfflineAudioContext)
	const song = compile(readFileSync('music/ride.song', 'utf8'))
	expect(song.errors).toEqual([])
	expect(await sound.prepare(song.voices[0])).toBe(true)
	sound.dispose()
})
