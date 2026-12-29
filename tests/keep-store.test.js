// Kept loops through a reload, silently: exact, forgotten when discarded, and never in the way.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { surfaceDraft } from '../src/ui/surface-draft.js'
import { createTrack, sounds } from '../tools/instrument.js'
import { keep } from '../tools/keep.js'
import { toScore } from '../tools/keep-score.js'
import { readKept, writeKept } from '../tools/keep-store.js'
import { recover, remember } from '../tools/recovery.js'
import { createTake, yours } from '../tools/take.js'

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
	return { track, loop: { id: 3, name: 'konvoi', passage: '', take: keep(yours.take, track, song), crackle: false } }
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
const copy = { name: 'new', from: { name: 'konvoi', passage: '', title: 'Konvoi' }, quiet: true }
const none = { loops: [], copy: null }

test('a kept loop comes back exactly as heard, with the way back from its copy; discarded, it’s gone', () => {
	for (const surface of ['steps', 'drums']) {
		const here = tab()
		const { loop } = played(surface)
		expect(writeKept({ loops: [loop], copy }, here)).toEqual([3])
		expect(readKept(here)).toEqual({ loops: [{ ...loop, score: toScore(loop.take) }], copy })
		expect(readKept(tab())).toEqual(none)
		writeKept({ loops: [], copy: null }, here)
		expect(here.data.size).toBe(0)
	}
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
	writeKept({ loops: [{ id: 1, name: 'Tune', passage: '', take: kept }] }, here)
	const [back] = readKept(here).loops
	expect(strikes(back.take)).toEqual(heard)
	expect(back.score.why).toBeNull()
	// Only the two pedal strokes need rounding, to the nearest o and X.
	expect(back.score.changes.map(({ inst, what }) => [inst, what])).toEqual([
		['akick', 'loudness'],
		['akick', 'loudness'],
	])
	expect(strikes(compile(back.score.text))).toEqual([...heard.slice(0, -2), { ...heard.at(-2), vel: 0.42 }, { ...heard.at(-1), vel: 1.05 }])
})

test('blocked, older or damaged storage keeps nothing rather than something wrong', () => {
	const { loop } = played()
	const blocked = {
		get sessionStorage() {
			throw new Error('denied')
		},
	}
	expect(writeKept({ loops: [loop], copy: null }, blocked)).toEqual([])
	expect(readKept(blocked)).toEqual(none)
	const here = tab()
	for (const raw of ['{', 'null', '[]', '{"v":2,"loops":[]}', '{"v":1}']) {
		here.data.set('jukebox:kept', raw)
		expect(readKept(here)).toEqual(none)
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
	writeKept({ loops: [...bad, good], copy: { name: 'new' } }, other)
	const back = readKept(other)
	expect(back.loops.map((l) => l.take)).toEqual([good.take])
	expect(back.copy).toBeNull()
})

test('a full tab: a loop that doesn’t fit costs no other, is told apart, and never comes back once discarded', () => {
	const { loop } = played()
	const [one, two, three] = [1, 2, 3].map((id) => ({ ...loop, id }))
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
	const ids = () => readKept(here).loops.map((l) => l.id)
	expect(writeKept({ loops: [one, two], copy: null }, here)).toEqual([1, 2])
	// Room for a third, but then not for the drawings' next draft.
	limit = 32768 + 2.5 * size
	expect(writeKept({ loops: [one, two, three], copy: null }, here)).toEqual([1, 2])
	expect(ids()).toEqual([1, 2])
	expect([...here.data.keys()]).toEqual(['jukebox:kept'])
	here.sessionStorage.setItem('jukebox:surface', 'x'.repeat(32768))
	// Discarding one that was saved makes room for the one that wasn't.
	limit = 2 * 32768 + 2.5 * size
	expect(writeKept({ loops: [two, three], copy: null }, here)).toEqual([2, 3])
	expect(ids()).toEqual([2, 3])
	// Not a character to spare: the loops saved stay, and what's discarded still goes.
	limit = 0
	expect(writeKept({ loops: [two, three, one], copy }, here)).toEqual([2, 3])
	expect(ids()).toEqual([2, 3])
	expect(writeKept({ loops: [three], copy: null }, here)).toEqual([])
	expect(ids()).toEqual([])
})

test('the drawings’ draft names a track’s loops, even with its drawing cleared, and never saves a mute that wasn’t yours', () => {
	const here = tab()
	const { track } = played()
	const reload = () => recover(surfaceDraft('konvoi', here), newTrack).mine[0]
	Object.assign(track, { kept: [3], muted: true, resting: true, level: 0.4 })
	remember('konvoi', [track], track, here)
	expect(surfaceDraft('konvoi', here).tracks[0]).toMatchObject({ muted: false, resting: true, kept: [3] })
	expect(reload()).toMatchObject({ muted: true, resting: true, kept: [3], level: 0.4 })
	Object.assign(track, { muted: true, resting: false })
	track.active.surface.clear()
	remember('konvoi', [track], track, here)
	expect(reload()).toMatchObject({ muted: true, resting: false, kept: [3] })
	// Discarded too, there's nothing left to come back.
	track.kept = []
	remember('konvoi', [track], track, here)
	expect(surfaceDraft('konvoi', here)).toBeNull()
})
