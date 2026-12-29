import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { render } from '../scripts/render.js'
import { physicalVoice, renderPhysical } from '../src/dsp.js'

const SR = 44100
const rms = (x, a, b) => Math.hypot(...x.subarray(Math.round(a * SR), Math.round(b * SR))) / Math.sqrt((b - a) * SR)
const dB = (x) => 20 * Math.log10(x)
// How alike the sound is to itself one period of `f` later, over 30 ms from `t`.
function repeats(x, t, f) {
	const lag = SR / f
	const whole = Math.floor(lag)
	const part = lag - whole
	let ab = 0
	let aa = 0
	let bb = 0
	for (let i = Math.round(t * SR), end = i + Math.round(0.03 * SR); i < end; i++) {
		const y = x[i + whole] * (1 - part) + x[i + whole + 1] * part
		ab += x[i] * y
		aa += x[i] * x[i]
		bb += y * y
	}
	return ab / Math.sqrt(aa * bb + 1e-30)
}
// Seconds until the tone is there: the sound repeats at the note's period and is within 20 dB of
// `top`, the level the note settles at. Before that it is air and the bore's faint answer to it.
function toneAt(x, f, top, from = 0) {
	for (let t = from; t < from + 1; t += 0.005) if (repeats(x, t, f) > 0.8 && rms(x, t, t + 0.03) > 0.1 * top) return t - from
	return Infinity
}

test('a sax keeps < and > as its breath; a clarinet ignores them', () => {
	const song = (inst) => compile(`reverb 0\nvoice a ${inst}\npattern A\na | D4<--- ---- ---- >---- |\nloop A`)
	expect(song('sax').errors).toEqual([])
	expect(song('sax').loop.events[0].breath.map((b) => b.shape)).toEqual(['<', '', '', '>'])
	expect(song('clarinet').loop.events[0].breath).toBeUndefined()
})

test('on the breath a sax note comes in late and soft, then reaches the tongued note; marks it cannot play change nothing', () => {
	const note = (breath) => renderPhysical('sax', SR, 293.66, 2, 0.8, { breath }, 7)
	const tongued = note(null)
	const onBreath = note([{ at: 0, d: 2, shape: '<' }])
	const top = rms(tongued, 1.8, 1.95)
	expect(toneAt(tongued, 293.66, top)).toBeLessThan(0.06)
	const late = toneAt(onBreath, 293.66, top)
	expect(late).toBeGreaterThan(0.12)
	expect(late).toBeLessThan(0.45)
	// air first: something sounds before the tone, 30 to 50 dB under the note, and it is not the note
	expect(dB(rms(onBreath, 0.05, 0.1) / top)).toBeGreaterThan(-50)
	expect(dB(rms(onBreath, 0.05, 0.1) / top)).toBeLessThan(-30)
	expect(repeats(onBreath, 0.05, 293.66)).toBeLessThan(0.5)
	// it swells: softer just after it arrives than at the top, where it meets the tongued note
	expect(dB(rms(onBreath, 1.8, 1.95) / rms(onBreath, late + 0.1, late + 0.2))).toBeGreaterThan(1)
	// same pressure at the top, but the rounder state it settles in carries about 2 dB more sound
	expect(dB(rms(onBreath, 1.8, 1.95) / top)).toBeGreaterThan(0)
	expect(dB(rms(onBreath, 1.8, 1.95) / top)).toBeLessThan(3.5)
	expect(note([{ at: 0, d: 2, shape: '', vib: 'vib' }])).toEqual(tongued)

	const ctx = {
		sampleRate: SR,
		createBuffer: (_, length) => ({ duration: length / SR, getChannelData: () => new Float32Array(length) }),
		createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
	}
	const S = { ctx }
	const play = physicalVoice('sax')
	play(S, null, 0, 1, 293.66, 0.8, { breath: null })
	play(S, null, 0, 1, 293.66, 0.8, { breath: [{ at: 0, d: 1, shape: '<' }] })
	play(S, null, 0, 1, 293.66, 0.8, { breath: [{ at: 0, d: 1, shape: '<>' }] })
	play(S, null, 0, 1, 293.66, 0.8, { breath: [{ at: 0, d: 1, shape: '<' }] })
	expect(S.dsp.size).toBe(3)
})

test('the breath phrase plays tongued, then on the breath: the long notes arrive later and end as loud', async () => {
	const song = compile(readFileSync(new URL('./fixtures/sax-breath.song', import.meta.url), 'utf8'))
	expect(song.errors).toEqual([])
	const [left] = await render(song, 12)
	// D4 opens each half: tongued at 0 s, on the breath at 6 s
	const top = rms(left, 2.5, 2.9)
	expect(toneAt(left, 293.66, top, 0)).toBeLessThan(0.08)
	expect(toneAt(left, 293.66, top, 6)).toBeGreaterThan(0.12)
	expect(dB(rms(left, 8.5, 8.9) / top)).toBeGreaterThan(-0.5)
	expect(dB(rms(left, 8.5, 8.9) / top)).toBeLessThan(3.5)
	// the F4 on one breath dies back, the tongued one holds
	expect(dB(rms(left, 5.7, 5.95) / rms(left, 11.7, 11.95))).toBeGreaterThan(2)
})
