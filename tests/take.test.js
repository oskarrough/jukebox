// Your take on the roll, silently: what the surface played shows over the song, and a click finds it.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { hitRoll } from '../src/roll.js'
import { createTake, yours } from '../src/track/take.js'

const song = compile(readFileSync(new URL('../music/midnight-octet.song', import.meta.url), 'utf8'))
const canvas = { clientWidth: 700, clientHeight: 200 }
const vibes = { name: 'your_vibes', inst: 'vibes', drum: false }
const note = (t, more) => ({ surface: 'swarm', event: { t, d: 0.3, vel: 0.8, m: [62] }, ...more })
// The pointer over pitch `m` at `t` seconds, on a roll drawn at `at`.
function over(at, t, m, take = yours.take) {
	const x = 700 * 0.22 + (t - at) * (700 / 7)
	const probe = hitRoll(canvas, song, at, x, 100, undefined, take)
	for (let y = 20; y < 200; y++) {
		const hit = hitRoll(canvas, song, at, x + 2, y, undefined, take)
		if (hit.yours || Math.abs((hit.m ?? -99) - m - 0.5) < 0.5) return hit
	}
	return probe
}

test('a note you played is on the roll where you played it, and picking it finds what made it', () => {
	const take = createTake()
	const mine = note(1)
	take.add(mine, vibes)
	take.show(song.voices.length, true)
	expect(yours.take.events[0].v).toBe(song.voices.length)
	expect(over(1.2, 1, 62).yours).toBe(mine)
	// A turn of the loop later it isn't ahead of the playhead: you haven't played it there.
	expect(over(song.intro.dur + song.loop.dur + 0.5, song.intro.dur + song.loop.dur + 1, 62).yours).toBeUndefined()
})

test('the roll drops stale lanes as soon as the song or passage changes, even before Surface resets the take', () => {
	let page = { song: 'midnight-octet', passage: '', text: 'first draft' }
	const take = createTake(() => page.song === 'midnight-octet' && page.passage === '')
	const mine = note(1)
	take.add(mine, vibes)
	take.show(song.voices.length, false)
	const captured = yours.take
	page = { ...page, text: 'edited' }
	expect(yours.take).toBe(captured)
	page.passage = 'groove'
	expect(yours.take).toBeNull()
	page = { ...page, song: 'nocturne-in-g-minor', passage: '' }
	expect(yours.take).toBeNull()
	take.reset()
	expect(captured.events[0].source).toBe(mine)
})

test('stopped, the take shows at its place in the loop wherever that is on screen', () => {
	const take = createTake()
	const mine = note(song.intro.dur + song.loop.dur + 1)
	take.add(mine, vibes)
	take.show(song.voices.length, false)
	expect(over(song.intro.dur + 0.5, song.intro.dur + 1, 62).yours).toBe(mine)
})

test('the song’s own notes are still found, with their section, under a take', () => {
	const take = createTake()
	take.add(note(1, { surface: 'drums', row: 0, event: { t: 1, vel: 0.8 } }), null)
	take.show(song.voices.length, true)
	const e = song.loop.events.find((e) => e.m?.[0] > 48 && e.m[0] < 70)
	const hit = over(song.intro.dur + e.t, song.intro.dur + e.t, e.m[0])
	expect(hit.event?.m).toContain(e.m[0])
	expect(hit.section).toBe(song.loop.sections[hit.event.s])
	// A drum row of yours is a lane of its own, and never one the song can be drawn in.
	expect(yours.take.voices).toEqual([{ name: 'your row 1', drum: true, row: 0 }])
	expect(hitRoll(canvas, song, 1, 700 * 0.22 + 300, 195, undefined, yours.take).lane).toBeNull()
})

test('a note stays until the music comes round to it again; the intro’s and a new take’s don’t', () => {
	const take = createTake()
	const t = song.intro.dur + 1
	take.add(note(t), vibes)
	expect(take.trim(t + song.loop.dur - 0.1, song)).toBe(false)
	expect(take.trim(t + song.loop.dur, song)).toBe(true)
	take.show(song.voices.length, true)
	expect(yours.take).toBeNull()
	take.add(note(1), vibes)
	take.reset()
	take.show(song.voices.length, true)
	expect(yours.take).toBeNull()
})

test('two tracks on the same row or sound keep separate lanes and point back to the right drawing', () => {
	const take = createTake()
	const tracks = [{ name: 'Beat' }, { name: 'Tune' }]
	const kick = { name: 'kick', drum: true }
	for (const track of tracks) {
		take.add(note(1, { track, surface: 'drums', row: 0, event: { t: 1, vel: 0.8 } }), kick)
		take.add(note(2, { track }), vibes)
	}
	take.show(song.voices.length, true)
	const { voices, events } = yours.take
	expect(voices).toHaveLength(4)
	expect(new Set(events.map((e) => e.v)).size).toBe(4)
	for (const [i, event] of events.entries()) expect(event.source.track).toBe(tracks[Math.floor(i / 2)])
	take.reset()
	take.show(song.voices.length, false)
	expect(yours.take).toBeNull()
})
