import { expect, test } from 'bun:test'
import { compile, parse } from '../src/score.js'
import { cueAt, feed } from '../src/player.js'
import { hitRoll } from '../src/roll.js'
import { render } from '../scripts/render.js'
import { numbersIn, scrub } from '../src/ui/cm/controls.js'
import { suggest } from '../src/ui/complete.js'

test('offset is optional, suggested and draggable through zero', () => {
	const line = 'voice back clap '
	expect(parse(line).song.voiceMap.back).not.toHaveProperty('offset')
	expect(suggest(line, line.length, null, true).items.find((x) => x.word === 'offset').insert).toBe('offset=0')
	const written = line + 'offset=+12'
	const [n] = numbersIn(written)
	expect(scrub(written.slice(n.start, n.end), -20, n.name)).toBe('-8')
	for (const value of ['-51', '50.1', '10ms', '2>4']) {
		const { errors } = parse(line + 'offset=' + value)
		expect(errors[0]).toMatchObject({ line: 1, word: value, kind: 'value' })
		expect(errors[0].msg).toContain('milliseconds')
	}
})

test('a voice moves in milliseconds after swing and the bend, without changing holds, echoes or written positions', () => {
	const score = `beats 1
swing 0.6
voice k kick
voice h hat offset=-8.5
voice c sine offset=+14 echo=2
pattern A tempo=96>230>82
k | xxxx | % |
h | xxxx | % |
c | . C4-- | . D4-- |
pattern B tempo=75
c | - ... |
loop A B`
	const original = compile(score.replaceAll(/ offset=\S+/g, ''))
	const moved = compile(score)
	expect(moved.errors).toEqual([])
	expect(moved.loop.sections).toEqual(original.loop.sections)
	expect(moved.loop.dur).toBe(original.loop.dur)
	for (const [v, ms] of [0, -8.5, 14].entries()) {
		const lane = (song) => song.loop.events.filter((e) => e.v === v)
		expect(lane(moved)).toEqual(lane(original).map((e) => ({ ...e, t: e.t + ms / 1000 })))
	}
})

// A fast swung last step can drag past the line while the next hat comes early.
const seam = `tempo 300
beats 1
swing 0.6
voice k kick
voice h hat offset=-12
voice c clap offset=35
pattern A
k | x... |
h | x... |
c | ...x |
play A
loop A`

function live(song, from, ...ends) {
	const heard = []
	const session = { play: (ev, t) => heard.push([song.voices[ev.v].name, Math.round((t - 1) * 1000)]) }
	const p = { song, start: 1, session, cue: cueAt(song, from) }
	for (const end of ends) feed(p, 1 + end, 0)
	return heard
}

test('the first hit waits for zero; later turns interleave once, even on a seek or a split feed', () => {
	const song = compile(seam)
	expect(song.errors).toEqual([])
	const turns = [
		['h', 188],
		['k', 200],
		['c', 215],
		['h', 388],
		['k', 400],
		['c', 415],
	]
	expect(live(song, 0, 0.19, 0.201, 0.39, 0.42)).toEqual([['k', 0], ['h', 0], ...turns])
	expect(live(song, 0.202, 0.42)).toEqual(turns.slice(2))
	expect(live(compile(seam, 'A'), 0, 0.42)).toEqual([['k', 0], ['h', 0], ...turns])
	expect(live(compile(seam.replace('loop A', 'loop A*2')), 0.18, 0.42)).toEqual(turns)
})

test('an early hat over the end of the intro still points at the first bar of the loop', () => {
	const song = compile(seam)
	expect(song.errors).toEqual([])
	const hit = hitRoll({ clientWidth: 1400, clientHeight: 250 }, song, song.intro.dur - 0.01, 308, 110)
	expect(hit.section).toBe(song.loop.sections[0])
	expect(hit.off).toBe(song.intro.dur)
	expect(hit.event).toMatchObject({ v: 1, b: 0, st: 0 })
})

test('offline solos catch the pickup before the seam and the clap after it', async () => {
	const song = compile(seam.replace('h | x... |', 'h | _ |').replace('loop A', 'pattern B from A\nh | x... |\nloop B'))
	expect(song.errors).toEqual([])
	for (const [v, time] of [
		[1, 0.188],
		[2, 0.215],
	]) {
		const onsets = []
		const [samples] = await render(song, time + 0.01, v, 0, null, null, onsets)
		expect(onsets.map((hit) => hit.pattern)).toEqual([v === 1 ? 'B' : 'A'])
		const first = samples.findIndex((x) => Math.abs(x) > 1e-6) / 44100
		expect(first).toBeGreaterThanOrEqual(time - 1 / 44100)
		expect(first).toBeLessThan(time + 0.01)
	}
})
