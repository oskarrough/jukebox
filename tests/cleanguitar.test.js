// The clean electric guitar: strings, strokes and the amp they share. Rendered offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { cleanAmp, toneControls } from '../src/amp.js'
import { transposeToken } from '../src/key.js'
import { paint } from '../src/ui/paint.js'
import { createSynth } from '../src/synth.js'
import { render } from '../scripts/render.js'

const RATE = 44100
const song = (line, sound = 'cleanguitar') =>
	compile(`tempo 120\nreverb 0\nvoice g ${sound} rev=0 vol=0.01\npattern A\ng | ${line} |\nplay A`)
const play = async (line) => (await render(song(line), 2))[0]
const rms = (x, from, to) => {
	const part = x.subarray(from * RATE, to * RATE)
	return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}
const db = (ratio) => 20 * Math.log10(ratio)
// How much of `hz` is in `x`.
function tone(x, hz) {
	const w = (2 * Math.PI * hz) / RATE
	const along = (wave) => x.reduce((sum, v, i) => sum + v * wave(w * i), 0)
	return Math.hypot(along(Math.cos), along(Math.sin))
}

test('a pick takes :down, :up and :mute, but not the strokes of a bare hand', () => {
	const strum = song('G3+Bb3+D4!:up . G3+Bb3+D4?:down:mute . .... .... ....')
	expect(strum.errors).toEqual([])
	const [up, down] = strum.intro.events
	expect(up.hand.map(({ m }) => m)).toEqual([62, 58, 55])
	expect(down.hand.map(({ m }) => m)).toEqual([55, 58, 62])
	expect(down.hand.every(({ hand }) => hand.mute)).toBe(true)
	// Over the strings before it could be heard as an arpeggio.
	expect(up.hand.at(-1).at - up.hand[0].at).toBeLessThan(0.012)
	expect(song('G3:picado--- .... .... ....').errors[0].msg).toContain('played with a pick')
	expect(song('G3:palm--- .... .... ....').errors[0].msg).toContain('Only eguitar plays :palm')
	// ~ after a stroke is a plain slide here, not a ligado.
	expect(song('G3:down--- ~A3--- .... ....').errors).toEqual([])
})

test('a chop is cut short, a note rings, and a muted stroke is only a scratch', async () => {
	const [chop, note, dead] = await Promise.all(
		['G3+Bb3+D4+F4!:up ... .... .... ....', 'D4--------------- ', 'G3+Bb3+D4+F4!:down:mute--- .... .... ....'].map(play),
	)
	expect(db(rms(chop, 0.25, 0.3) / rms(chop, 0.02, 0.1))).toBeLessThan(-35)
	expect(db(rms(note, 1, 1.1) / rms(note, 0.02, 0.1))).toBeGreaterThan(-20)
	expect(db(rms(dead, 0.25, 0.3) / rms(dead, 0, 0.05))).toBeLessThan(-30)
})

test('a scratch stands up to a chop, and :half lands between them', async () => {
	const [chop, half, dead] = await Promise.all(['', ':half', ':mute'].map((mark) => play(`F3+Bb3+D4+A4:down${mark}- .. .... .... ....`)))
	// The amp and the compressor delay everything by some 25 ms.
	expect(db(rms(dead, 0.02, 0.05) / rms(chop, 0.02, 0.05))).toBeGreaterThan(-3)
	const later = [chop, half, dead].map((x) => db(rms(x, 0.07, 0.11)))
	expect(later[0] - later[1]).toBeGreaterThan(4)
	expect(later[1] - later[2]).toBeGreaterThan(4)
})

test(':gate= shortens one stroke and leaves the next to the voice', async () => {
	const { errors, loop, intro } = song('F3+Bb3+D4:down:gate=0.4 . F3+Bb3+D4!:up . D4:gate=0.25--- .... ....')
	expect(errors).toEqual([])
	const [short, plain, note] = (intro.events.length ? intro : loop).events
	expect(short.d).toBeCloseTo(0.05)
	expect(short.hand[0].d).toBeCloseTo(0.05)
	expect(plain.d).toBeCloseTo(0.125)
	expect(note.d).toBeCloseTo(0.125)
})

