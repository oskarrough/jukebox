// A kept loop written as a score, silently: what the score plays back against what was really heard.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../src/play/backings.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { differences, toScore } from '../src/keep/keep-score.js'
import { createTake, yours } from '../src/track/take.js'

const song = compile(`key Am
tempo 97
reverb 0.45
voice kick kick
pattern bed
kick | x... .... .... .... | % | % | % |
loop bed`)
const { loop } = song
const stepDur = loop.dur / 64
const sound = (inst) => sounds.find((v) => v.inst === inst)

// One turn of a drawing over the loop, struck and kept as the page does it.
function kept(surface, draw) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, bpm: 97, stepDur, startTime: 2, playing: true, now: () => 0, pos: () => 0 }
	const pending = []
	const strings = () => ({ chord: 'Am', midi: [45, 52, 57, 60, 64, 69], left: 16 })
	const track = createTrack('Tune', surface, { audio, clock, strings, playNote: (n) => pending.push(n) })
	draw(track, track.active.surface, track.active.params)
	const take = createTake()
	for (let i = 0; i < 64; i++) track.active.surface.step(i, 2 + i * stepDur, stepDur)
	for (const n of pending.sort((a, b) => a.time - b.time)) take.add(Object.assign(n, track.note(n, song.key, 2)), n.voice)
	take.show(1, true)
	return keep(yours.take, track, song)
}
const steps =
	(notes, swing = 0) =>
	(track, surface, params) => {
		surface.setState({ v: 2, len: 64, s: Array.from({ length: 64 }, (_, k) => notes[k] ?? 0) })
		params.swing = swing
	}
const music = (text) => text.split('\n').filter((l) => l.includes('|'))

// Each kept note against the one the score plays there: same sound, place and pitch, and a report for the rest.
function check(take, { text, why, changes }) {
	expect(why).toBeNull()
	const back = compile(text)
	expect(back.errors).toEqual([])
	expect(back.loop.dur).toBeCloseTo(take.loop.dur, 9)
	expect(back.reverb).toBe(take.reverb)
	const left = [...back.loop.events]
	expect(left).toHaveLength(take.loop.events.length)
	for (const event of take.loop.events) {
		const { inst, vol, bright } = take.voices[event.v]
		const i = left.findIndex((e) => Math.abs(e.t - event.t) < 1e-5 && back.voices[e.v].inst === inst && String(e.m) === String(event.m))
		expect(i).toBeGreaterThan(-1)
		const [e] = left.splice(i, 1)
		expect(back.voices[e.v]).toMatchObject({ vol, bright })
		const told = (what) => changes.find((c) => c.event === event && c.what === what)
		if (told('loudness')) expect(told('loudness')).toMatchObject({ heard: event.vel, written: e.vel })
		else expect(e.vel).toBeCloseTo(event.vel, 4)
		if (inst === 'kick' || inst === 'snare' || inst === 'hat') continue
		if (told('length')) expect(told('length')).toMatchObject({ heard: event.d, written: e.d })
		else expect(e.d).toBeCloseTo(event.d, 4)
	}
}

test('a swung line keeps its swing, silences and pitches, and owns up to what it can’t write', () => {
	const take = kept('steps', steps({ 0: [5, 1, 7, 9], 1: [6, 1, 3, 9], 3: [7, 1, 9, 9], 6: [2, 1, 5, 9], 35: [9, 1, 7, 9] }, 0.31))
	const before = structuredClone(take)
	const out = toScore(take)
	check(take, out)
	expect(out.text).toContain('swing=0.31')
	// Bars 2 and 4 are silent.
	const bars = music(out.text)[0].split('|').slice(1, 5)
	expect([bars[1], bars[3]]).toEqual([' _ ', ' _ '])
	// In a score a swung step takes its time from the one before, so some notes ring longer or shorter than heard.
	expect(new Set(out.changes.map((c) => c.what))).toEqual(new Set(['loudness', 'length']))
	expect(take).toEqual(before)
})

test('a straight line of short notes keeps their length: only loudness changes', () => {
	const take = kept('steps', steps({ 0: [5, 1, 7, 9], 1: [6, 1, 3, 9], 6: [2, 1, 9, 9] }))
	const out = toScore(take)
	check(take, out)
	expect(compile(out.text).voices[0].gate).toBeCloseTo(0.55, 9)
	expect(out.changes.map((c) => c.what)).toEqual(['loudness', 'loudness', 'loudness'])
})

