import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { barTime, stepAt, stepTime, tempoAt } from '../src/tempo.js'
import { cueAt, feed, ringingAt } from '../src/player.js'
import { hitRoll } from '../src/roll.js'
import { placeAt, timeAt } from '../src/ui/draw.js'
import { marksFor } from '../src/ui/link.js'
import { moment, record } from '../src/ui/record.js'
import { drawingTime, loadBacking, stepDrawing, whyNotLoaded, WHOLE } from '../src/play/backings.js'
import { createTrack } from '../src/track/instrument.js'
import { strumStrings } from '../src/strum/strum.js'
import { bars, render, measure } from '../scripts/render.js'

const text = `key Dm
reverb 0
voice low cello
voice hand golpe vol=0.4
pattern fall tempo=240>120
chords | Dm | Gm | Dm | A |
low | _ | _ | _ | .... .... D3------- |
hand | X... x... x... x... | % | % | % |
pattern lean tempo=120>240>120
chords | Dm | A | Gm | Dm |
low | -------- .... .... | _ | _ | .... .... A2------- |
hand | x... x... x... x... | % | % | % |
play fall
loop lean`

test('BPM changes evenly with beats, independent of resolution. Each repeat begins again', () => {
	for (const steps of [1, 3, 4, 12]) {
		const song = compile(`tempo 120>60\nsteps ${steps}\npattern a\nchords | Dm |\npattern b from a\ntempo 90>90>120\nloop a*2 b`)
		expect(song.errors).toEqual([])
		const [a, again, b] = song.loop.sections
		expect(a.dur).toBeCloseTo(4 * Math.log(2), 10)
		expect(tempoAt(a, stepTime(a, steps * 2))).toBeCloseTo(90)
		expect(again.start).toBe(a.dur)
		expect(stepTime(b, steps * 2)).toBeCloseTo(120 / 90)
		expect(tempoAt(b, b.dur)).toBeCloseTo(120)
		for (const s of [a, b]) for (let i = 0; i <= 4 * steps; i += 0.25) expect(stepAt(s, stepTime(s, i))).toBeCloseTo(i, 10)
	}
})

test('a held note runs through the bend at the intro and loop seams, even when joining late', async () => {
	const song = compile(text)
	expect(song.errors).toEqual([])
	const { intro, loop } = song
	const [s] = loop.sections
	const carry = stepTime(s, 8)
	for (const part of [intro, loop]) {
		const held = part.events.find((e) => e.m)
		expect(held.t + held.d).toBeCloseTo(part.dur + carry, 10)
	}
	const beat = loop.events.filter((e) => e.v === 1).map((e) => e.t)
	expect(beat[8]).toBeCloseTo(4 * Math.log(2), 10)
	expect(beat[2] - beat[1]).toBeLessThan(beat[1])
	expect(beat[15] - beat[14]).toBeGreaterThan(beat[14] - beat[13])
	for (const turn of [0, 1, 7]) {
		const offset = intro.dur + turn * loop.dur
		expect(ringingAt(song, offset + carry / 2)).toHaveLength(1)
		expect(ringingAt(song, offset + carry + 0.01)).toHaveLength(0)
		const cue = cueAt(song, offset + beat[6] + 0.01)
		const times = []
		feed({ song, cue, start: 0, session: { play: (_, t) => times.push(t) } }, offset + beat[8] + 0.01, offset + beat[6] + 0.01)
		expect(times).toEqual([offset + beat[7], offset + beat[8]])
	}
	const held = await render(song, 0.5, 0, intro.dur)
	expect(measure(held).rms).toBeGreaterThan(0.0001)
	const windows = bars(song, loop.dur + 0.25, intro.dur)
	expect(windows).toHaveLength(5)
	for (let i = 0; i < 4; i++) expect(windows[i][0]).toBeCloseTo(beat[i * 4], 10)
	expect(windows[4][0]).toBeCloseTo(loop.dur, 10)
})