test('a scrape takes its time over the strings', () => {
	const strum = song('G3+Bb3+D4:down:mute:scrape . G3+Bb3+D4:down . .... .... ....')
	expect(strum.errors).toEqual([])
	const [slow, quick] = strum.intro.events.map((e) => e.hand.at(-1).at - e.hand[0].at)
	expect(slow).toBeGreaterThan(2 * quick)
})

test('marks that make no sense say so', () => {
	const said = (line, sound) => song(line, sound).errors[0]?.msg ?? ''
	expect(said('G3:half--- .... .... ....')).toContain('go with a stroke')
	expect(said('G3:down:half:mute--- .... .... ....')).toContain('Keep one')
	expect(said('G3:down:gate=2--- .... .... ....')).toContain('0.05 to 1')
	expect(said('G3:down:gate--- .... .... ....')).toContain('0.05 to 1')
	expect(said('G3:down:mute=0.5--- .... .... ....')).toContain('Only :gate takes a number')
	expect(said('G3:down:scrape--- .... .... ....', 'guitar')).toContain('Only cleanguitar')
	expect(said('G3:gate=0.5--- .... .... ....', 'piano')).toContain('Only cleanguitar')
})

test('the score paints a :gate= as one mark, and moves its note', () => {
	const pieces = paint('g | F3+Bb3!:down:gate=0.4 . |', ['g'])
	expect(pieces.map(([, text]) => text).join('')).toBe('g | F3+Bb3!:down:gate=0.4 . |')
	expect(pieces).toContainEqual(['opt', ':gate=0.4', undefined])
	expect(transposeToken('F3:down:gate=0.4--', 2)).toBe('G3:down:gate=0.4--')
})

test('played harder it is louder, where the pushed amp only gets dirtier', async () => {
	const [soft, hard] = await Promise.all(['?', '!!'].map((mark) => play(`G3+Bb3+D4${mark}--- .... .... ....`)))
	expect(db(rms(hard, 0, 0.2) / rms(soft, 0, 0.2))).toBeGreaterThan(6)
})

test('the amp adds next to nothing to one tone, is silent at rest, and drive= pushes it', async () => {
	const amped = async (level, drive) => {
		const audio = new OfflineAudioContext(1, RATE, RATE)
		const box = cleanAmp(audio, { drive })
		const osc = audio.createOscillator()
		osc.frequency.value = 400
		const gain = audio.createGain()
		gain.gain.value = level
		osc.connect(gain).connect(box.input)
		box.output.connect(audio.destination)
		osc.start()
		return (await audio.startRendering()).getChannelData(0).slice()
	}
	const third = (x) => db(tone(x.subarray(RATE / 2), 1200) / tone(x.subarray(RATE / 2), 400))
	expect(third(await amped(0.3, 0))).toBeLessThan(-40)
	expect(third(await amped(0.3, 4))).toBeGreaterThan(-25)
	expect((await amped(0, 0)).every((v) => Math.abs(v) < 1e-6)).toBe(true)
})

test('the tone controls answer like the circuit', () => {
	const [b, a] = toneControls(RATE, 0.6, 0.5, 0.25)
	// Solved node by node from the parts, with the same knobs.
	const circuit = { 80: -3, 300: -8.4, 800: -12, 3000: -5.6 }
	for (const [hz, want] of Object.entries(circuit)) expect(Math.abs(db(tone(b, hz) / tone(a, hz)) - want)).toBeLessThan(0.2)
})

test('a strum prepared ahead of time is the one that plays', async () => {
	const audio = new OfflineAudioContext(1, RATE, RATE)
	const synth = createSynth(audio, audio.destination, { strict: true })
	const strum = song('G3+Bb3+D4!:up--- .... .... ....')
	synth.warm(strum)
	for (let i = 0; i < 200 && (synth.S.dsp?.size ?? 0) < 3; i++) await new Promise((done) => setTimeout(done, 25))
	const ready = [...synth.S.dsp.keys()].toSorted()
	expect(ready.length).toBe(3)
	synth.session(strum).play(strum.intro.events[0], 0)
	expect([...synth.S.dsp.keys()].toSorted()).toEqual(ready)
})
