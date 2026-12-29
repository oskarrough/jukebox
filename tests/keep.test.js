// Keeping what you heard, silently: real drawings, stepped by a clock into a real take.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { feed, join } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { createTrack, sounds } from '../tools/instrument.js'
import { keep, whyNotKeep } from '../tools/keep.js'
import { createTake, yours } from '../tools/take.js'

const score = (tempo) => `title Bed
key Am
tempo ${tempo}
voice kick kick

pattern lead
chords | Am |
kick | x... .... .... .... |

pattern bed
chords | Am | F | G | Am |
kick | x... .... .... .... | x... .... .... .... | x... .... .... .... | x... .... .... .... |

play lead
loop bed
`
const song = compile(score(97))
if (song.errors.length) throw new Error(song.errors[0].msg)
const { intro, loop } = song
const startTime = 3.7
const stepDur = loop.dur / 64
const sound = (inst) => sounds.find((v) => v.inst === inst)
const phase = (n) => (n.event.t - intro.dur) % loop.dur

// Plays drawings as play.js does: each note gets its sound as it's struck, and joins the take as it's heard.
function stage(...surfaces) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, bpm: 97, stepDur, startTime, playing: true, now: () => 0, pos: () => 0 }
	const pending = []
	const chords = { chord: 'Am', midi: [45, 52, 57, 60, 64, 69], left: 16 }
	const ctx = { audio, clock, playNote: (n) => pending.push(n), strings: () => chords }
	const tracks = surfaces.map((id) => createTrack(id, id, ctx))
	const take = createTake()
	const heard = []
	function play(from, to) {
		for (let i = from; i < to; i++) {
			for (const track of tracks) track.active.surface.step(i % 64, startTime + i * stepDur, stepDur)
			pending.sort((a, b) => a.time - b.time)
			for (const n of pending.splice(0)) {
				Object.assign(n, n.track.note(n, song.key, startTime))
				take.add(n, n.voice)
				heard.push(n)
			}
			take.trim(i * stepDur, song)
		}
		take.show(song.voices.length, true)
	}
	return { tracks, take, heard, play }
}

// What the page's own player schedules for `kept` between two moments of the song.
function schedule(kept, from, to) {
	const out = []
	const p = { song: kept, session: { play: (event, at) => out.push({ event, at }) }, ...join(kept, -startTime, startTime + from) }
	feed(p, startTime + to, startTime + from)
	return out
}

test('chance: the loop you heard is kept, not rolled again, and outlives its drawing', () => {
	const { tracks, take, heard, play } = stage('steps')
	const [track] = tracks
	const { surface, params } = track.active
	// A note on every step, half of them lost in fog, swung off the grid.
	surface.setState({ v: 2, len: 16, s: Array.from({ length: 16 }, (_, k) => [k % 12, 1 + (k % 3), 3 + (k % 7), 4]) })
	params.swing = 0.31
	play(0, 16 + 64)
	const first = heard.filter((n) => n.event.t >= intro.dur).map((n) => n.step + 16 * Math.floor(phase(n) / (16 * stepDur)))
	play(16 + 64, 16 + 128)
	const last = heard.filter((n) => n.event.t > intro.dur + loop.dur - 1e-6)
	expect(last.map((n) => n.step + 16 * Math.floor(phase(n) / (16 * stepDur)))).not.toEqual(first)
	expect(last.length).toBeLessThan(64)

	const kept = keep(yours.take, track, song)
	const same = () => {
		expect(kept.loop.events).toHaveLength(last.length)
		kept.loop.events.forEach((e, i) => {
			const { t, vel, d, m } = last[i].event
			expect(e).toMatchObject({ vel, d, m })
			expect(e.t).toBeCloseTo(t - intro.dur - loop.dur, 9)
		})
	}
	same()
	expect(kept.loop.events.some((e) => Math.abs(e.t / stepDur - Math.round(e.t / stepDur)) > 0.3)).toBe(true)
	const before = structuredClone(kept)
	surface.clear()
	params.swing = 0
	track.instrument = track.instrument.change({ sound: sound('kick') })
	track.level = 0
	take.reset()
	take.show(1, false)
	expect(kept).toEqual(before)

	// Two turns on, the page's player strikes the same notes at the same places.
	const from = intro.dur + 2 * loop.dur
	const again = schedule(kept, from, from + loop.dur - 0.001)
	expect(again.map(({ event }) => event)).toEqual(kept.loop.events)
	again.forEach(({ at }, i) => expect(at).toBeCloseTo(startTime + last[i].event.t + loop.dur, 9))
	// Nothing sounds under the intro.
	expect(schedule(kept, 0, intro.dur - 0.001)).toEqual([])
})

