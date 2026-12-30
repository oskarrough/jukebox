import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { DISABLED_SOUNDS } from '../src/instruments.js'
import { drawing } from '../src/ui/surface-draft.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE, whyNotLoaded } from '../src/play/backings.js'
import { createTrack } from '../src/track/instrument.js'
import { recover } from '../src/track/recovery.js'
import { defaultSound } from '../src/track/surfaces.js'

const audio = new OfflineAudioContext(1, 1, 44100)
const load = (file) => loadBacking(readFileSync(`music/${file}.song`, 'utf8'), WHOLE)
function setup(on) {
	const { song, sections, swing } = on
	const clock = { ...drawingTime(sections[0]), startTime: 0.1, playing: true, now: () => 0, pos: () => 0 }
	const notes = []
	const playNote = (n) => notes.push(n.track.note(n, song.key, clock.startTime))
	const make = (name, id) => createTrack(name, id, { audio, clock, swing, playNote })
	let saved
	const store = drawing('demo', { localStorage: { getItem: () => saved, setItem: (_, value) => (saved = value) } })
	const open = () => recover(store, make, song.voices[0])
	return { clock, notes, open, store }
}

test('every listed demo opens with its own sound and plays each written step into the next loop, including swing', () => {
	for (const file of readdirSync('music').filter((name) => name.endsWith('.song'))) {
		const on = load(file.slice(0, -5))
		if (on.song.game !== 'demo') continue
		expect([file, whyNotLoaded(on, WHOLE)]).toEqual([file, null])
		const { clock, notes, open, store } = setup(on)
		const { editing } = open()
		const { beats, steps, tempo } = on.sections[0]
		const bar = beats * steps
		expect(editing.active.id).toBe('steps')
		expect(editing.active.surface.state.s).toHaveLength(bar)
		expect(store.draft).toBeNull()
		const { inst } = on.song.voices[0]
		const sound = DISABLED_SOUNDS.has(inst) ? defaultSound('steps') : inst
		for (let k = 0; k < bar; k++) editing.active.surface.state.s[k] = [5, 1, 6, 9]
		for (let t = 0; t <= clock.ticks; t++) stepDrawing(clock, t, editing.active)
		expect(notes).toHaveLength(4 * bar + 1)
		for (const [i, n] of notes.entries()) {
			expect(n.inst).toBe(sound)
			expect(n.step).toBe(i % bar)
			expect(n.event.t).toBeCloseTo(((i + (i % 2) * on.swing) * 60) / tempo / steps, 9)
		}
		expect(notes.at(-1).event.t).toBeCloseTo(on.song.loop.dur, 9)
	}
})

test('Marimba groups three plus two; all meter pages survive a change of sound and a reload', () => {
	const { clock, open } = setup(load('marimba'))
	const { editing, remember } = open()
	const { surfaces } = editing
	const grids = ['marimba', 'cello', 'organ', 'choir', 'guitar', 'rhodes']
	const change = (name) => Object.assign(clock, drawingTime(load(name).sections[0]))
	const sheets = ['steps', 'drums', 'bass', 'strum'].map((id) => surfaces[id])
	for (const name of grids) {
		change(name)
		for (const sheet of sheets) sheet.example()
		const { s } = surfaces.steps.surface.state
		if (name === 'marimba') expect(s.map((st) => st && st[2])).toEqual([8, 0, 5, 0, 5, 0, 8, 0, 5, 0])
		if (name === 'organ') s[0][0] = 13 // twelve cells, but not the waltz page
	}
	editing.instrument = editing.instrument.change({ sound: { inst: 'flute' } })
	remember(true)
	const restored = open().editing
	expect(restored.instrument.sound().inst).toBe('flute')
	for (const name of grids) {
		change(name)
		for (const sheet of sheets) expect(restored.surfaces[sheet.id].surface.state).toEqual(sheet.surface.state)
	}
})
