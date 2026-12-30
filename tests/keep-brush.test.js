import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { feed, join } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { setHit } from '../src/ui/draw.js'
import { createTrack } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { toScore } from '../src/keep/keep-score.js'
import { describe, fit } from '../src/track/named.js'
import { createTake, yours } from '../src/track/take.js'

const bed = compile('tempo 120\nvoice kick kick\npattern a\nkick | x... .... .... .... | % | % | % |\nloop a')
function brush(id) {
	const take = createTake()
	const track = createTrack('Brush', id, {
		audio: new OfflineAudioContext(1, 1, 44100),
		clock: { steps: 64, stepDur: 0.125, startTime: 0, playing: true, now: () => 0, pos: () => 0 },
		playNote: (n) => take.add(track.note(n), track.instrument.sound()),
	})
	track.instrument = track.instrument.change({ sound: { inst: 'brush' } })
	const { surface } = track.active
	return {
		track,
		surface,
		step: (i) => surface.step(i, i / 8, 0.125),
		kept() {
			take.show(1, true)
			return keep(yours.take, track, bed)
		},
	}
}

test('pulling a Steps note makes one sweep of its actual length, not a row of taps', () => {
	const { track, surface, step, kept } = brush('steps')
	surface.state.s[0] = surface.state.s[8] = [3, 4, 7, 9]
	step(0)
	expect(track.setControl('brush.stroke', 'sweep')).toBe(true)
	step(8)
	const other = brush('steps').track
	expect(other.audition().event.sweep).toBeUndefined()
	other.instrument = fit(other, describe(track))
	expect(other.audition().event.sweep).toBe(true)
	other.instrument = other.instrument.change({ surface: 'scribble' })
	expect(other.controls().some((c) => c.name === 'stroke')).toBe(false)
	expect(other.audition().event.sweep).toBeUndefined()
	track.setControl('brush.stroke', 'tap')
	const held = kept()
	expect(held.loop.events.map((e) => [e.t, e.d, !!e.sweep])).toEqual([
		[0, 0.1, false],
		[1, 0.47, true],
	])
	const out = toScore(held)
	expect(out.text).toContain('x... .... x--- ....')
	expect(out.changes.map((c) => c.what)).toEqual(['loudness', 'loudness'])
	const song = compile(out.text)
	expect(song.loop.events[0].sweep).toBeUndefined()
	expect(song.loop.events[1]).toMatchObject({ t: 1, d: 0.47, sweep: true })
	const edit = setHit(out.text, song, { tl: 'loop', i: 0, b: 0, st: 14 }, song.voices[0].name, true)
	expect(compile(edit.text).loop.events[1]).toEqual(song.loop.events[1])
	// Mixing lengths can make an exact match impossible with one gate. Report the difference.
	held.loop.events[0].sweep = true
	expect(toScore(held).changes.some((c) => c.what === 'length')).toBe(true)
})

test('one Contour line, one continuous sweep across a bar, even over two hills', () => {
	const { track, surface, step, kept } = brush('contour')
	track.setControl('brush.stroke', 'sweep')
	surface.setState({ ys: Array.from({ length: 64 }, (_, s) => (s >= 10 && s < 26 ? 0.5 + 0.4 * Math.sin(s) : null)) })
	for (let s = 0; s < 64; s++) step(s)
	const held = kept()
	expect(held.loop.events).toMatchObject([{ t: 1.25, d: 2, sweep: true }])
	expect(compile(toScore(held).text).loop.events).toMatchObject([{ t: 1.25, d: 2, sweep: true }])
})

test('adjacent single-step sweeps keep their length, even on the last step of a straight pattern', () => {
	const { track, surface, step, kept } = brush('drums')
	track.setControl('brush.stroke', 'sweep')
	surface.setState({ hits: Array(64).fill(1), vel: Array.from({ length: 64 }, () => [6, 6, 6]) })
	step(0)
	step(1)
	const out = toScore(kept())
	expect(out.changes).toEqual([])
	expect(compile(out.text).loop.events).toMatchObject([
		{ t: 0, d: 0.125, sweep: true },
		{ t: 0.125, d: 0.125, sweep: true },
	])
	step(63)
	expect(kept().loop.events.at(-1)).toMatchObject({ t: 7.875, d: 0.125, sweep: true })
	const final = kept()
	const copy = toScore(final)
	expect(copy.changes).toEqual([])
	expect(copy.text).toContain('steps=8')
	expect(compile(copy.text).loop.events).toMatchObject(final.loop.events.map(({ t, d, sweep }) => ({ t, d, sweep })))
	// Swing moves the last attack off that finer grid. Never substitute a tap.
	final.loop.events[1].t += 0.025
	final.loop.events[2].t += 0.025
	expect(toScore(final)).toMatchObject({ text: null, why: 'a brush sweep needs a hold after the last step' })
})

test('keeping halfway through a hand’s rotation replays the landings heard, even after a reload', () => {
	const { track } = brush('drums')
	const take = createTake()
	const audio = new OfflineAudioContext(1, 1, 44100)
	const synth = createSynth(audio, audio.destination, { strict: true })
	const live = synth.session(track)
	const other = synth.session(brush('drums').track)
	const make = audio.createBufferSource.bind(audio)
	const sources = []
	audio.createBufferSource = () => {
		const source = make()
		sources.push(source)
		return source
	}
	const taps = [0, 1, 2, 8].map((time, i) => {
		const n = track.note({ track, time, velocity: 0.8 })
		other.play({ ...n.event, vel: 0.817 }, time)
		live.play(n.event, time)
		expect(n.event.brushSlot).toBe(i)
		const [neighbour, hit] = sources.splice(0)
		expect(hit.buffer).not.toBe(neighbour.buffer)
		take.add(n, n.voice)
		return hit.buffer
	})
	expect(new Set(taps).size).toBe(4)
	// The fourth tap replaces the first at the top of the loop. Join on the second, then play two turns.
	take.show(1, true)
	const held = JSON.parse(JSON.stringify(keep(yours.take, track, bed)))
	feed({ song: held, session: synth.session(held), ...join(held, 0.9, 0) }, 17.5, 0)
	expect(sources.map((source) => taps.indexOf(source.buffer))).toEqual([1, 2, 3, 1, 2, 3, 1, 2])
})
