// A guitar set up low (`action=low`): the strings hit the frets when struck hard. Offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { renderPhysical } from '../src/dsp.js'
import { render } from '../scripts/render.js'

const RATE = 44100
const song = (line, opts = '', golpe = '') =>
	compile(
		`tempo 120\nreverb 0\nvoice g guitar rev=0 vol=0.1 ${opts}\nvoice k golpe rev=0 vol=0.1\npattern A\ng | ${line} |\n${golpe && `k | ${golpe} |`}\nloop A`,
	)
const rms = (x, from = 0, to = x.length / RATE) =>
	Math.sqrt(x.subarray(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE))
// How fast the sound moves for its loudness: higher is brighter.
const edge = (x) => rms(x.slice(1).map((v, i) => v - x[i])) / rms(x)

test('action is for guitar and normal is the same as leaving it out', () => {
	expect(song('A2--- .... .... ....', 'action=normal').voices).toEqual(song('A2--- .... .... ....').voices)
	expect(song('A2:thumb--- .... .... ....', 'action=low').errors).toEqual([])
	expect(song('A2--- .... .... ....', 'action=high').errors[0].msg).toContain('takes low')
	expect(compile('voice g harp action=low\npattern A\ng | C4--- _ |').errors[0].msg).toContain('only guitar takes it')
	const plain = song('[A]:down--- A4:picado- ~B4- .... ....', '', '.... x... .... ....').loop.events
	expect(plain.some((e) => e.shakes || e.hand?.some((n) => 'low' in n.hand))).toBe(false)
})

test('from soft to hard it goes from drier than the other guitar to a rattle, and unmarked notes do too', async () => {
	const edges = (opts) =>
		Promise.all(
			['??', '', '!!'].map(async (mark) =>
				edge((await render(song(`E3${mark}:picado--- .... .... ....`, opts), 0.5))[0].subarray(0, 0.05 * RATE)),
			),
		)
	const [was, low] = [await edges(''), await edges('action=low')]
	expect(low[0]).toBeLessThan(was[0])
	expect(low[2] / low[0]).toBeGreaterThan(1.3 * (was[2] / was[0]))
	expect(low[1]).toBeGreaterThan(1.2 * low[0])
	expect(low[2]).toBeGreaterThan(1.2 * low[1])
	// Without a stroke mark.
	const plain = (low, vel) => edge(renderPhysical('guitar', RATE, 110, 0.5, vel, { low }, 7).subarray(0, 0.05 * RATE))
	expect(plain(true, 1.1) / plain(true, 0.3)).toBeGreaterThan(1.2 * (plain(false, 1.1) / plain(false, 0.3)))
})

test('a golpe shakes only the strings still ringing, at the length the left hand has them', () => {
	const shakes = (line, golpe) => song(line, 'action=low', golpe).loop.events.find((e) => e.m == null).shakes
	expect(shakes('[A]:down------- .... ....', '.... x... .... ....').map(([m]) => m)).toEqual([45, 52, 57, 61, 64])
	expect(shakes('A4:picado- ~B4----- .... ....', '.... x... .... ....')[0][0]).toBe(71)
	expect(shakes('[A]:down--- .... .... ....', '.... .... x... ....')).toBeUndefined()
	expect(shakes('[A]:down:mute------- .... ....', '.... x... .... ....')).toBeUndefined()
	const answer = renderPhysical('golpe', RATE, 0, 0, 0.8, { strings: [[110, 0.5]] })
	const wood = renderPhysical('golpe', RATE, 0, 0, 0.8, {}, 7)
	const db = 20 * Math.log10(rms(answer, 0, 0.1) / rms(wood, 0, 0.1))
	if (process.env.SHOW) console.log('strings under the wood, dB', db)
	expect(db).toBeLessThan(-15)
	expect(db).toBeGreaterThan(-50)
	// It outlasts the wood, until the hand stops it.
	expect(rms(answer, 0.35, 0.45)).toBeGreaterThan(5 * rms(answer, 0.6, 0.64))
})
