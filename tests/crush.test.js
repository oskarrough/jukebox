import { expect, test } from 'bun:test'
import { compile, parse } from '../src/score.js'
import { render } from '../scripts/render.js'

const song = (kick = '', hat = '') =>
	`tempo 120\nreverb 0\nvoice kick kick vol=1 rev=0 ${kick}\nvoice tone sine vol=0.1 rev=0 ${hat}\npattern A\nkick | .... x... .... .... |\ntone | A5--------------- |\nloop A`

test('crush parses as an option, off by default, and says what it takes', () => {
	expect(parse(song()).song.voiceMap.kick.crush).toBe(0)
	const { song: s, errors } = parse(song('crush=0.6'))
	expect(errors).toEqual([])
	expect(s.voiceMap.kick.crush).toBe(0.6)
	expect(parse(song('crush=2')).errors[0].msg).toBe('crush takes 0 to 1, how hard it’s driven into the channel all crushed voices share')
})

// How strong 880 Hz is from a to b seconds.
function tone([x], a, b) {
	let re = 0,
		im = 0
	for (let i = Math.floor(a * 44100); i < b * 44100; i++) {
		re += x[i] * Math.cos((2 * Math.PI * 880 * i) / 44100)
		im += x[i] * Math.sin((2 * Math.PI * 880 * i) / 44100)
	}
	return Math.hypot(re, im)
}
const dip = (audio) => tone(audio, 0.51, 0.56) / tone(audio, 0.4, 0.45)

test('crushed voices share one channel: a kick squashes a note only when both are in it', async () => {
	const together = await render(compile(song('crush=0.6', 'crush=0.3')), 0.8)
	const apart = await render(compile(song('crush=0.6')), 0.8)
	expect(dip(together)).toBeLessThan(0.6 * dip(apart))
})

test('a crushed drum is not late', async () => {
	const start = ([x]) => x.findIndex((v) => Math.abs(v) > 0.01) / 44100
	const quiet = (kick) => song(kick).replace('vol=0.1', 'vol=0')
	const late = start(await render(compile(quiet('crush=0.3')), 0.8)) - start(await render(compile(quiet('')), 0.8))
	expect(Math.abs(late)).toBeLessThan(0.004)
})
