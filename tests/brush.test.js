import { expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { render, measure } from '../scripts/render.js'

test('hold one brush stroke for a continuous sweep; an unheld stroke still taps', async () => {
	const song = compile(`tempo 120
voice hand brush rev=0
pattern A
hand | x------- x... .... | % |
loop A`)
	expect(song.errors).toEqual([])
	expect(song.loop.events.map((e) => [e.t, e.d, !!e.sweep])).toEqual([
		[0, 1, true],
		[1, 0.125, false],
		[2, 1, true],
		[3, 0.125, false],
	])
	const x = await render(song, 4, 0)
	for (const t of [0, 2]) {
		const mid = measure(x, (t + 0.4) * 44100, (t + 0.6) * 44100).rms
		expect(mid).toBeGreaterThan(0.005)
		expect(measure(x, (t + 1.4) * 44100, (t + 1.6) * 44100).rms).toBeLessThan(mid * 0.01)
	}
})

test('a brush crosses the bar without a second attack; a snare dash still rests', () => {
	const lane = (name) =>
		compile(`tempo 120
beats 2
voice hand ${name}
pattern A
hand | .... ..X- | ---- .o.. |
loop A`).loop.events.map((e) => [e.t, e.d, e.vel, !!e.sweep])
	expect(lane('brush')).toEqual([
		[0.75, 0.75, 1.05, true],
		[1.625, 0.125, 0.42, false],
	])
	expect(lane('asnare')).toEqual([
		[0.75, 0.125, 1.05, false],
		[1.625, 0.125, 0.42, false],
	])
})

test('gate can shorten a two-step sweep to one step without changing the tap', () => {
	const song = compile(`tempo 120
beats 1
voice hand brush gate=0.5
pattern A
hand | x-x. |
loop A`)
	expect(song.errors).toEqual([])
	expect(song.loop.events.map((e) => [e.t, e.d, !!e.sweep])).toEqual([
		[0, 0.125, true],
		[0.25, 0.125, false],
	])
})

test('successive taps keep the same loudness without replaying one landing', async () => {
	const song = compile(`tempo 120
voice hand brush rev=0
pattern A
hand | x... x... x... x... |
loop A`)
	const [x] = await render(song, 2, 0)
	const windows = [0, 0.5, 1, 1.5].map((t) => x.slice(Math.round(44100 * (t + 0.01)), Math.round(44100 * (t + 0.01)) + 2425))
	const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
	const energy = windows.map((w) => dot(w, w))
	expect(Math.max(...energy) / Math.min(...energy)).toBeLessThan(4)
	for (let i = 1; i < windows.length; i++) {
		expect(Math.abs(dot(windows[i], windows[i - 1])) / Math.sqrt(energy[i] * energy[i - 1])).toBeLessThan(0.9)
	}
})
