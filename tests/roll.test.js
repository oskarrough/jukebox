// The roll on a short screen, silently: every pitch keeps a row above the drum lanes.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { hitRoll } from '../src/roll.js'

const song = compile(readFileSync(new URL('../music/midnight-octet.song', import.meta.url), 'utf8'))
const pitched = song.loop.events.filter((e) => e.m)
const lowest = pitched.reduce((a, b) => (Math.min(...b.m) < Math.min(...a.m) ? b : a))
const hit = song.loop.events.find((e) => song.voices[e.v].drum)

// Every row of a roll `H` tall, under the pointer where `e` starts.
function column(H, e) {
	const canvas = { clientWidth: 700, clientHeight: H }
	const at = song.intro.dur + e.t
	return Array.from({ length: H }, (_, y) => hitRoll(canvas, song, at, 700 * 0.22 + 2, y))
}

for (const H of [96, 120, 160, 200, 280])
	test(`on a roll ${H}px tall the song's lowest note is clicked above the drum lanes, and finds its place in the score`, () => {
		const rows = column(H, lowest)
		const on = rows.filter((r) => r.event === lowest)
		expect(on.length).toBeGreaterThan(0)
		for (const r of on) {
			expect(r.lane).toBeNull()
			expect(r.section).toBe(song.loop.sections[lowest.s])
			expect(r.section.where[song.voices[lowest.v].name][lowest.b]).toBeDefined()
		}
		// Every drum voice has a lane, none of them over a pitch.
		const lanes = new Set(rows.flatMap((r) => (r.lane == null ? [] : [r.lane])))
		expect(lanes.size).toBe(song.voices.filter((v) => v.drum).length)
		expect(rows.some((r) => r.lane != null && r.m != null)).toBe(false)
		expect(column(H, hit).some((r) => r.event === hit && r.lane === hit.v)).toBe(true)
	})