test('the roll, caret, chord strip and keyboard find the same bar on later turns', () => {
	const song = compile(text)
	const [s] = song.loop.sections
	const offset = song.intro.dur + 2 * song.loop.dur
	const t = offset + barTime(s, 3)
	expect(hitRoll({ clientWidth: 1000, clientHeight: 250 }, song, t + 0.001, 220, 25).bar.b).toBe(3)
	expect(marksFor(song, { voice: 'low', ln: s.where.low[3].ln, k: 3 }).first).toBeCloseTo(t - 2 * song.loop.dur)
	expect(moment(song, t).step).toBe(48)
	const out = record(text, song, { voice: 'low', from: t, to: offset + stepTime(s, 55), note: 'E3' })
	const e = compile(out.text).loop.events.find((e) => e.m?.[0] === 52)
	expect(e.t).toBeCloseTo(t - offset)
	expect(e.d + e.t).toBeCloseTo(stepTime(s, 55))
})

test.each([3, 4])('a drawn Steps note swings and releases on the bent score in %i/4', (beats) => {
	const n = 4 * beats
	const score = `key Dm\nbeats ${beats}\nswing 0.3\nvoice a cello\npattern a tempo=240>90>180\na | . D3------ ${'.'.repeat(n - 8)} | % | % | % |\nloop a`
	const on = loadBacking(score, WHOLE)
	expect(whyNotLoaded(on, WHOLE)).toBeNull()
	const clock = { ...drawingTime(on.sections[0], on), startTime: 5, elapsed: () => 0 }
	const notes = []
	const track = createTrack('Test', 'steps', {
		audio: new OfflineAudioContext(1, 1, 44100),
		clock,
		swing: on.swing,
		playNote: (n) => notes.push(n),
	})
	track.active.surface.state.s[1] = [3, 7, 7, 9]
	for (let i = 0; i < clock.ticks * 2; i++) stepDrawing(clock, i, track.active)
	expect(notes).toHaveLength(8)
	for (const [i, note] of notes.entries()) {
		const e = on.events[i % 4]
		const t = e.t + Math.floor(i / 4) * on.song.loop.dur
		expect(note.time).toBeCloseTo(clock.startTime + t, 9)
		expect(note.duration).toBeCloseTo(e.d - 0.03, 9)
		const p = placeAt(score, on.song, t)
		expect([p.b, p.st]).toEqual([i % 4, 1])
		expect(timeAt(score, on.song, p)).toBeCloseTo(t, 10)
	}
})

test('drawings follow the whole arrangement over many turns, including a steady section', () => {
	const on = loadBacking(text.replace('loop lean', 'pattern rest from lean tempo=120\nloop lean rest'), WHOLE)
	expect(whyNotLoaded(on, WHOLE)).toBeNull()
	const clock = { ...drawingTime(on.sections[0], on), startTime: 1 }
	for (const turn of [0, 1, 49])
		for (const e of on.song.loop.events) {
			const t = on.song.intro.dur + turn * on.song.loop.dur + e.t
			const step = (1 + turn * 2 + e.s) * 64 + e.b * 16 + e.st
			expect(clock.tickTime(step)).toBeCloseTo(t, 9)
			expect(clock.tickAt(t)).toBeCloseTo(step, 8)
			expect(clock.turns(t)).toBeCloseTo(step / 64, 9)
		}
})

test('a strum rings until the next chord even after a seek or an edit to the notes', () => {
	const on = loadBacking(text, WHOLE)
	const clock = { ...drawingTime(on.sections[0], on), startTime: -12, elapsed: () => 12 }
	const notes = []
	const track = createTrack('Test', 'strum', {
		audio: new OfflineAudioContext(1, 1, 44100),
		clock,
		strings: strumStrings(on.sections, on.loopAt),
		playNote: (n) => notes.push(n),
	})
	track.active.surface.setState({
		hits: [
			[16, 2, 1],
			[16, 5, 1],
		],
	})
	stepDrawing(clock, 144, track.active)
	expect(notes).toHaveLength(2)
	for (const n of notes) {
		expect(n.chord).toBe('A')
		expect(n.time + n.duration).toBeCloseTo(clock.tickTime(160) - 12, 9)
	}
	const changed = loadBacking(text.replace('D3', 'C3'), WHOLE)
	expect(drawingTime(changed.sections[0], changed).map.key).toBe(clock.map.key)
})
