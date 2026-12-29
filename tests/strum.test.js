// Strum in Flip, silently: tunings from a song's chord row, and hooks that only write notes down.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import strum from '../jam/src/instruments/strum.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { val } from '../jam/src/instruments/lib/util.js'
import { CHORDS, compile, parseChord } from '../src/score.js'
import { stringsFor, strumStrings } from '../tools/strum.js'
import { createSurfaces, strumsOf } from '../tools/surfaces.js'

const DUR = 0.15625
const START = 0.1
const octet = compile(readFileSync('music/midnight-octet.song', 'utf8'), 'groove').loop.sections[0]
const pcs = (midi) => new Set(midi.map((m) => m % 12))

test('every chord gets six rising strings carrying all its tones and nothing else', () => {
	for (const kind of Object.keys(CHORDS))
		for (const sym of ['C', 'F#', 'Bb'].map((root) => root + kind)) {
			const midi = stringsFor(sym)
			const { root, ivs } = parseChord(sym)
			expect(midi.length).toBe(6)
			expect(midi).toEqual([...new Set(midi)].sort((a, b) => a - b))
			expect(pcs(midi)).toEqual(new Set(ivs.map((iv) => (root + iv) % 12)))
			expect(midi[0]).toBeGreaterThanOrEqual(43)
			expect(midi[5]).toBeLessThanOrEqual(85)
		}
	// a slash chord keeps its bass underneath and its 13th on top of the 7th
	const slash = stringsFor('C13/F')
	expect(slash[0] % 12).toBe(5)
	for (const pc of [0, 4, 10, 2, 9]) expect(pcs(slash)).toContain(pc)
})

test("the strings follow the section's chord row, the half bar included", () => {
	const at = strumStrings([octet])
	expect([0, 16, 32, 48, 56, 64].map((s) => at(s).chord)).toEqual(['Dm9', 'Gm9', 'C13', 'Fmaj9', 'A7b9', 'Dm9'])
	expect([0, 15, 48, 56].map((s) => at(s).left)).toEqual([16, 1, 8, 8])
	// A7b9 has its C# and Bb and no B natural; C13 keeps the A
	expect(pcs(at(56).midi)).toEqual(new Set([9, 1, 4, 7, 10]))
	expect(pcs(at(32).midi)).toContain(9)
})

test('rests are silent, and a chord held over the loop seam keeps ringing', () => {
	const song = 'title t\ntempo 96\nbeats 4\nsteps 4\nvoice v vibes\npattern a\nchords | C . | F | . | C |\n'
	const at = strumStrings(compile(song, 'a').loop.sections)
	expect(at(8)).toBeNull()
	expect(at(40)).toBeNull()
	expect(at(0).left).toBe(8)
	expect(at(48).left).toBe(24)
})

function setup(hooks) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { bpm: 96, steps: 64, stepDur: DUR, startTime: START, playing: true, now: () => START + 50.5 * DUR, pos: () => 50.5 }
	const params = Object.fromEntries(Object.entries(strum.params).map(([k, spec]) => [k, val(spec)]))
	return { audio, surface: strum.create({ audio, clock, params, out: audio.destination, ...hooks }) }
}

test('scheduled notes say where they came from and stop at the change', () => {
	const played = []
	const previewed = []
	const { surface } = setup({
		strings: strumStrings([octet]),
		playNote: (n) => played.push(n),
		previewNote: (n) => previewed.push(n),
	})
	surface.setState({
		hits: [
			[55, 0, 1],
			[55, 1, 0.5],
			[56, 4, 0.8, 1],
		],
	})
	for (let i = 55; i <= 56; i++) surface.step(i, START + i * DUR, DUR)
	const [a, b, c] = played
	const at = strumStrings([octet])
	expect(a).toMatchObject({ midi: at(55).midi[0], chord: 'Fmaj9', string: 0, slot: 55, step: 55, steel: false, velocity: 0.6 })
	expect(a.duration).toBeCloseTo(DUR)
	expect(b.time).toBeCloseTo(a.time + 0.011)
	expect(b.time + b.duration).toBeCloseTo(START + 56 * DUR)
	expect(c).toMatchObject({ midi: at(56).midi[4], chord: 'A7b9', steel: true })
	expect(previewed).toEqual([])
})

test('a hand on the strings previews at the playhead and writes where it swiped', () => {
	const played = []
	const previewed = []
	const { surface } = setup({
		strings: strumStrings([octet]),
		playNote: (n) => played.push(n),
		previewNote: (n) => previewed.push(n),
	})
	surface.pointer({ type: 'down', x: 0.1, y: 1 / 12, w: 800, h: 400, shape: 'sheet' })
	surface.pointer({ type: 'up', x: 0.1, y: 1 / 12, w: 800, h: 400, shape: 'sheet' })
	expect(played).toEqual([])
	expect(previewed).toMatchObject([{ chord: 'Fmaj9', string: 0, slot: 6 }])
	expect(previewed[0].duration).toBeCloseTo(5.5 * DUR)
	expect(surface.state.hits).toEqual([[6, 0, 0.6]])
})

test('without hooks Strum still plucks for itself', () => {
	const plucks = []
	const { audio, surface } = setup({})
	kit(audio).voices.pluck = (_, note) => plucks.push(note)
	surface.setState({ hits: [[0, 2, 0.8]] })
	surface.step(0, START, DUR)
	// A2, the third string's root in the jam's default key
	expect(plucks).toMatchObject([{ freq: 220, time: START }])
})

test('in Flip the drawing comes round under a longer passage and follows its chords', () => {
	const song = 'title t\ntempo 96\nbeats 4\nsteps 4\nvoice v vibes\npattern a\nchords | C | F | G | C | Am | Dm | . | E7 |\n'
	const strings = strumStrings(compile(song, 'a').loop.sections)
	const played = []
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, stepDur: DUR, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const { strum: flip } = createSurfaces({ audio, clock, strings, playNote: (n) => played.push(n) })
	flip.example()
	for (let i = 0; i < 128; i++) flip.surface.step(i % 64, i * DUR, DUR)
	expect(strumsOf(flip.surface.state.hits).length).toBe(8)
	expect([...new Set(played.map((n) => n.chord))]).toEqual(['C', 'F', 'G', 'Am', 'Dm', 'E7'])
})
