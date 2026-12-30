// The room experiment (src/ui/room.js): what of a looped pattern Jam's loop can hold exactly, and when the
// score speaks to the room.
import { expect, test } from 'bun:test'
import { triadOf } from '../jam/src/instruments/lib/kit.js'
import { compile } from '../src/score.js'
import { ROOM_NAME, fits, harmonyOf, patchFor, relayOf } from '../src/ui/room.js'

const score = (chords, { key = 'Am', head = '', bars = 4, bar = 'x... .... .... ....' } = {}) =>
	compile(
		`title Room\nkey ${key}\ntempo 96\n${head}\nvoice pad pad\n\npattern A\nchords ${chords}\npad | ${Array(bars).fill(bar).join(' | ')} |\n`,
		'A',
	)
const ROOM = { bpm: 96, beatsPerBar: 4, bars: 4, origin: 0 }

test('a pattern Jam can hold is its key and one degree per bar', () => {
	expect(harmonyOf(score('| Am | C | Dm | Em |'))).toEqual({ ok: true, tempo: 96, root: 'A', scale: 'minor pent', chords: [0, 2, 3, 4] })
	expect(harmonyOf(score('| Am | C | F | Em |')).chords).toEqual([0, 2, 5, 4])
	expect(harmonyOf(score('| Am | % | Bdim | G |')).chords).toEqual([0, 0, 1, 6])
	expect(harmonyOf(score('| Eb | Cm | Ab | Bb |', { key: 'Eb' }))).toMatchObject({ root: 'Eb', scale: 'major pent', chords: [0, 5, 3, 4] })
})

test('every degree it names is the same three notes in Jam', () => {
	const pcs = (ms) => ms.map((m) => m % 12)
	const h = harmonyOf(score('| Am | C | F | G |'))
	expect(h.chords.map((d) => pcs(triadOf(h, d)))).toEqual([
		[9, 0, 4],
		[0, 4, 7],
		[5, 9, 0],
		[7, 11, 2],
	])
})

test('anything Jam would have to round is held, with the reason', () => {
	const why = (s) => harmonyOf(s).why
	expect(why(score('| Am | C | Dm | Em |', { head: 'tempo 96>120' }))).toBe('the tempo changes')
	expect(why(score('| Am | C | Dm7 | Em |'))).toBe('Dm7 is more than a triad')
	expect(why(score('| Am | C | D | Em |'))).toBe('D is not a triad of Am')
	expect(why(score('| Am | C | Dm/F | Em |'))).toBe('Dm/F is more than a triad')
	expect(why(score('| Am C | C | Dm | Em |'))).toBe('two chords in bar 1')
	expect(why(score('| Am | C |', { bars: 2 }))).toBe('four bars of four beats')
	expect(why(score('| Am | C | Dm | Em |', { head: 'beats 3', bar: 'x... .... ....' }))).toBe('four bars of four beats')
	expect(why(score('| Am | C | Dm | Xx |'))).toBe('the score has a mistake')
	// The whole song, not one pattern looped.
	expect(
		why(
			compile(
				'title Room\nkey Am\nvoice pad pad\n\npattern A\nchords | Am | C | Dm | Em |\npad | x... .... .... .... | % | % | % |\n\npattern B from A\npad | x... .... .... .... | % | % | % |\n',
			),
		),
	).toBe('one looped pattern, played once')
})

test('the score speaks only when its own harmony changed, and never sets the tempo', () => {
	const am = harmonyOf(score('| Am | C | Dm | Em |'))
	const f = harmonyOf(score('| Am | C | F | Em |'))
	// A note typed, the chords as they were: nothing, even if the eye has rolled a chord since.
	expect(patchFor(am, am, { ...ROOM, chords: [0, 2, 5, 4] })).toBe(null)
	expect(patchFor(f, am, ROOM)).toEqual({ root: 'A', scale: 'minor pent', chords: [0, 2, 5, 4] })
	// A chord Jam can't hold, or a room at another tempo or length: nothing.
	expect(patchFor(harmonyOf(score('| Am | C | Dm7 | Em |')), am, ROOM)).toBe(null)
	expect(patchFor(f, am, { ...ROOM, bpm: 120 })).toBe(null)
	expect(patchFor(f, am, { ...ROOM, bars: 8 })).toBe(null)
	expect(fits(ROOM, am)).toBe(true)
})

test('only a test room can be joined', () => {
	expect(ROOM_NAME.test('test-dm-f')).toBe(true)
	for (const name of ['open', 'oskar', 'test-', 'Test-A', 'test-a/b', '']) expect(ROOM_NAME.test(name)).toBe(false)
})

test('only a relay on this machine can stand in for the tabs', () => {
	expect(relayOf(undefined)).toEqual({ tabs: true })
	expect(relayOf('')).toEqual({ tabs: true })
	expect(relayOf('ws://localhost:8787')).toEqual({ url: 'ws://localhost:8787' })
	expect(relayOf('ws://127.0.0.1:8787/')).toEqual({ url: 'ws://127.0.0.1:8787/' })
	for (const far of [
		'wss://jam.0sk.ar',
		'ws://jam.0sk.ar:8787',
		'ws://localhost.evil.example:8787',
		'ws://localhost:8787/?room=open',
		'ws://192.168.1.5:8787',
		'http://localhost:8787',
		'ws://localhost',
		'off',
	])
		expect(relayOf(far)).toEqual({ refused: far })
})
