// A flamenco hand on the guitar: which strings, which finger when, and what it sounds like. Offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { paint } from '../src/ui/paint.js'
import { render } from '../scripts/render.js'

const RATE = 44100
const song = (line, sound = 'guitar', opts = '') =>
	compile(`tempo 120\nreverb 0\nvoice g ${sound} rev=0 vol=0.1 ${opts}\npattern A\ng | ${line} |\nloop A`)
const hands = (line, opts) => song(line, 'guitar', opts).loop.events.map((e) => e.hand)
const rms = (x, from, to) => {
	const part = x.subarray(from * RATE, to * RATE)
	return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}
const db = (ratio) => 20 * Math.log10(ratio)

test('a stroke sits on the note you strike, one each, and only on guitar', () => {
	expect(song('[A]!:down--- [A]?:up:mute--- A4:picado--- A2:thumb---').errors).toEqual([])
	expect(song('C4:down--- .... .... ....', 'harp').errors[0].msg).toContain('Only guitar plays')
	expect(song('C4--- ----:down .... ....').errors[0].msg).toContain('on the note you strike')
	expect(song('C4:down:up--- .... .... ....').errors[0].msg).toContain('One stroke')
	expect(song('C4:mute--- .... .... ....').errors[0].msg).toContain('goes with a stroke')
	expect(song('[A]:picado--- .... .... ....').errors[0].msg).toContain('one note at a time')
	expect(song('C2:thumb--- .... .... ....').errors[0].msg).toContain('six strings')
	expect(paint('g | [A]!:down:mute- |', ['g']).filter(([kind]) => kind === 'opt')).toEqual([
		['opt', ':down'],
		['opt', ':mute'],
	])
})

test('named chords become guitar shapes, but only under a stroke', () => {
	const notes = (line) => song(`${line}--- .... .... ....`).loop.events[0].m
	expect(notes('[A]:down')).toEqual([45, 52, 57, 61, 64]) // x02220
	expect(notes('[E]:down')).toEqual([40, 47, 52, 56, 59, 64]) // 022100
	expect(notes('[Dm]:down')).toEqual([50, 57, 62, 65]) // xx0231
	expect(notes('[A]')).toEqual(compile('voice g harp\npattern A\ng | [A]--------------- |').loop.events[0].m)
})

test('a finger crosses the strings one by one, low to high going down and back again going up', () => {
	const [down, up] = hands('[A]:down--- [A]:up--- .... ....')
	expect(down.map((n) => n.m)).toEqual([45, 52, 57, 61, 64])
	expect(up.map((n) => n.m)).toEqual([64, 61, 57, 52, 45])
	for (const stroke of [down, up]) {
		const gaps = stroke.slice(1).map((n, i) => n.at - stroke[i].at)
		expect(Math.min(...gaps)).toBeGreaterThan(0.003)
		expect(Math.max(...gaps)).toBeLessThan(0.0125)
	}
})

test('a string rings until the next finger reaches it', () => {
	const [first, second] = hands('A2:thumb--- [A]:down--- .... ....')
	const again = 0.5 + second.find((n) => n.m === 45).at
	expect(Math.abs(first[0].at + first[0].d - again)).toBeLessThan(0.025)
	// A thumb comes to rest on the next string up, here the open D.
	const [chord] = hands('[A]:down-- A2:thumb---- .... .... .')
	expect(chord.find((n) => n.m === 52).d).toBeLessThan(0.4)
	// A capo moves the whole hand: the same strings, higher.
	expect(hands('[A]:down--- .... .... ....', 'trans=2')[0].map((n) => n.hand.open)).toEqual([45, 50, 55, 59, 64])
})

test('a stopped string goes quiet at once, where a plain note rings on', async () => {
	const [plain, picado, muted] = await Promise.all(
		['A3-', 'A3:picado-', 'A3:down:mute-'].map(async (n) => (await render(song(`${n} .. .... .... ....`), 1))[0]),
	)
	const fall = (x) => db(rms(x, 0.02, 0.1) / rms(x, 0.36, 0.42))
	expect(fall(plain)).toBeLessThan(15)
	expect(fall(picado)).toBeGreaterThan(25)
	expect(db(rms(muted, 0, 0.03) / rms(muted, 0.1, 0.15))).toBeGreaterThan(12)
})

test('golpe is wood, not a note: short, and duller with the fingertip than with the nail', async () => {
	const [nail, tip] = await Promise.all(['x', 'o'].map(async (hit) => (await render(song(`${hit}...............`, 'golpe'), 1))[0]))
	expect(rms(nail, 0, 0.02)).toBeGreaterThan(rms(tip, 0, 0.02) * 2)
	expect(db(rms(nail, 0, 0.03) / rms(nail, 0.15, 0.2))).toBeGreaterThan(30)
	const edge = (x) => x.slice(1, 2000).reduce((sum, v, i) => sum + (v - x[i]) ** 2, 0) / x.slice(0, 2000).reduce((sum, v) => sum + v * v, 0)
	expect(edge(nail)).toBeGreaterThan(3 * edge(tip))
})
