// A real track on the player's clock. Only the two ways out to its synth are spies.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { HELD } from '../src/synth.js'
import { compile, CHORDS, parseKey } from '../src/score.js'
import { stringsFor, strumStrings } from '../src/strum/strum.js'
import { bloomChord, createTrack, sounds } from '../src/track/instrument.js'
import { drawing } from '../src/ui/surface-draft.js'
import { recover } from '../src/track/recovery.js'
import { madeBy } from '../src/track/surfaces.js'

function setup(id) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { steps: 64, stepDur: 0.125, bpm: 120, startTime: 0, playing: false, now: () => 0, pos: () => 0 }
	const kept = [],
		held = [],
		preview = []
	const make = (name, surface) =>
		createTrack(name, surface, {
			audio,
			clock,
			holdNote(n, i) {
				const note = { start: n, voice: sounds[i].inst, changes: [], ends: [] }
				held.push(note)
				return { set: (value, time) => note.changes.push({ ...value, time }), end: (t) => note.ends.push(t) }
			},
			playNote: (n) => kept.push(n.track.note(n, { pc: 2, minor: true })),
			previewNote: (n) => preview.push(n),
		})
	const track = make('First', id)
	function select(inst, surface = id) {
		track.active.surface.pause?.()
		track.instrument = track.instrument.change({ surface, sound: { inst } })
	}
	function play(steps = 64) {
		clock.playing = true
		for (let i = 0; i < steps; i++) track.active.surface.step(i, i * clock.stepDur, clock.stepDur)
	}
	const point = (type, x, y) => track.active.surface.pointer({ type, x, y, w: 640, h: 320, shape: 'sheet' })
	return { track, held, kept, preview, select, play, point, make }
}

test('Drift: the pressed stone bends on the chosen channel, never as made-up notes in Keep', () => {
	const { track, held, kept, select, point, play } = setup('drift')
	expect(track.instrument.sound().inst).toBe('strings')
	point('down', 0.2, 0.7)
	point('move', 0.8, 0.1)
	point('up', 0.8, 0.1)
	expect(held).toHaveLength(1)
	expect(held[0].changes[0].midi).toBeGreaterThan(held[0].start.midi)
	expect(held[0].ends).toEqual([0])
	for (const inst of HELD) {
		select(inst)
		play()
		expect(held.at(-1).voice).toBe(inst)
		expect(held.at(-1).changes.some((n) => 'level' in n)).toBe(true)
	}
	expect(held).toHaveLength(1 + HELD.length)
	track.active.surface.clear()
	expect(held.every((n) => n.ends.length === 1)).toBe(true)
	expect(kept).toEqual([])
})

test('Drift: the same stones play and keep actual strikes, not holds, with the original sound and source', () => {
	const { track, kept, held, select, play } = setup('drift')
	track.active.example()
	const stones = structuredClone(track.active.surface.state.stones)
	select('piano')
	play()
	expect(kept.length).toBeGreaterThan(0)
	expect(held).toEqual([])
	select('strings')
	play(1)
	expect(held).toHaveLength(stones.length)
	expect(track.active.surface.state.stones).toEqual(stones)
	for (const n of kept) {
		expect(n.inst).toBe('piano')
		expect(n.event.m).toEqual([n.midi])
		expect(n.event.d).toBeGreaterThan(0)
		expect(madeBy(n).full).toMatch(/Stone \d+% across/)
	}
})

test('Drift: opening a draft restores the stone and sound silently; a broken coordinate does not load', () => {
	const { make, held, kept, preview } = setup('drift')
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, s) => (saved = s) } }
	const setupA = recover(drawing('song', tab), make)
	const a = setupA.editing
	a.instrument = a.instrument.change({ surface: 'drift', sound: { inst: 'strings' } })
	a.active.example()
	setupA.remember(true, a)
	const b = recover(drawing('song', tab), make).editing
	expect(b.active.id).toBe('drift')
	expect(b.active.surface.state).toEqual(a.active.surface.state)
	expect(b.instrument.chosen.inst).toBe('strings')
	expect([...held, ...kept, ...preview]).toEqual([])
	const broken = JSON.parse(saved)
	broken.tracks[0].drawings.drift.state.stones[0].x = 2
	saved = JSON.stringify(broken)
	expect(recover(drawing('song', tab), make).editing.active.id).toBe('strum')
})

test('Drift: drums use position for time and have no pitch controls', () => {
	const { track, kept, held, select, play } = setup('drift')
	select('kick')
	track.active.surface.setState({
		stones: [
			{ x: 0.25, y: 0.3 },
			{ x: 0.25, y: 0.7 },
			{ x: 0.75, y: 0.4 },
		],
	})
	play()
	expect(track.controls()).toEqual([])
	expect(held).toEqual([])
	expect(kept.map((n) => n.step)).toEqual([16, 48])
	expect(kept[0].event.vel).toBeGreaterThan(kept[1].event.vel)
	expect(kept.every((n) => n.inst === 'kick' && !n.event.m)).toBe(true)
})

test('Bloom: colour comes from the actual chord, including a half-bar change', () => {
	const key = parseKey('Dm')
	const chords = 'chords | Dm9 | Gm9 | C13 | Fmaj9 A7b9 |'
	const at = strumStrings(compile(`key Dm\npattern A\n${chords}\nloop A`).loop.sections)
	const chord = (i) => bloomChord(at(i), key)
	expect(chord(0)).toEqual({ chord: 'Dm9', tones: [50, 53, 57, 60, 64] })
	expect(chord(32).tones).toEqual([60, 64, 67, 70, 74])
	expect(chord(48).tones).toEqual([53, 57, 60, 64, 67])
	expect(chord(56).tones).toEqual([57, 61, 64, 67, 70])
	expect(chord(64)).toEqual(chord(0))
	expect(bloomChord(null, key)).toBeNull()
	expect(bloomChord({ chord: 'Dm/A', midi: stringsFor('Dm/A') }, key).tones).toEqual(chord(0).tones)
	for (const kind of Object.keys(CHORDS)) {
		const chord = 'F#' + kind
		expect(bloomChord({ chord, midi: stringsFor(chord) }, key).tones.every(Number.isFinite)).toBe(true)
	}
})

test('Bloom: re-read one line as bends, piano chords, then single hits, never writing held events into the take', () => {
	const { track, held, kept, select, play } = setup('bloom')
	track.active.surface.setState({ ys: Array(64).fill(0.1) })
	play(18)
	expect(held).toHaveLength(7)
	expect(held.every((n) => n.voice === 'strings' && n.changes.some((c) => 'midi' in c))).toBe(true)
	expect(kept).toEqual([])
	select('piano')
	play(18)
	expect(held.every((n) => n.ends.length === 1)).toBe(true)
	expect(kept).toHaveLength(14)
	expect(kept.map((n) => n.step)).toEqual([...Array(7).fill(0), ...Array(7).fill(16)])
	expect(madeBy(kept[7]).full).toContain('Bloom')
	select('kick')
	play(18)
	expect(kept.slice(14).map((n) => n.step)).toEqual([0, 16])
	expect(kept[14].event.m).toBeUndefined()
})
