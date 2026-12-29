import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile, parse } from '../src/score.js'
import { render } from '../scripts/render.js'
import { physicalVoice, renderPhysical } from '../src/dsp.js'

const SR = 44100
const rms = (x, a, b) => Math.hypot(...x.subarray(Math.round(a * SR), Math.round(b * SR))) / Math.sqrt((b - a) * SR)
const dB = (x) => 20 * Math.log10(x)
// Share of the sound above `hz` between `a` and `b` seconds, in dB: a one-pole highpass run twice.
function above(x, a, b, hz) {
	const k = Math.exp((-2 * Math.PI * hz) / SR)
	let high = 0
	let all = 0
	let s1 = 0
	let s2 = 0
	for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) {
		s1 = k * s1 + (1 - k) * x[i]
		const h1 = x[i] - s1
		s2 = k * s2 + (1 - k) * h1
		const h2 = h1 - s2
		high += h2 * h2
		all += x[i] * x[i]
	}
	return 10 * Math.log10(high / all)
}

test('spot places the finger on an upright as it places the stick on a snare; nothing else takes it', () => {
	const song = (voice) => parse(`tempo 120\nvoice b ${voice}\npattern A\nb | D2--- |\nloop A`)
	expect(song('upright').song.voiceMap.b.spot).toBeNull()
	expect(song('upright spot=0').song.voiceMap.b.spot).toBe(0)
	expect(song('upright spot=2').errors[0].msg).toBe('spot takes 0 to 1, by the bridge to up over the fingerboard')
	expect(song('cello spot=0.5').errors[0].msg).toContain('only asnare and upright')
})

test('by the bridge an upright is quieter and brighter at the same pull, up the neck rounder; no spot is the note it always was', () => {
	const note = (spot) => renderPhysical('upright', SR, 73.416, 1, 0.8, spot == null ? {} : { spot }, 7)
	const plain = note(null)
	const bridge = note(0)
	const neck = note(0.9)
	expect(dB(rms(neck, 0, 0.6) / rms(bridge, 0, 0.6))).toBeGreaterThan(5)
	expect(above(bridge, 0.03, 0.5, 300) - above(neck, 0.03, 0.5, 300)).toBeGreaterThan(8)
	expect(note(undefined)).toEqual(plain)

	const ctx = {
		sampleRate: SR,
		createBuffer: (_, length) => ({ duration: length / SR, getChannelData: () => new Float32Array(length) }),
		createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
	}
	const S = { ctx }
	const play = physicalVoice('upright')
	play(S, null, 0, 0.5, 73.416, 0.8, { spot: null }, 0)
	play(S, null, 0, 0.5, 73.416, 0.8, { spot: 0 }, 0)
	play(S, null, 0, 0.5, 73.416, 0.8, { spot: 0.9 }, 0)
	play(S, null, 0, 0.5, 73.416, 0.8, { spot: 0 }, 0)
	// three places, three notes (a repeated pluck takes its next finger, so count the notes, not the takes)
	expect(new Set([...S.dsp.keys()].map((k) => k.split('#')[0])).size).toBe(3)
})

test('the bass fixture plays one bar in three places at one loudness, brightest by the bridge', async () => {
	const song = compile(readFileSync(new URL('./fixtures/bass-spot.song', import.meta.url), 'utf8'))
	expect(song.errors).toEqual([])
	const [left] = await render(song, 15)
	const level = (n) => rms(left, n * 5, n * 5 + 5)
	expect(Math.abs(dB(level(1) / level(0)))).toBeLessThan(1.5)
	expect(Math.abs(dB(level(2) / level(0)))).toBeLessThan(1.5)
	expect(above(left, 5, 10, 300)).toBeGreaterThan(above(left, 0, 5, 300) + 4)
	expect(above(left, 10, 15, 300)).toBeLessThan(above(left, 0, 5, 300))
})
