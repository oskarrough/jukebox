// One pair per track: a foot closes what that track opened, including after Keep and in its editable copy.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { setHit } from '../src/ui/draw.js'
import { createTrack } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { toScore } from '../src/keep/keep-score.js'
import { describe, fit } from '../src/track/named.js'
import { createTake, yours } from '../src/track/take.js'

const bed = compile('tempo 120\nvoice kick kick\npattern a\nkick | x... .... .... .... | % | % | % |\nloop a')
function kit(inst, take) {
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const track = createTrack('Kit', 'drums', {
		audio: new OfflineAudioContext(1, 1, 44100),
		clock,
		playNote: (n) => take.add(track.note(n), track.instrument.sound()),
	})
	track.instrument = track.instrument.change({ row: 2, sound: { inst } })
	const hits = Array.from({ length: 64 }, (_, s) => ([0, 3, 4, 6].includes(s) ? 4 : 0))
	track.active.surface.setState({ hits, vel: hits.map(() => [6, 6, 6]) })
	return track
}

for (const inst of ['hat', 'ohat'])
	test(`${inst}: open, foot and closed stay on the same pair through Keep, Score and the next edit`, () => {
		const take = createTake()
		const track = kit(inst, take)
		const other = kit(inst, take)
		const id = `${inst}.articulation`
		const usual = inst === 'hat' ? 'closed' : 'open'
		expect(track.controls()).toMatchObject([{ id, value: usual }])
		for (const [step, action] of [
			[0, usual],
			[3, 'open'],
			[4, 'foot'],
			[6, 'closed'],
		]) {
			track.setControl(id, action)
			for (const t of [track, other]) t.active.surface.step(step, step / 8, 0.125)
		}
		take.show(1, true)
		const held = keep(yours.take, track, bed)
		const strokes = (song) => song.loop.events.map(({ v, hat, t }) => [v, hat, t])
		expect(held.voices).toHaveLength(1)
		expect(strokes(held)).toEqual([
			[0, undefined, 0],
			[0, inst === 'hat' ? 'open' : undefined, 0.375],
			[0, 'foot', 0.5],
			[0, inst === 'hat' ? undefined : 'closed', 0.75],
		])
		expect(keep(yours.take, other, bed).loop.events.every((e) => !('hat' in e))).toBe(true)
		const out = toScore(held)
		expect(out.changes).toEqual([])
		expect(out.text).toContain(inst === 'hat' ? '| x..O p.x.' : '| x..x p.c.')
		const copy = compile(out.text)
		expect(strokes(copy)).toEqual(strokes(held))
		const edit = setHit(out.text, copy, { tl: 'loop', i: 0, b: 0, st: 7 }, copy.voices[0].name, true)
		expect(strokes(compile(edit.text))).toEqual([...strokes(held), [0, undefined, 0.875]])
		// Rounding an accent must not turn a foot into a stick. Splitting the pair would change what the pedal stops.
		held.loop.events[2].vel = 1.05
		expect(toScore(held).changes).toMatchObject([{ what: 'loudness', written: 0.8 }])
		held.loop.events[2].t = held.loop.events[1].t
		expect(toScore(held).text).toBeNull()
	})

test('a Gears open tooth belongs to the hat alone and the pedal takes precedence', () => {
	const t = kit('hat')
	t.instrument = t.instrument.change({ surface: 'gears' })
	const tooth = { surface: 'gears', row: 2, hat: 'open' }
	expect(t.note(tooth).event.hat).toBe('open')
	expect(t.note({ ...tooth, row: 1 }).event).not.toHaveProperty('hat')
	t.setControl('hat.articulation', 'foot')
	expect(t.note(tooth).event.hat).toBe('foot')
})

test('a named kit recalls the pedal; an older name restores the original open hat', () => {
	const from = kit('ohat')
	from.setControl('ohat.articulation', 'foot')
	const named = describe(from)
	const to = kit('hat')
	to.instrument = fit(to, named)
	expect(to.audition().event.hat).toBe('foot')
	to.instrument = fit(to, { ...named, tones: {} })
	expect(to.controls()[0].value).toBe('open')
	expect(to.audition().event).not.toHaveProperty('hat')
	to.instrument = to.instrument.change({ surface: 'scribble' })
	expect(to.controls().some((c) => c.name === 'articulation')).toBe(false)
})
