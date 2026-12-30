import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { drawing } from '../src/ui/surface-draft.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../src/play/backings.js'
import { createTrack } from '../src/track/instrument.js'
import { recover, snapshot } from '../src/track/recovery.js'
import { stringsFor, strumStrings } from '../src/strum/strum.js'

const waltz = 'title Waltz\nkey Gm\ntempo 100\nbeats 3\nsteps 4\nvoice g guitar\npattern A\nchords | Gm | Eb | Cm | D7 |\nloop A'
const song = (name) => readFileSync(`music/${name}.song`, 'utf8')
function setup(score = waltz) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const clock = { startTime: 0.1, playing: false, now: () => 0, pos: () => 0 }
	const notes = [],
		preview = []
	let strings
	function load(text) {
		const on = loadBacking(text, WHOLE)
		Object.assign(clock, drawingTime(on.sections[0]))
		strings = strumStrings(on.sections, on.loopAt)
		expect(clock.fits('strum')).toBe(true)
	}
	load(score)
	const make = (name, id) =>
		createTrack(name, id, { clock, audio, strings: (i) => strings(i), playNote: (n) => notes.push(n), previewNote: (n) => preview.push(n) })
	const track = make('Your track', 'strum')
	const { surface } = track.active
	function touch(k, type, y) {
		surface.pointer({ type, x: (k + 0.5) / clock.gridSteps, y, w: 960, h: 400, shape: 'sheet' })
	}
	function tap(k) {
		for (const type of ['down', 'up']) touch(k, type, 1 / 12)
	}
	function play(first, last) {
		const stride = clock.ticks / clock.gridSteps
		for (let i = first * stride; i <= last * stride; i++) stepDrawing(clock, i, track.active)
	}
	return { clock, touch, tap, play, notes, preview, track, surface, make, load }
}

test('all 48 places are exact sixteenths on the same chord in stopped preview and replay', () => {
	const { tap, play, notes, preview } = setup()
	for (let k = 0; k < 48; k++) tap(k)
	play(0, 47)
	expect(preview).toHaveLength(48)
	expect(notes).toHaveLength(48)
	for (const [k, n] of notes.entries()) {
		const chord = ['Gm', 'Eb', 'Cm', 'D7'][Math.floor(k / 12)]
		const expected = { slot: k, step: k, string: 0, chord, midi: stringsFor(chord)[0] }
		expect(n).toMatchObject(expected)
		expect(preview[k]).toMatchObject(expected)
		expect(n.time).toBeCloseTo(0.1 + k * 0.15, 10)
	}
})

test('turning a swipe at 48 writes the return at 1, each string 11 ms apart and damped at the change', () => {
	const { touch, play, notes, surface } = setup()
	surface.ink = 'steel'
	touch(47, 'down', 0)
	touch(47, 'move', 1)
	touch(47, 'move', 0)
	touch(47, 'up', 0)
	play(47, 48)
	expect(notes.map((n) => n.string)).toEqual([0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0])
	for (const [i, n] of notes.entries()) {
		const chord = i < 6 ? 'D7' : 'Gm'
		expect(n).toMatchObject({ chord, midi: stringsFor(chord)[n.string], step: i < 6 ? 47 : 0, steel: true })
		expect(n.time).toBeCloseTo(0.1 + (i < 6 ? 47 : 48) * 0.15 + (i % 6) * 0.011, 10)
		expect(n.time + n.duration).toBeCloseTo(0.1 + (i < 6 ? 48 : 60) * 0.15, 10)
	}
})

test('a 48-hit legacy strum stays in four, even when reloaded over a waltz with its own drawing', () => {
	const { tap, track, surface, load, make } = setup(song('midnight-octet'))
	let saved
	const tab = { localStorage: { getItem: () => saved, setItem: (_, s) => (saved = s), removeItem: () => (saved = null) } }
	const store = drawing('song', tab)
	const reload = () => {
		store.save([snapshot(track)], 0, true)
		return recover(store, make).editing.active.surface
	}
	for (let i = 16; i < 64; i++) tap(i)
	const four = structuredClone(surface.state)
	load(waltz)
	expect(reload().state.hits).toEqual([])
	track.active.example()
	const three = structuredClone(surface.state)
	expect([...new Set(three.hits.map((h) => h[0]))]).toEqual([0, 6, 12, 18, 24, 30, 36, 42])
	const both = reload()
	expect(both.state).toEqual(three)
	const damaged = store.draft
	damaged.tracks[0].drawings.strum.state.waltz.hits[0][0] = 48
	saved = JSON.stringify(damaged)
	expect(recover(store, make).editing.active.count()).toBe(0)
	surface.clear()
	const hidden = reload()
	load(song('midnight-octet'))
	for (const page of [both, hidden, surface]) expect(page.state).toEqual(four)
})

test('Strum follows Midnight Octet, respects the rest in The Fourth Tumbler and never guesses a Nocturne chord', () => {
	const { load, track, surface, play, notes, preview, tap } = setup(song('midnight-octet'))
	for (const k of [55, 56]) tap(k)
	play(55, 56)
	expect(notes.map((n) => n.chord)).toEqual(['Fmaj9', 'A7b9'])
	expect(notes[1].midi).toBe(stringsFor('A7b9')[0])
	load(song('the-fourth-tumbler'))
	surface.clear()
	for (let i = 0; i < 64; i++) tap(i)
	play(559, 576)
	expect(notes.slice(2).map((n) => n.chord)).toEqual(['Gm6/9', 'Dbmaj7#11'])
	load(song('nocturne-in-g-minor'))
	preview.length = 0
	tap(47)
	expect(track.active.count()).toBe(1)
	play(0, 144)
	expect(preview).toHaveLength(0)
	expect(notes).toHaveLength(4)
})
