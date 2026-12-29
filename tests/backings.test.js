// What Flip can play over, checked against the real songs, silently.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { AHEAD, cueAt, feed, synthFor } from '../src/player.js'
import { backings, chordAtStep, loadBacking } from '../tools/backings.js'

const dir = new URL('../music/', import.meta.url)
const texts = Object.fromEntries(
	readdirSync(dir)
		.filter((f) => f.endsWith('.song'))
		.map((f) => [f.slice(0, -5), readFileSync(new URL(f, dir), 'utf8')]),
)
const all = backings(texts)
const ready = all.flatMap(({ name, passages }) => passages.filter((p) => !p.why).map((p) => [name, p.name]))
const why = (song, passage) => all.find((s) => s.name === song).passages.find((p) => p.name === passage).why

test('every song is listed, and one that does not fit says why', () => {
	expect(all).toHaveLength(Object.keys(texts).length)
	for (const { why, passages } of all) expect(why === null).toBe(passages.some((p) => !p.why))
	expect(why('midnight-octet', 'groove')).toBeNull()
	expect(why('flagfall', 'A')).toBe('8 bars')
	expect(why('nocturne-in-g-minor', 'A')).toBe('3 beats a bar')
	expect(why('konvoi', 'A')).toBe('no key set')
	expect(why('doble-fila', 'debajo')).toBeNull()
})

test('every passage on offer fits the 64-step grid at its own tempo', () => {
	expect(ready.length).toBeGreaterThan(0)
	for (const [name, passage] of ready) {
		const { song, groove } = loadBacking(texts[name], passage)
		expect(song.errors).toEqual([])
		expect(groove.name).toBe(passage)
		expect(groove.bars * groove.beats * groove.steps).toBe(64)
		expect(song.loop.dur).toBeCloseTo((64 * 60) / groove.tempo / 4)
		expect(song.loop.events.length).toBeGreaterThan(0)
		expect(song.loop.events.every((e) => e.t < song.loop.dur)).toBe(true)
	}
})

test('a passage swings as its pattern says, or the one it builds on, or the song', () => {
	const text = `title T\nkey C\nswing 0.1\nvoice k kick\npattern A swing=0.3\nk | x... x... x... x... |\npattern B from A\npattern C\nk | x... x... x... x... |`
	expect(['A', 'B', 'C'].map((p) => loadBacking(text, p).swing)).toEqual([0.3, 0.3, 0.1])
})

test('a chord sounds only where one is written', () => {
	const { groove } = loadBacking(texts['midnight-octet'], 'groove')
	expect([0, 16, 63].map((s) => chordAtStep(groove, s).sym)).toEqual(['Dm9', 'Gm9', 'A7b9'])
	expect(chordAtStep(loadBacking(texts['same-hand'], 'A').groove, 0)).toBeUndefined()
	expect(chordAtStep({ chords: [{ step: 0, len: 4, sym: 'C' }] }, 8)).toBeUndefined()
})

test('one passage from each ready song is heard across the seam', async () => {
	for (const [name, passage] of new Map(ready.map(([n, p]) => [n, [n, p]])).values()) {
		const { song } = loadBacking(texts[name], passage)
		const audio = new OfflineAudioContext(1, 22050 * 2, 22050)
		const synth = synthFor(audio, audio.destination)
		// Join just before the seam, so the render crosses it.
		const start = 1 - song.loop.dur
		const band = { song, session: synth.session(song), start, cue: cueAt(song, 1 - start - 1) }
		feed(band, 2 + AHEAD, 0)
		expect(band.cue.offset).toBeCloseTo(song.loop.dur)
		const out = (await audio.startRendering()).getChannelData(0)
		expect(out.every(Number.isFinite)).toBe(true)
		expect(Math.max(...out.subarray(22050).map(Math.abs))).toBeGreaterThan(0.001)
	}
}, 60000)
