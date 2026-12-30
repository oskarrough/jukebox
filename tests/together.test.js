import { expect, test } from 'bun:test'
import { createRoom, PROTOCOL, trackData } from '../src/room-protocol.js'
import { compile } from '../src/score.js'
import { createUndo } from '../src/undo.js'
import { read, write } from '../src/ui/address.js'
import { LOOPJAM_NAME, loopScore, newLoopjamId, shareablePart } from '../src/ui/together.js'
import { loadBacking, whyNotLoaded, WHOLE } from '../tools/backings.js'

test('loopScore compiles to a valid silent 4-bar chord loop', () => {
	const text = loopScore()
	const song = compile(text)
	expect(song.errors).toEqual([])
	expect(song.voices).toEqual([])
	expect(song.loop.dur).toBeCloseTo((4 * 4 * 60) / 96, 6)
	expect(whyNotLoaded(loadBacking(text, WHOLE), WHOLE)).toBe(null)
})

test('loopScore follows room tempo, meter, bar count and harmony', () => {
	const text = loopScore({ bpm: 120, beatsPerBar: 3, bars: 4, root: 'A', scale: 'minor pent', chords: [0, 2, 3, 4] })
	const song = compile(text)
	expect(song.errors).toEqual([])
	expect(song.key.name).toBe('Am')
	expect(song.loop.sections[0].tempo).toBe(120)
	expect(song.loop.sections[0].beats).toBe(3)
	expect(whyNotLoaded(loadBacking(text, WHOLE), WHOLE)).toBe(null)

	const eight = compile(loopScore({ bpm: 100, beatsPerBar: 4, bars: 8, root: 'C', scale: 'major pent', chords: [0, 4, 5, 3, 0, 4, 3, 4] }))
	expect(eight.errors).toEqual([])
	expect(eight.loop.sections[0].bars).toBe(8)
})

test('address reads and writes /room/<id> without disturbing song links', () => {
	const id = newLoopjamId()
	expect(LOOPJAM_NAME.test(id)).toBe(true)
	const parsed = read(`/room/${id}`, '')
	expect(parsed.loopjam).toBe(id)
	expect(parsed.view).toBe('surface')
	expect(parsed.resume).toBe(false)
	expect(write({ loopjam: id, song: 'midnight-octet', view: 'surface' })).toBe(`/room/${id}`)
	expect(write({ loopjam: null, song: 'midnight-octet', view: 'surface' })).toBe('/song/midnight-octet?view=surface')
})

test('Jam room.js trackData accepts Jukebox seat snapshots untouched', () => {
	const seat = {
		surface: 'steps',
		sound: 'rhodes',
		row: 0,
		rows: ['akick', 'asnare', 'hat'],
		level: 0.8,
		muted: false,
		tones: {},
		state: { v: 2, len: 16, s: Array(16).fill(0) },
		params: { swing: 0, octave: 0 },
	}
	expect(trackData(undefined, seat)).toEqual(seat)
})

test('shareablePart accepts a steady song pattern and explains why an unshareable one cannot be shared', () => {
	const good = `title Demo
key Dm
tempo 104
voice bass upright

pattern A
chords | Dm | Gm | C | F |
bass | D2--- .... .... .... | G2--- .... .... .... | C2--- .... .... .... | F2--- .... .... .... |

loop A
`
	const ok = shareablePart(good, 'A')
	expect(ok.ok).toBe(true)
	expect(ok.loop).toEqual({ bpm: 104, beatsPerBar: 4, bars: 4 })
	expect(ok.backing.pattern).toBe('A')
	expect(ok.backing.title).toBe('Demo')

	const bend = shareablePart(good.replace('pattern A', 'pattern A tempo=96>112>84'), 'A')
	expect(bend.ok).toBe(false)
	expect(bend.why).toContain('steady tempo')

	const oddMeter = `title Odd
key Dm
tempo 104
beats 5
voice bass upright

pattern A
chords | Dm | Gm | C | F |
bass | D2--- .... .... .... .... | G2--- .... .... .... .... | C2--- .... .... .... .... | F2--- .... .... .... .... |

loop A
`
	const badMeter = shareablePart(oddMeter, 'A')
	expect(badMeter.ok).toBe(false)
	expect(badMeter.why).toContain('3 or 4 beats a bar')

	const twoBars = `title Short
key Am
tempo 96
voice pad pad

pattern A
chords | Am | G |
pad | x... .... .... .... | x... .... .... .... |

loop A
`
	const badBars = shareablePart(twoBars, 'A')
	expect(badBars.ok).toBe(false)
	expect(badBars.why).toContain('multiple of 4 bars')

	const noKey = good.replace('key Dm\n', '')
	expect(shareablePart(noKey, 'A')).toEqual({ ok: false, why: 'Add a key to the song before sharing this part.' })
})

test('createUndo steps back and forward per track and clears on remote apply', () => {
	const state = { a: { n: 0 }, b: { n: 10 } }
	const u = createUndo({
		snapshot: (k) => ({ ...state[k] }),
		restore: (k, v) => Object.assign(state[k], v),
	})
	u.remember('a')
	state.a.n = 1
	u.remember('a')
	state.a.n = 2
	expect(u.undo('a')).toBe(true)
	expect(state.a.n).toBe(1)
	expect(u.undo('a')).toBe(true)
	expect(state.a.n).toBe(0)
	expect(u.undo('a')).toBe(false)
	expect(u.redo('a')).toBe(true)
	expect(state.a.n).toBe(1)
	u.clear('a')
	expect(u.undo('a')).toBe(false)
})

test('occupied seats cannot be edited or cleared by another peer, while free seats can', () => {
	const peers = new Map()
	const sent = []
	const room = createRoom({
		now: () => 1000,
		send: (id, msg) => sent.push([id, msg]),
		peers: () => peers.entries(),
		setPeer: (id, info) => peers.set(id, info),
	})
	room.message('a', { t: 'hello', protocol: PROTOCOL, name: 'Alice', seat: 'seat1' }, {})
	room.message('b', { t: 'hello', protocol: PROTOCOL, name: 'Bob', seat: 'seat2' }, {})

	// Alice edits seat1 -> accepted.
	room.message('a', { t: 'edit', seat: 'seat1', data: { surface: 'steps', n: 1 }, at: 1000 }, peers.get('a'))
	expect(room.state.seats.seat1.data).toEqual({ surface: 'steps', n: 1 })

	// Bob tries to overwrite/clear Alice's occupied seat1 -> rejected.
	room.message('b', { t: 'edit', seat: 'seat1', data: { surface: 'steps', n: 0 }, at: 1000 }, peers.get('b'))
	expect(room.state.seats.seat1.data).toEqual({ surface: 'steps', n: 1 })

	// Alice leaves seat1 (moves to seat3) -> her drawing stays on seat1, and now Bob can take over or clear it.
	room.message('a', { t: 'presence', seat: 'seat3' }, peers.get('a'))
	expect(room.state.seats.seat1.data).toEqual({ surface: 'steps', n: 1 })
	room.message('b', { t: 'edit', seat: 'seat1', data: { surface: 'steps', n: 2 }, at: 1000 }, peers.get('b'))
	expect(room.state.seats.seat1.data).toEqual({ surface: 'steps', n: 2 })
})