test('hits and pitches of one track are kept with their own sounds, without the other track’s', () => {
	const { tracks, heard, play } = stage('drums', 'steps')
	const [beat, tune] = tracks
	beat.active.example()
	tune.active.example()
	beat.instrument = beat.instrument.change({ row: 1, sound: sound('cello') })
	beat.level = 0.5
	play(0, 16 + 64)
	const mine = heard.filter((n) => n.track === beat && n.event.t >= intro.dur - 1e-6)
	const kept = keep(yours.take, beat, song)
	const read = (e, inst) => ({ inst, m: e.m, vel: e.vel, d: e.d })
	expect(kept.loop.events.map((e) => read(e, kept.voices[e.v].inst))).toEqual(mine.map((n) => read(n.event, n.inst)))
	expect(new Set(kept.voices.map((v) => v.inst))).toEqual(new Set(['kick', 'cello', 'hat']))
	expect(kept.voices.every((v) => v.vol === 0.5)).toBe(true)
	expect(keep(yours.take, tune, song).voices.map((v) => v.inst)).toEqual(['vibes'])
})

test('the copy is yours to edit: nothing in it is shared with the take, the sounds or the song', () => {
	const { tracks, heard, play } = stage('steps')
	const [track] = tracks
	track.active.example()
	track.instrument = track.instrument.change({ sound: sound('flute') })
	track.setControl('flute.breath', 'swell')
	play(0, 16 + 64)
	const kept = keep(yours.take, track, song)
	const other = keep(yours.take, track, song)
	const [events, bed, flute] = structuredClone([heard.map((n) => n.event), loop.sections, sound('flute')])
	const [note] = kept.loop.events
	expect(note.breath[0].shape).toBe('<>')
	note.m[0] += 12
	note.breath[0].shape = ''
	kept.voices[0].vol = 0
	kept.loop.sections[0].tempo = 1
	kept.loop.events.pop()
	expect(heard.map((n) => n.event)).toEqual(events)
	expect(loop.sections).toEqual(bed)
	expect(sound('flute')).toEqual(flute)
	expect(other).toEqual(keep(yours.take, track, song))
})

test('a new tempo in the score leaves a kept loop at the speed you heard', () => {
	const { tracks, play } = stage('steps')
	tracks[0].active.example()
	play(0, 16 + 64)
	const kept = keep(yours.take, tracks[0], song)
	const faster = compile(score(140))
	expect(faster.loop.dur).toBeLessThan(loop.dur)
	expect(kept).toMatchObject({ tempo: 97, intro: { dur: intro.dur }, loop: { dur: loop.dur } })
	expect(kept.loop.sections[0].tempo).toBe(97)
})

test('strummed strings keep their stagger, string and pick, and a strummed drum its level', () => {
	const { tracks, heard, play } = stage('strum')
	const [track] = tracks
	track.active.example()
	track.active.surface.setState({ hits: track.active.surface.state.hits.map((h, i) => (i < 6 ? [...h, 1] : h)) })
	play(16, 16 + 64)
	const { voices, loop: turn } = keep(yours.take, track, song)
	expect(turn.events.map((e) => [e.string, e.steel])).toEqual(heard.map((n) => [n.string, !!n.steel]))
	expect(new Set(turn.events.slice(0, 6).map((e) => e.t)).size).toBe(6)
	for (const e of turn.events) expect(voices[e.v].bright).toBe(e.steel ? 1.7 : 1)
	expect(voices).toHaveLength(2)

	track.instrument = track.instrument.change({ sound: sound('kick') })
	play(16 + 64, 16 + 128)
	// Even kept from another surface.
	track.instrument = track.instrument.change({ surface: 'steps' })
	const hits = keep(yours.take, track, song)
	expect(hits.voices).toHaveLength(1)
	expect(hits.voices[0].vol).toBe(track.level * 0.25)
	expect(hits.loop.events.some((e) => 'm' in e || 'string' in e)).toBe(false)
})