test('long and short notes in one line: every length the score changes is listed', () => {
	const take = kept('steps', steps({ 0: [5, 1, 7, 9], 4: [7, 4, 7, 9], 13: [9, 7, 7, 9], 60: [3, 4, 7, 9] }, 0.2))
	const out = toScore(take)
	check(take, out)
	expect(out.changes.some((c) => c.what === 'length')).toBe(true)
})

test('a plain kit pattern comes back exactly', () => {
	const take = kept('drums', (track, surface) => {
		const hits = Array.from({ length: 64 }, (_, k) => (k % 8 ? 0 : 1) | (k % 16 === 4 ? 2 : 0) | (k % 2 ? 0 : 4))
		surface.setState({ hits, vel: hits.map(() => [6, 6, 6]) })
	})
	const out = toScore(take)
	check(take, out)
	expect(out.changes).toEqual([])
	expect(music(out.text)).toHaveLength(3)
	expect(music(out.text)[0]).toContain('| x... .... x... .... |')
})

test('the loudest Steps conga tone stays open, even though X is nearer', () => {
	const take = kept('steps', (track, surface, params) => {
		track.instrument = track.instrument.change({ sound: sound('conga') })
		steps({ 0: [5, 1, 9, 9] })(track, surface, params)
	})
	expect(take.loop.events[0].vel).toBe(0.95)
	const out = toScore(take)
	expect(music(out.text)[0]).toContain('| x...')
	expect(out.changes).toMatchObject([{ what: 'loudness', heard: 0.95, written: 0.8 }])
})

test('one conga rings under the slap; simultaneous hits cannot be written as two heads', () => {
	const kit = (both) =>
		kept('drums', (track, surface) => {
			for (const row of [0, 1]) track.instrument = track.instrument.change({ row, sound: sound('conga') })
			const hits = Array(64).fill(0)
			hits[0] = hits[1] = 1
			hits[2] = both ? 3 : 2
			surface.setState({ hits, vel: hits.map((_, i) => [i ? 6 : 2, 9, 6]) })
		})
	const take = kit(false)
	expect(take.voices).toHaveLength(1)
	expect(take.loop.events.map((e) => e.vel)).toEqual([0.4, 0.8, 1.1])
	const out = toScore(take)
	expect(music(out.text)[0]).toContain('| oxX.')
	expect(compile(out.text).voices).toHaveLength(1)
	const together = kit(true)
	expect(together.voices).toHaveLength(1)
	expect(together.loop.events).toHaveLength(4)
	expect(toScore(together)).toMatchObject({ text: null, why: 'two hits play the same conga on one step' })
})

test('a kit with a cello in it: notes that overlap get a track each', () => {
	const take = kept('drums', (track, surface) => {
		// The cello rings for two steps, and is struck again on the next.
		const hits = Array.from({ length: 64 }, (_, k) => (k % 8 ? 0 : 1) | (k < 6 ? 4 : 0))
		surface.setState({ hits, vel: hits.map((_, k) => [9, 6, 1 + (k % 9)]) })
		track.instrument = track.instrument.change({ row: 2, sound: sound('cello') })
		track.level = 0.37
	})
	const out = toScore(take)
	check(take, out)
	expect(compile(out.text).voices.filter((v) => v.inst === 'cello').length).toBeGreaterThan(1)
	expect(out.changes.filter((c) => c.what === 'length')).toEqual([])
	expect(out.changes.some((c) => c.what === 'loudness')).toBe(true)
})

test('a flute’s breath is written, and reported where its length differs', () => {
	const take = kept('steps', (track, surface, params) => {
		steps({ 0: [5, 4, 7, 9], 8: [7, 4, 7, 9] })(track, surface, params)
		track.instrument = track.instrument.change({ sound: sound('flute') })
		track.setControl('flute.breath', 'swell')
	})
	const out = toScore(take)
	check(take, out)
	expect(compile(out.text).loop.events.every((e) => e.breath[0].shape === '<>')).toBe(true)
	// The score's breath lasts the written steps, a little longer than the note.
	expect(out.changes.filter((c) => c.what === 'breath')).toHaveLength(2)
})

