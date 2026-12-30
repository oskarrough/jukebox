// The electric guitar's palm mutes and the amp its strings share. Rendered offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { createSynth, playSound } from '../src/synth.js'
import { paint } from '../src/ui/paint.js'
import { render } from '../scripts/render.js'

const RATE = 44100
const song = (line, sound = 'eguitar', chords = '') =>
	compile(`tempo 120\nreverb 0\nvoice g ${sound} rev=0 vol=0.01\npattern A\n${chords}\ng | ${line} |\nloop A`)
const rms = (x, from, to) => {
	const part = x.subarray(from * RATE, to * RATE)
	return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}
// Level at `hz` over half a second.
function tone(x, hz, from) {
	let re = 0
	let im = 0
	for (let i = 0; i < RATE / 2; i++) {
		const w = 0.5 - 0.5 * Math.cos((4 * Math.PI * i) / RATE)
		re += w * x[from * RATE + i] * Math.cos((2 * Math.PI * hz * i) / RATE)
		im += w * x[from * RATE + i] * Math.sin((2 * Math.PI * hz * i) / RATE)
	}
	return Math.hypot(re, im)
}
const db = (ratio) => 20 * Math.log10(ratio)

test(':palm marks a struck note, repeats with its bar, and belongs to eguitar', () => {
	const muted = song('[C5]!:palm--- C2--- [Eb5]:palm--- .... | %')
	expect(muted.errors).toEqual([])
	expect(muted.loop.events.map((e) => !!e.palm)).toEqual([true, false, true, true, false, true])
	expect(song('C4:palm--- .... .... ....', 'guitar').errors[0].msg).toContain('Only eguitar plays :palm')
	expect(song('C2--- ----:palm .... ....').errors[0].msg).toContain('on the note you strike')
	expect(paint('g | [C5]!:palm- |', ['g']).filter(([kind]) => kind === 'opt')).toEqual([['opt', ':palm']])
})

test('a power chord is root, fifth and octave from the low strings, written out or from the chord row', () => {
	expect(song('[C5]--- [Bb5]--- .... ....').loop.events.map((e) => e.m)).toEqual([
		[36, 43, 48],
		[46, 53, 58],
	])
	expect(song('x--- .... .... ....', 'eguitar', 'chords | C5 |').loop.events[0].m).toEqual([36, 43, 48])
})

test('a root and fifth meet in one amp, and a hard stroke is barely louder than a soft one', async () => {
	const play = async (line) => (await render(song(line), 2))[0]
	const [root, fifth, both] = await Promise.all(['C2', 'G2', 'C2+G2'].map((note) => play(`${note}--------------- `)))
	// 163.5 Hz is in neither note: only the two together in one tube make it.
	const between = 163.5
	expect(db(tone(both, between, 0.2) / (tone(root, between, 0.2) + tone(fifth, between, 0.2)))).toBeGreaterThan(20)
	const [soft, hard] = await Promise.all(['?', '!!'].map((mark) => play(`[C5]${mark}:palm--- .... .... ....`)))
	expect(db(rms(hard, 0, 0.1) / rms(soft, 0, 0.1))).toBeLessThan(3)
	expect(db(rms(soft, 0, 0.1) / rms(soft, 0.35, 0.45))).toBeGreaterThan(8)
})

test('an amp starts with its first note, one for a track', () => {
	const audio = new OfflineAudioContext(2, RATE, RATE)
	let shapers = 0
	const make = audio.createWaveShaper.bind(audio)
	audio.createWaveShaper = () => (shapers++, make())
	const { voices } = song('....')
	const session = createSynth(audio, audio.destination, { strict: true }).session({ voices })
	expect(shapers).toBe(0)
	for (const t of [0, 0.2]) session.play({ v: 0, vel: 0.8, d: 0.1, m: [36, 43] }, t)
	expect(shapers).toBe(3)
})

test('without a song, notes in one seat share an amp and never sound bare', async () => {
	const take = async (notes) => {
		const audio = new OfflineAudioContext(1, 2 * RATE, RATE)
		const out = audio.createGain()
		out.connect(audio.destination)
		for (const midi of notes) playSound(audio, out, 'eguitar', { midi, t: 0, d: 1.5, vel: 0.8 })
		return (await audio.startRendering()).getChannelData(0).slice()
	}
	const [root, fifth, both] = [await take([36]), await take([43]), await take([36, 43])]
	expect(db(tone(both, 163.5, 0.2) / (tone(root, 163.5, 0.2) + tone(fifth, 163.5, 0.2)))).toBeGreaterThan(20)
})

test('One Beat Short keeps its soft and hard strokes apart, clear of the compressor', async () => {
	const riff = compile(readFileSync(new URL('../music/one-beat-short.song', import.meta.url), 'utf8'))
	const beat = riff.loop.dur / 30
	// The last three beats: six strokes alone, then with the drums and bass.
	const events = riff.loop.events.filter((e) => e.t > 26.9 * beat).map((e) => ({ ...e, t: e.t - 27 * beat }))
	const strokes = async (scale) => {
		const voices = riff.voices.map((v) => ({ ...v, vol: v.vol * scale }))
		const [left] = await render({ ...riff, voices, loop: { ...riff.loop, events } }, 3 * beat)
		return db(rms(left, 2.5 * beat, 3 * beat) / rms(left, 0, 0.5 * beat))
	}
	expect(Math.abs((await strokes(1)) - (await strokes(0.05)))).toBeLessThan(1)
})
