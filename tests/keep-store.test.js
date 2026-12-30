// Kept loops through a reload, silently: exact, forgotten when discarded, and never in the way.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { toScore } from '../src/keep/keep-score.js'
import { checkLoop } from '../src/keep/keep-check.js'
import { createKept } from '../src/keep/keep-store.js'
import { createTake, yours } from '../src/track/take.js'

const song = compile('key Am\ntempo 97\nvoice kick kick\npattern a\nkick | x... .... .... .... | % | % | % |\nplay a\nloop a')
const stepDur = song.loop.dur / 64
const newTrack = (name, surface, playNote) => {
	const clock = { steps: 64, beats: 4, stepDur, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	return createTrack(name, surface, { audio: new OfflineAudioContext(1, 1, 44100), clock, playNote })
}
function played(surface = 'steps') {
	const take = createTake()
	const track = newTrack('Your track', surface, (n) => take.add(Object.assign(n, track.note(n, song.key, 0)), n.voice))
	track.active.example()
	for (let i = 64; i < 128; i++) track.active.surface.step(i % 64, i * stepDur, stepDur)
	take.show(1, true)
	return { track, loop: { place: 0, passage: '', take: keep(yours.take, track, song), crackle: false } }
}
function tab() {
	const data = new Map()
	return {
		data,
		sessionStorage: {
			getItem: (key) => data.get(key) ?? null,
			setItem: (key, value) => data.set(key, value),
			removeItem: (key) => data.delete(key),
		},
	}
}
const from = { name: 'konvoi', passage: '', title: 'Konvoi' }
const KEY = 'jukebox:kept'
const written = (here) => JSON.parse(here.data.get(KEY)).songs

test('a kept loop comes back exactly as heard, in this tab only; discarded, it’s gone', () => {
	for (const surface of ['steps', 'drums']) {
		const here = tab()
		const { loop } = played(surface)
		createKept(here).set('konvoi', [loop])
		const [back] = createKept(here).loops('konvoi')
		expect(checkLoop(back)).toBe(true)
		expect(back).toEqual({ ...loop, score: toScore(loop.take) })
		expect(createKept(tab()).loops('konvoi')).toEqual([])
		createKept(here).set('konvoi', [])
		expect(here.data.size).toBe(0)
	}
})

test('keeping and discarding over one song never touches another’s loops', () => {
	const here = tab()
	const { loop } = played()
	const second = { ...loop, place: 3 }
	const kept = createKept(here)
	kept.set('konvoi', [loop])
	kept.set('dorian', [second])
	kept.set('konvoi', [])
	for (const now of [kept, createKept(here)]) expect([now.loops('konvoi'), now.loops('dorian')]).toEqual([[], [second]])
})

test('loops and the way back follow a song through Save, and through deleting it and Undo', () => {
	const here = tab()
	const { loop } = played()
	const kept = createKept(here)
	const state = (k) => [
		k.loops('konvoi').length,
		k.loops('new').length,
		k.origin('new')?.name,
		k.loops('saved').length,
		k.origin('saved')?.name,
	]
	const both = () => [state(kept), state(createKept(here))]
	const twice = (x) => [x, x]
	kept.set('konvoi', [loop])
	kept.copied('new', from)
	kept.set('new', [loop, loop])
	expect(both()).toEqual(twice([1, 2, 'konvoi', 0, undefined]))
	kept.move('new', 'saved')
	expect(both()).toEqual(twice([1, 0, undefined, 2, 'konvoi']))
	// Without the original there's no way back, even if another song takes its name.
	const original = kept.remove('konvoi')
	expect(both()).toEqual(twice([0, 0, undefined, 2, undefined]))
	kept.restore(original)
	expect(both()).toEqual(twice([1, 0, undefined, 2, 'konvoi']))
	const copy = kept.remove('saved')
	expect(both()).toEqual(twice([1, 0, undefined, 0, undefined]))
	kept.restore(copy)
	expect(both()).toEqual(twice([1, 0, undefined, 2, 'konvoi']))
	kept.move('konvoi', 'convoy')
	expect(kept.origin('saved')).toEqual({ ...from, name: 'convoy' })
})

test('loops kept before each song had its own drawings come back over the right song and track', () => {
	const here = tab()
	const { loop } = played()
	const { passage, take, crackle } = loop
	const loops = [
		{ id: 3, passage, take, crackle, name: 'konvoi' },
		{ id: 4, passage, take, crackle, name: 'dorian' },
	]
	here.data.set(KEY, JSON.stringify({ v: 1, loops, copy: { name: 'new', from, quiet: true } }))
	here.data.set('jukebox:surface', JSON.stringify({ v: 1, song: 'new', parts: [{ kept: [3] }, { kept: [4] }] }))
	const kept = createKept(here)
	expect([kept.loops('konvoi'), kept.loops('dorian'), kept.origin('new')]).toEqual([[loop], [{ ...loop, place: 1 }], from])
	kept.set('new', [loop])
	expect(written(here).map(([name, { loops }]) => [name, loops.length])).toEqual([
		['konvoi', 1],
		['dorian', 1],
		['new', 1],
	])
})

test('changing a sound mid-loop survives replay, reload and Edit as new song', () => {
	const bed = compile('tempo 120\nvoice kick kick\npattern a\nkick | x... .... .... .... | % |\nloop a')
	const track = newTrack('Tune', 'steps')
	const take = createTake()
	const heard = []
	const strike = ({ inst, spot, motor, bright }, { t, vel, breath }) => ({ inst, spot, motor, bright, t, vel, breath })
	function play(id, ...values) {
		const sound = sounds.find((v) => v.inst === id.split('.')[0])
		track.instrument = track.instrument.change({ sound })
		for (const value of values) {
			track.setControl(id, value)
			const note = track.note({ track, surface: 'steps', time: heard.length / 8, midi: 60, velocity: 0.8, duration: 0.125 })
			heard.push(strike(track.voices[note.event.v], note.event))
			take.add(note, sound)
		}
	}
	// Plain, zero, a new value and back again: the last two centre hits share a voice, but not with the plain hit.
	play('asnare.strike', 'normal', 'centre', 'rim', 'centre')
	play('atom.strike', 'rim', 'centre')
	play('upright.pluck', 'bridge', 'neck')
	play('vibes.motor', 'normal', 'off', 'fast', 'off')
	play('rhodes.pickup', 'warm', 'bark')
	play('piano.tone', 'bright', 'mellow')
	play('guitar.pick', 'nylon', 'steel')
	play('cello.bow', 'rise', 'swell')
	play('sax.breath', 'fall', 'normal')
	play('bassclarinet.breath', 'rise', 'fall', 'swell', 'normal')
	expect(heard.slice(-4).map((e) => e.breath?.[0].shape)).toEqual(['<', '>', '<>', undefined])
	play('trumpet.breath', 'rise', 'fall')
	play('akick.pedal', 'light', 'hard')
	take.show(1, true)
	const kept = keep(yours.take, track, bed)
	const strikes = ({ voices, loop }) => loop.events.map((e) => strike(voices[e.v], e))
	expect(strikes(kept)).toEqual(heard)
	expect(kept.voices.filter((v) => v.inst === 'asnare').map((v) => v.spot)).toEqual([null, 0, 1])
	const here = tab()
	createKept(here).set('tune', [{ place: 0, passage: '', take: kept, crackle: false }])
	const [back] = createKept(here).loops('tune')
	expect(checkLoop(back)).toBe(true)
	expect(strikes(back.take)).toEqual(heard)
	expect(back.score.why).toBeNull()
	// Only the two pedal strokes need rounding, to the nearest o and x!!.
	expect(back.score.changes.map(({ inst, what }) => [inst, what])).toEqual([
		['akick', 'loudness'],
		['akick', 'loudness'],
	])
	expect(strikes(compile(back.score.text))).toEqual([...heard.slice(0, -2), { ...heard.at(-2), vel: 0.42 }, { ...heard.at(-1), vel: 1.25 }])
})

test('blocked, older or damaged storage keeps nothing rather than something wrong', () => {
	const { loop } = played()
	const blocked = {
		get sessionStorage() {
			throw new Error('denied')
		},
	}
	const only = createKept(blocked)
	only.set('konvoi', [loop])
	// Still there until you reload.
	expect([only.loops('konvoi'), only.safe(loop), createKept(blocked).loops('konvoi')]).toEqual([[loop], false, []])
	const here = tab()
	for (const raw of ['{', 'null', '[]', '{"v":3,"songs":[]}', '{"v":1}', '{"v":2}']) {
		here.data.set(KEY, raw)
		expect(createKept(here).loops('konvoi')).toEqual([])
	}
	const good = played().loop
	const bad = [
		(l) => (l.take.voices[0].inst = 'theremin'),
		(l) => (l.take.loop.events[0].t = null),
		(l) => (l.take.loop.events[0].m = []),
		(l) => (l.take.loop.events[0].v = 9),
		(l) => delete l.take.loop.sections,
		(l) => delete l.take,
	].map((spoil) => {
		const l = structuredClone(good)
		spoil(l)
		return l
	})
	const other = tab()
	createKept(other).set('konvoi', [...bad, good])
	const back = createKept(other).loops('konvoi').filter(checkLoop)
	expect(back.map((l) => l.take)).toEqual([good.take])
})

test('a full tab: a loop that doesn’t fit costs no other, is told apart, and never comes back once discarded', () => {
	const { loop } = played()
	const [one, two, three] = [0, 1, 2].map((place) => ({ ...loop, place }))
	const size = JSON.stringify(loop).length
	const here = tab()
	let limit = Infinity
	const { setItem } = here.sessionStorage
	here.sessionStorage.setItem = (key, value) => {
		let used = value.length
		for (const [k, v] of here.data) if (k !== key) used += v.length
		if (used > limit) throw new Error('quota')
		setItem(key, value)
	}
	const kept = createKept(here)
	const places = () => [createKept(here).loops('a'), createKept(here).loops('b')].map((loops) => loops.map((k) => k.place))
	const safe = () => [one, two, three].map(kept.safe)
	kept.set('a', [one])
	kept.set('b', [two])
	limit = 2.5 * size
	kept.set('a', [one, three])
	expect([safe(), places()]).toEqual([
		[true, true, false],
		[[0], [1]],
	])
	// Discarding one that was saved, over another song, makes room for the one that wasn't.
	kept.set('b', [])
	expect([safe(), places()]).toEqual([
		[true, false, true],
		[[0, 2], []],
	])
	// Not a character to spare: the loops saved stay, and what's discarded still goes.
	limit = 0
	kept.set('b', [two])
	expect([safe(), places()]).toEqual([
		[true, false, true],
		[[0, 2], []],
	])
	kept.set('a', [three])
	expect([safe(), places()]).toEqual([
		[false, false, false],
		[[], []],
	])
	expect(kept.loops('a')).toEqual([three])
})