test('a jump back keeps only what was heard since; nothing heard in the loop keeps nothing', () => {
	const { tracks, take, heard, play } = stage('steps')
	const [track] = tracks
	expect(keep(null, track, song)).toBeNull()
	track.active.example()
	play(0, 16)
	expect(keep(yours.take, track, song)).toBeNull()
	play(16, 16 + 48)
	const before = heard.length
	play(16, 16 + 32)
	const since = heard.slice(before)
	expect(keep(yours.take, track, song).loop.events.map((e) => e.m)).toEqual(since.map((n) => n.event.m))
	take.reset()
	take.show(1, true)
	expect(keep(yours.take, track, song)).toBeNull()
})

test('the downbeat is kept once, at the top, however the clock rounds', () => {
	const track = createTrack('Tune', 'steps', { audio: new OfflineAudioContext(1, 1, 44100), clock: { steps: 64 } })
	const voice = sound('vibes')
	for (const off of [-1e-10, 0, 1e-10]) {
		const take = createTake()
		for (const t of [intro.dur + off, intro.dur + loop.dur - off])
			take.add({ surface: 'steps', track, voice, inst: 'vibes', event: { t, d: 0.2, vel: 0.5, m: [60] } }, voice)
		take.show(1, true)
		const { events } = keep(yours.take, track, song).loop
		expect(events).toHaveLength(1)
		expect(events[0].t).toBeCloseTo(0, 9)
	}
})

test('the synth renders a kept loop as it rendered the notes you heard', async () => {
	const { tracks, heard, play } = stage('steps')
	const [track] = tracks
	// Most sounds draw some noise afresh at each strike; a glockenspiel is the same every time.
	track.instrument = track.instrument.change({ sound: sound('glock') })
	track.active.example()
	play(16, 16 + 64)
	const kept = keep(yours.take, track, song)
	track.active.surface.clear()
	async function render(voices, notes) {
		const audio = new OfflineAudioContext(2, Math.ceil((loop.dur + 1) * 44100), 44100)
		// Without the room, whose echoes are random each time.
		const session = createSynth(audio, audio.destination, { strict: true }).session({ voices }, audio.destination, audio.createGain())
		for (const { event, at } of notes) session.play(event, at + 0.01)
		return (await audio.startRendering()).getChannelData(0)
	}
	const was = await render(
		track.voices,
		heard.map((n) => ({ event: n.event, at: n.event.t - intro.dur })),
	)
	const is = await render(
		kept.voices,
		kept.loop.events.map((event) => ({ event, at: event.t })),
	)
	const peak = was.reduce((most, x) => Math.max(most, Math.abs(x)), 0)
	const apart = was.reduce((most, x, i) => Math.max(most, Math.abs(x - is[i])), 0)
	expect(peak).toBeGreaterThan(0.01)
	expect(apart).toBeLessThan(peak * 1e-3)
})

test('what you didn’t hear isn’t kept: muted notes, and notes from before the score’s timing changed', () => {
	const { tracks, heard, play } = stage('steps')
	const [track] = tracks
	track.active.example()
	play(16, 16 + 64)
	const half = Math.floor(heard.length / 2)
	for (const n of heard) n.over = song
	for (const n of heard.slice(0, half)) n.silent = true
	expect(keep(yours.take, track, song).loop.events).toHaveLength(heard.length - half)
	for (const n of heard) n.silent = true
	expect(whyNotKeep(yours.take, track, song)).toContain('Nothing heard')
	const faster = compile(score(140))
	for (const n of heard) n.silent = false
	heard[0].over = faster
	expect(keep(yours.take, track, song).loop.events).toHaveLength(heard.length - 1)
})
