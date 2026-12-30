import { expect, test } from 'bun:test'
import { growRepeats } from '../src/bricks.js'
import { compile } from '../src/score.js'
import { hintAt } from '../src/ui/cm/controls.js'
import { setHit } from '../src/ui/draw.js'
import { columnOf } from '../src/ui/link.js'
import { mistakes } from '../src/ui/lint.js'
import { nudge } from '../src/ui/nudge.js'
import { followers } from '../src/ui/pad.js'
import { stepsOf } from '../src/ui/ruler.js'
import { paint } from '../src/ui/paint.js'

const run = (bar, hold = false) => {
	const source = `voice hand guitar part=rootless\nvoice snare asnare\npattern A\nchords | Fm9 | Dbmaj7 |\nhand | ${bar} | % |\nsnare | ${hold ? bar.replaceAll('-', '.') : bar} | % |\nloop A`
	const painted = source
		.split('\n')
		.map((l) =>
			paint(l, ['snare', 'hand'])
				.map(([, s]) => s)
				.join(''),
		)
		.join('\n')
	expect(painted).toBe(source)
	return compile(painted)
}
test('five touches at the same five steps, even after a repeat over a new chord', () => {
	const s = run('x?-.. x!?-.x -..x! .x!!-.', true)
	expect(s.errors).toEqual([])
	const plain = run('x-.. x-.x -..x .x-.', true)
	expect(plain.errors).toEqual([])
	const levels = [0.48, 0.6, 0.8, 1, 1.25]
	for (const v of [0, 1]) {
		const events = s.loop.events.filter((e) => e.v === v)
		const old = plain.loop.events.filter((e) => e.v === v)
		expect(events.slice(0, 5).map((e) => e.st)).toEqual([0, 4, 7, 11, 13])
		expect(events).toEqual(old.map((e, i) => ({ ...e, vel: levels[i % 5] })))
	}
})
test('marks scale the written strength; no extra spaces or changes to unmarked hits', () => {
	const s = run('o!x?X?x!!! .x!?Xo .... ....')
	expect(s.errors).toEqual([])
	for (const v of [0, 1])
		expect(s.loop.events.filter((e) => e.v === v && e.b === 0).map((e) => e.vel)).toEqual([0.525, 0.48, 0.63, 1.35, 0.6, 1.05, 0.42])
})
test('only the hit takes a mark, not a dot, gap or dash', () => {
	for (const bar of ['x ?... .... .... ....', 'x.?. .... .... ....', 'x-!.... .... .... ....']) {
		const s = run(bar)
		expect(s.errors.length).toBeGreaterThan(0)
	}
})

const rhythm = (inst, bar) => `beats 2
voice hand ${inst}
pattern A
chords | Am | F | G |
hand | ${bar} | % |
loop A`

test('the ruler and the roll find the same steps on drums and chord followers', () => {
	for (const drum of [true, false]) {
		const bar = ' x?o??..  x!?--- '
		const line = `hand |${bar}|`
		const spans = stepsOf(bar, drum)
		expect(spans.map(({ start, end }) => bar.slice(start, end))).toEqual(['x?', 'o??', '.', '.', 'x!?', '-', '-', '-'])
		expect(columnOf(line, 0, 4, drum)).toBe(line.indexOf('x!?'))
		const text = growRepeats(rhythm(drum ? 'brush' : 'guitar', bar))
		expect(followers(text).has('hand')).toBe(!drum)
		expect(text).toContain(`${bar} | % | % |`)
		const song = compile(text)
		expect(song.errors).toEqual([])
		expect(song.loop.events.at(-1)).toMatchObject({ b: 2, st: 4, vel: 0.6 })
	}
})

test('drawing into a repeat replaces just one pad, even beside a special stroke', () => {
	const text = rhythm('ride', 'o??x!B.  x?o.X')
	const place = { tl: 'loop', i: 0, b: 1, st: 1 }
	const off = setHit(text, compile(text), place, 'hand', false)
	expect(off.text).toContain('o??x!B.  x?o.X | o??.B.  x?o.X |')
	const on = setHit(off.text, compile(off.text), { ...place, st: 6 }, 'hand', true)
	expect(on.text.split('\n')[on.ln - 1].slice(on.col)).toBe('xX |')
	const song = compile(on.text)
	expect(song.errors).toEqual([])
	expect(song.loop.events.filter((e) => e.ride).map((e) => e.st)).toEqual([2, 2])
})

test('a pad shows the full touch and the strength it plays, even in a run of hits', () => {
	const line = 'hand | x!?o??x!!!. |'
	const hover = (col) => hintAt(line, col, ['hand'], new Set(['hand']))
	expect(hover(line.indexOf('o') + 1)).toEqual({ start: line.indexOf('o'), tip: 'o?? · strength 0.1512' })
	expect(hover(line.lastIndexOf('!')).tip).toBe('x!!! · strength 1.35')
})

test('a nudge anywhere on a hit carries its marks along or removes them with the hit', () => {
	const line = 'hand | x!?o??x. |'
	const move = (at, dir) => {
		const { start, end, to } = nudge(line, at, dir, false, new Set(['hand']))
		return line.slice(0, start) + to + line.slice(end)
	}
	for (const i of [0, 1, 2]) {
		expect(move(line.indexOf('x') + i, 1)).toBe('hand | X!?o??x. |')
		expect(move(line.indexOf('o') + i, -1)).toBe('hand | x!?.x. |')
	}
})

test('cut and fill fixes count the whole hit, including marks on the last step', () => {
	for (const inst of ['conga', 'guitar']) {
		for (const [bar, expected] of [
			['x?... ...o??xx', 'x?... ...o??'],
			['x?... .o??', 'x?... .o??..'],
		]) {
			const text = rhythm(inst, bar)
			const [{ fix }] = mistakes(text, compile(text).errors).get(5)
			expect(fix.to.trim()).toBe(expected)
			expect(compile(text.slice(0, fix.start) + fix.to + text.slice(fix.end)).errors).toEqual([])
		}
	}
})

test('marks belong only to x, X and o, not to special strokes', () => {
	for (const [inst, stroke] of [
		['ride', 'b'],
		['hat', 'O'],
		['ohat', 'p'],
	]) {
		const song = compile(rhythm(inst, `${stroke}!... ....`))
		expect(song.errors).toContainEqual(expect.objectContaining({ kind: 'hit', word: '!' }))
	}
})
