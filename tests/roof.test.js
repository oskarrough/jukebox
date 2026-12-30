import { expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { HANDS } from '../src/roof.js'
import { measure, render } from '../scripts/render.js'

const song = (loose, lines) =>
	compile(`tempo 120\nreverb 0\nvoice drops roof\nvoice can drip\nvoice kick kick\npattern A ${loose}\n${lines}\nloop A`)
const drops = 'drops | x.x. x.x. x.x. x.x. | x.x. x.x. x.x. x.x. |'
const off = (events) => events.map((e) => Math.abs(e.t - (e.b * 16 + e.st) * 0.125))

test('loose=1>0 starts anywhere near the beat and ends on it, the same way every time', () => {
	const { loop, errors } = song('loose=1>0', drops)
	expect(errors).toEqual([])
	const late = off(loop.events.toSorted((a, b) => a.b * 16 + a.st - (b.b * 16 + b.st)))
	expect(Math.max(...late.slice(0, 5))).toBeGreaterThan(0.1)
	expect(Math.max(...late.slice(-2))).toBeLessThan(0.02)
	expect(loop.events.every((e, i) => e.t >= (loop.events[i - 1]?.t ?? 0) && e.t < loop.dur)).toBe(true)
	expect(song('loose=1>0', drops).loop.events).toEqual(loop.events)
	expect(Math.max(...off(song('', drops).loop.events))).toBe(0)
})

test('only what falls comes loose, and a loose bough falls in pieces', () => {
	const { voices, loop } = song('loose=1', 'drops | X... .... .... .... |\ncan | A5--- .... .... .... |\nkick | x... x... x... x... |')
	const of = (name) => loop.events.filter((e) => voices[e.v].name === name)
	expect(of('drops')).toHaveLength(HANDS)
	expect(of('kick').map((e) => e.t)).toEqual([0, 0.5, 1, 1.5])
	expect(of('can')[0].t).toBeGreaterThan(0)
})

test('a loose value it can\u2019t read is an error', () => {
	for (const bad of ['2', '1>', 'lots', '1>0>1'])
		expect(song(`loose=${bad}`, drops).errors[0].msg).toBe('loose takes 0 to 1, or a change like 1>0')
})

test('a held hit rains until it ends, in both ears, and softer is thinner', async () => {
	const rms = async (hit, from, to) => measure(await render(song('', `drops | ${hit}------- .... .... |`), 2), from * 44100, to * 44100).rms
	const rain = await rms('x', 0.2, 0.9)
	expect(rain).toBeGreaterThan(0.01)
	expect(await rms('o', 0.2, 0.9)).toBeLessThan(rain / 1.5)
	expect(await rms('x', 1.8, 2)).toBeLessThan(rain / 100)
})
