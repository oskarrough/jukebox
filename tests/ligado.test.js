// Ligados on the guitar: one string, struck once, ringing on under the left hand. Offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { compile, excerpt } from '../src/score.js'
import { render } from '../scripts/render.js'

const RATE = 44100
const song = (line, sound = 'guitar') => compile(`tempo 120\nreverb 0\nvoice g ${sound} rev=0 vol=0.1\npattern A\ng | ${line} |\nloop A`)
const errors = (line, sound) => song(line, sound).errors.map((e) => e.msg)
const rms = (x, from, to) => Math.sqrt(x.subarray(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE))
// How much of `hz` is in a tenth of a second from `from`.
const tone = (x, from, hz) => {
	let re = 0
	let im = 0
	for (let i = 0; i < RATE / 10; i++) {
		const w = Math.sin((Math.PI * i * 10) / RATE) ** 2 * x[Math.round(from * RATE) + i]
		re += w * Math.cos((2 * Math.PI * hz * i) / RATE)
		im += w * Math.sin((2 * Math.PI * hz * i) / RATE)
	}
	return Math.hypot(re, im)
}

test('~ after a stroke keeps to the string that was struck, and rings to the end of the last note', () => {
	const { errors, loop } = song('A4:picado- ~Bb4- ~A4- ~G4- ~E4------ .')
	expect(errors).toEqual([])
	const [{ d, hand }] = loop.events[0].hand
	expect(loop.events[0].hand).toHaveLength(1)
	expect(hand.open).toBe(64)
	expect(hand.ligado.map(([, m]) => m)).toEqual([70, 69, 67, 64])
	expect(d).toBeCloseTo(1.88, 1)
	// D4 isn't on the high string, so all three are on the B string.
	expect(song('F4:picado--- ~E4--- ~D4------- ').loop.events[0].hand[0].hand.open).toBe(59)
	// Under a strum it is the nearest string, and the others ring on.
	const strum = song('[Dm]:down--- ~G4--- ~F4-------').loop.events[0].hand
	expect(strum.filter((n) => n.hand.ligado).map((n) => n.m)).toEqual([65])
	for (const n of strum) expect(n.d).toBeGreaterThan(1.9)
})

test('a plain ~ is still the slide it was, and what no hand can slur says so', () => {
	const plain = song('A4--- ~B4--- ~A4:picado--- ....')
	expect(plain.errors).toEqual([])
	expect(plain.loop.events.map((e) => !!e.slur)).toEqual([false, false, false])
	expect(errors('A4:picado------- ~A5-------')[0]).toContain('No finger')
	expect(errors('A4:picado------- ~A4-------')[0]).toContain('No finger')
	expect(errors('A4:picado------- ~[A]-------')[0]).toContain('one finger')
	expect(errors('A4:down:mute------- ~B4-------')[0]).toContain(':mute')
})

test('the string rings through: no new stroke, at the new pitch, softer than the stroke', async () => {
	const [x] = await render(song('A4:picado--- ~B4--- ~A4--- ~E4---'), 2)
	const hz = (m) => 440 * 2 ** ((m - 69) / 12)
	const parts = [69, 71, 69, 64].map((m, i) => {
		const others = [69, 71, 64].filter((o) => o !== m)
		for (const o of others) expect(tone(x, i / 2 + 0.2, hz(m))).toBeGreaterThan(3 * tone(x, i / 2 + 0.2, hz(o)))
		return rms(x, i / 2 + 0.03, i / 2 + 0.2)
	})
	for (const part of parts.slice(1)) {
		expect(part).toBeLessThan(parts[0])
		expect(part).toBeGreaterThan(parts[0] / 8)
	}
	// Just before and after a finger lands the string is never silent.
	const [quick] = await render(song('A4:picado ~B4 ~A4 ~B4-- .... .... ...'), 1)
	for (let t = 0.02; t < 0.5; t += 0.02) expect(rms(quick, t, t + 0.02)).toBeGreaterThan(0.1 * rms(quick, 0.01, 0.1))
})

test('joined in the middle, a ligado is the same string already ringing', async () => {
	const s = song('A4:picado--- ~B4--- ~A4-------')
	const [whole] = await render(s, 2)
	const events = excerpt(
		s.loop.events.map((e) => [e, e.t]),
		0.5,
		2,
	)
	expect(events[0].hand[0].hand.skip).toBeCloseTo(0.5, 1)
	const [cut] = await render({ ...s, loop: { ...s.loop, events } }, 1.4)
	expect(rms(cut, 0.1, 0.4) / rms(whole, 0.6, 0.9)).toBeCloseTo(1, 1)
	// The first note taken out alone stops where it was written to.
	const [alone] = await render({ ...s, loop: { ...s.loop, events: [{ ...s.loop.events[0] }] } }, 2)
	expect(rms(alone, 1, 1.4)).toBeLessThan(0.05 * rms(whole, 1, 1.4))
})