test('what the score can’t place or sound is refused, never moved', () => {
	const refused = (take, why) => {
		const before = structuredClone(take)
		expect(toScore(take)).toEqual({ text: null, why, changes: [] })
		expect(take).toEqual(before)
	}
	const line = () => kept('steps', steps({ 0: [5, 1, 7, 9], 1: [6, 1, 7, 9], 2: [7, 1, 7, 9], 3: [8, 1, 7, 9] }, 0.3))
	const swung = line()
	swung.loop.events[3].t += 0.1 * stepDur
	refused(swung, 'the swing changes')
	const late = line()
	late.loop.events[2].t += 0.004
	refused(late, 'a note is off the grid')
	const high = line()
	high.loop.events[0].m = [140]
	refused(high, 'a pitch has no name in the score')
	const quiet = line()
	quiet.voices[0].vol = 3
	refused(quiet, 'vol takes 0 to 2')
	refused(
		kept('strum', (track) => track.active.example()),
		'a note is off the grid',
	)
	const one = kept('strum', (track, surface) => surface.setState({ hits: [[0, 0, 0.8]] }))
	one.loop.events[0].t = 0
	refused(one, 'Strum’s guitar strings aren’t a sound in the score')
})

test('the differences are summed up by kind, with the furthest any note moves', () => {
	expect(
		differences([
			{ what: 'loudness', heard: 0.8, written: 0.8 },
			{ what: 'loudness', heard: 0.35, written: 0.288 },
			{ what: 'length', heard: 0.1, written: 0.0875 },
		]),
	).toEqual(['Loudness: 2 notes, by up to 1.7 dB', 'Length: 1 note, by up to 13 ms'])
	expect(
		differences([
			{ inst: 'akick', what: 'loudness', heard: 1.28, written: 1.05 },
			{ inst: 'cello', what: 'breath' },
			{ inst: 'sax', what: 'breath' },
		]),
	).toEqual([
		'Dynamics: 1 note, rounded to the nearest score mark',
		'Bow: 1 note, with different timing',
		'Breath: 1 note, slightly longer or shorter',
	])
	expect(differences([])).toEqual([])
})

test('a waltz: twelve swung steps come back in bars of three beats', () => {
	const waltz = loadBacking(readFileSync(new URL('../music/nocturne-in-g-minor.song', import.meta.url), 'utf8'), WHOLE)
	const { song } = waltz
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { ...drawingTime(waltz.sections[0]), startTime: 2, playing: true, now: () => 0, pos: () => 0 }
	const take = createTake()
	const track = createTrack('Tune', 'steps', {
		audio,
		clock,
		playNote: (n) => take.add(Object.assign(n, track.note(n, song.key, 2)), n.voice),
	})
	const { surface, params } = track.active
	surface.setState({ v: 2, len: 12, s: Array.from({ length: 12 }, (_, k) => (k % 5 === 1 || k === 11 ? 0 : [k, 1, 7, 9])) })
	params.swing = 0.2
	const ticks = Math.round((song.intro.dur + song.loop.dur) / clock.tickDur)
	for (let t = 0; t < ticks; t++) stepDrawing(clock, t, track.active)
	take.show(1, true)
	const loop = keep(yours.take, track, song)
	const out = toScore(loop)
	check(loop, out)
	expect(out.text).toContain('beats=3 steps=4 swing=0.2')
	const bars = song.loop.sections.reduce((n, s) => n + s.bars, 0)
	expect(compile(out.text).loop.sections).toMatchObject([{ bars, beats: 3 }])
})

test('Keep → Edit retains soft conga strokes and a five-hit rise, and reports only the rounded stroke', () => {
	const take = kept('drums', (track, surface) => {
		track.instrument = track.instrument.change({ row: 0, sound: sound('conga') })
		const hits = Array.from({ length: 64 }, (_, step) => Number(step < 8))
		surface.setState({ hits, vel: hits.map(() => [6, 6, 6]) })
	})
	const strengths = [0.1512, 0.252, 0.48, 0.6, 0.8, 1, 1.25, 0.96]
	take.loop.events.forEach((event, i) => (event.vel = strengths[i]))
	const out = toScore(take)
	expect(out.text).toContain('| o??o?x?x!? xx!x!!x! .... .... |')
	expect(compile(out.text).loop.events.map((e) => e.vel)).toEqual([...strengths.slice(0, -1), 1])
	expect(out.changes).toMatchObject([{ what: 'loudness', heard: 0.96, written: 1 }])
	expect(differences(out.changes)).toEqual(['Dynamics: 1 note, rounded to the nearest score mark'])
})
