import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { setHit } from '../src/ui/draw.js'
import { createTrack } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { toScore } from '../src/keep/keep-score.js'
import { describe, fit } from '../src/track/named.js'
import { createTake, yours } from '../src/track/take.js'

function ride() {
	const track = createTrack('Kit', 'drums', { audio: new OfflineAudioContext(1, 1, 44100), clock: { steps: 64, stepDur: 0.125 } })
	track.instrument = track.instrument.change({ row: 2, sound: { inst: 'ride' } })
	return track
}

test('a bell accent lands on the same ringing ride through Keep, Edit and the next change to the bar', () => {
	const bed = compile('tempo 120\nvoice kick kick\npattern a\nkick | x... .... .... .... |\nloop a')
	const track = ride()
	const take = createTake()
	expect(track.controls()).toMatchObject([{ id: 'ride.zone', value: 'bow', options: ['bow', 'bell'] }])
	for (const [step, velocity] of [0.8, 1.05, 0.8, 0.42, 0.42, 1.05].entries()) {
		if (step === 1) track.setControl('ride.zone', 'bell')
		if (step === 4) track.setControl('ride.zone', 'bow')
		const n = track.note({ track, surface: 'drums', row: 2, time: step / 8, velocity })
		take.add(n, n.voice)
	}
	take.show(1, true)
	const held = keep(yours.take, track, bed)
	const hits = (song) => song.loop.events.map(({ t, v, vel, ride }) => [t, v, vel, ride])
	expect(held.voices).toHaveLength(1)
	expect(hits(held).slice(0, 2)).toEqual([
		[0, 0, 0.8, undefined],
		[0.125, 0, 1.05, 'bell'],
	])
	const out = toScore(held)
	expect(out.changes).toEqual([])
	expect(out.text).toContain('| xBbO oX..')
	const copy = compile(out.text)
	expect(hits(copy)).toEqual(hits(held))
	const edit = setHit(out.text, copy, { tl: 'loop', i: 0, b: 0, st: 7 }, copy.voices[0].name, true)
	expect(hits(compile(edit.text))).toEqual([...hits(held), [0.875, 0, 0.8, undefined]])
	held.loop.events[1].vel = 1.1
	expect(toScore(held).changes).toMatchObject([{ what: 'loudness', written: 1.05 }])
	held.loop.events[1].t = 0
	expect(toScore(held).text).toBeNull()
})

test('a named kit recalls the bell, not a Gears open hat; older kits play the bow', () => {
	const from = ride()
	from.setControl('ride.zone', 'bell')
	const named = describe(from)
	const track = ride()
	track.instrument = fit(track, named)
	expect(track.audition().event.ride).toBe('bell')
	const tooth = track.note({ surface: 'gears', row: 2, hat: 'open' })
	expect(tooth.event.ride).toBe('bell')
	expect(tooth.event.hat).toBeUndefined()
	expect(track.note({ row: 0 }).event.ride).toBeUndefined()
	track.instrument = fit(track, { ...named, tones: {} })
	expect(track.audition().event.ride).toBeUndefined()
	track.instrument = track.instrument.change({ surface: 'scribble' })
	expect(track.controls().some((c) => c.name === 'zone')).toBe(false)
})
