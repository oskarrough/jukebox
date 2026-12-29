import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { surfaceDraft } from '../src/ui/surfaceDraft.js'
import { createPart, sounds } from '../tools/instrument.js'
import { recover, recoverBare, remember } from '../tools/recovery.js'

const audio = new OfflineAudioContext(1, 1, 44100)
const newPart = (name, surface) =>
	createPart(name, surface, {
		audio,
		clock: { steps: 64 },
		swing: 0.23,
		playNote() {
			throw new Error('Recovery should be silent')
		},
	})
const sound = (name) => sounds.find((v) => v.inst === name)
function tab() {
	const data = new Map()
	return {
		sessionStorage: {
			getItem: (key) => data.get(key),
			setItem: (key, value) => data.set(key, value),
			removeItem: (key) => data.delete(key),
		},
	}
}

test('reload restores both parts, including hidden drawings, sound defaults versus explicit picks and independent faders', () => {
	const here = tab()
	const one = newPart('Part 1', 'drums')
	const two = newPart('Part 2', 'steps')
	for (const part of [one, two]) for (const sheet of Object.values(part.surfaces)) sheet.example()
	one.instrument = one.instrument.change({ row: 1, sound: sound('cello') }).change({ row: 2, sound: sound('vibes') })
	one.surfaces.swarm.params.seed = 17
	one.surfaces.swarm.surface.state.flies = [[1, 2.1, 3.8]]
	one.surfaces.steps.params.swing = 0.11
	one.muted = true
	two.level = 0.34
	two.surfaces.steps.params.octave = 1
	two.surfaces.steps.surface.state.s[0] = [11, 7, 9, 3]
	one.gesture = { action: 'not the drawing' }
	one.hand = { session: { part: one } }
	remember('a', [one, two], two, here)
	const draft = surfaceDraft('a', here)
	expect(JSON.stringify(draft)).not.toContain('not the drawing')
	// Twenty-two example drawings, including Tide’s 256 points each, fit in a quarter of the tab limit.
	expect(JSON.stringify(draft).length).toBeLessThan(8192)
	const { mine, editing } = recover(draft, newPart)
	expect(editing).toBe(mine[1])
	expect(mine.map((p) => p.active.id)).toEqual(['drums', 'steps'])
	expect(mine[0].instrument.row).toBe(2)
	expect(mine[0].instrument.rows.map((s) => s.inst)).toEqual(['kick', 'cello', 'vibes'])
	expect(mine[0].instrument.change({ surface: 'strum' }).sound()).toBe(sound('vibes'))
	expect(mine[1].instrument.change({ surface: 'strum' }).sound()).toBe(sound('guitar'))
	for (const [i, old] of [one, two].entries()) {
		const part = mine[i]
		expect(part.level).toBe(old.level)
		expect(part.muted).toBe(old.muted)
		for (const [id, sheet] of Object.entries(old.surfaces)) {
			expect(part.surfaces[id].params).toEqual(sheet.params)
			expect(part.surfaces[id].surface.state).toEqual(sheet.surface.state)
		}
	}
	editing.active.surface.clear()
	expect(two.active.surface.state.s[0]).toEqual([11, 7, 9, 3])
})

test('only drawn parts follow the song in this tab, and a cleared surface never comes back', () => {
	const here = tab()
	const one = newPart('Part 1', 'drums')
	const two = newPart('Part 2', 'steps')
	const save = (song) => remember(song, [one, two], two, here)
	save('a')
	expect(surfaceDraft('a', here)).toBeNull()
	one.active.example()
	one.surfaces.strum.example()
	save('a')
	expect(surfaceDraft('a', here).parts).toHaveLength(1)
	expect(surfaceDraft('a', tab())).toBeNull()
	expect(surfaceDraft('b', here)).toBeNull()
	one.active.surface.clear()
	save('b')
	expect(surfaceDraft('a', here)).toBeNull()
	const { editing } = recover(surfaceDraft('b', here), newPart)
	expect(editing.active.surface.state.hits.some(Boolean)).toBe(false)
	expect(editing.surfaces.strum.surface.state.hits.length).toBeGreaterThan(0)
	one.surfaces.strum.surface.clear()
	save('b')
	expect(surfaceDraft('b', here)).toBeNull()
})

test('a broken drawing cannot break the other part; unknown sounds and malformed levels are not played', () => {
	const here = tab()
	const one = newPart('Part 1', 'drums')
	const two = newPart('Part 2', 'steps')
	one.active.example()
	two.active.example()
	remember('a', [one, two], one, here)
	for (const corrupt of [
		(p) => delete p.drawings.strum,
		(p) => p.drawings.contour.state.ys.pop(),
		(p) => (p.drawings.contour.state.ys[0] = 1.01),
		(p) => p.drawings.embers.state.sparks.push({ s: 0, x: 0.5, y: 0.25, born: 1, id: 1 }),
		(p) => (p.drawings.gears.state.gears[0].k = 17),
		(p) => (p.drawings.tide.state.tide = 'broken'),
		(p) => (p.drawings.bass.state.len = 0),
		(p) => (p.drawings.bell.state.marbles = 'NaN,1,1,0'),
		(p) => p.drawings.orbits.state.planets.push({ r: 0.5, a: 1e30, m: 0.5 }),
		(p) => p.drawings.swarm.state.wires.push(null),
		(p) => (p.drawings.steps.state.s[0] = [1]),
		(p) => (p.drawings.drums.state.vel = null),
		(p) => (p.sound = 'unknown'),
		(p) => p.rows.pop(),
		(p) => (p.surface = 'constructor'),
		(p) => (p.level = 3),
	]) {
		const draft = surfaceDraft('a', here)
		corrupt(draft.parts[0])
		draft.parts[1].drawings.steps.params.swing = 'not a number'
		const { mine, editing } = recover(draft, newPart)
		expect(mine).toHaveLength(1)
		expect(editing.active.id).toBe('steps')
		expect(editing.active.params.swing).toBe(0.23)
	}
})

test('unavailable storage, invalid JSON, a future version or failed write leave the player usable', () => {
	const one = newPart('Your part', 'drums')
	one.active.example()
	const blocked = {
		get sessionStorage() {
			throw new Error('denied')
		},
	}
	remember('a', [one], one, blocked)
	expect(surfaceDraft('a', blocked)).toBeNull()
	const here = tab()
	for (const bad of ['{', 'null', '{"song":"a","v":2,"parts":[{}]}']) {
		here.sessionStorage.setItem('jukebox:surface', bad)
		expect(surfaceDraft('a', here)).toBeNull()
	}
	remember('a', [one], one, here)
	here.sessionStorage.setItem = () => {
		throw new Error('quota')
	}
	remember('a', [one], one, here)
	expect(surfaceDraft('a', here)).toBeNull()
})

test('earlier four-sheet drafts start with the new drawings empty', () => {
	const here = tab()
	const part = newPart('Your part', 'steps')
	part.active.example()
	remember('a', [part], part, here)
	const draft = surfaceDraft('a', here)
	const { swarm, steps, drums, strum } = draft.parts[0].drawings
	draft.parts[0].drawings = { swarm, steps, drums, strum }
	const { editing } = recover(draft, newPart)
	expect(editing.active.id).toBe('steps')
	expect(editing.active.count()).toBe(4)
	for (const sheet of Object.values(editing.surfaces)) if (sheet !== editing.active) expect(sheet.count()).toBe(0)
})

test('a hidden fire resumes with each spark’s own age and number', () => {
	const here = tab()
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: true }
	const notes = []
	const make = (name, id) => createPart(name, id, { audio, clock, playNote: (n) => notes.push(n) })
	const part = make('Your part', 'embers')
	const fire = part.active.surface
	fire.setState({
		sparks: [
			{ s: 0, x: 0.6, y: 0.3, born: -2, id: 4 },
			{ s: 0, x: 0.3, y: 0.2, born: -1, id: 7 },
		],
	})
	part.setControl('embers.life', 3)
	for (const i of [9, 10]) fire.step(0, 8 * i)
	part.instrument = part.instrument.change({ surface: 'bass' })
	remember('a', [part], part, here)
	const { editing } = recover(surfaceDraft('a', here), make)
	const restored = editing.surfaces.embers.surface
	expect(restored.snapshot().sparks.map((s) => s.born)).toEqual([-3, -2])
	notes.length = 0
	for (const i of [0, 1, 2]) restored.step(0, i * 8)
	expect(notes.map((n) => [n.ember, n.time])).toEqual([
		[4, 0],
		[7, 0],
		[7, 8],
	])
	remember('a', [editing], editing, here)
	expect(surfaceDraft('a', here)).toBeNull()
})

// Every tab of a browser shares this one.
function browser() {
	const data = new Map()
	const localStorage = {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => data.set(key, value),
		removeItem: (key) => data.delete(key),
	}
	return { data, localStorage, key: 'jukebox:bare-surface' }
}

test('the bare instrument opens as you left it, controls out of use and hidden drawings too, drawn on or not', () => {
	const here = browser()
	const first = recoverBare(newPart, here)
	const part = first.editing
	expect(part.active.id).toBe('strum')
	first.remember(true)
	first.remember(false)
	expect(here.data.size).toBe(0)
	part.setControl('guitar.pick', 'steel')
	part.instrument = part.instrument.change({ surface: 'contour', sound: sound('flute') })
	part.setControl('flute.breath', 'swell')
	part.setControl('contour.octave', -1)
	part.instrument = part.instrument.change({ surface: 'drums', row: 2 }).change({ sound: sound('cello') })
	first.remember(true)
	const blank = recoverBare(newPart, here).editing
	expect(blank.active.id).toBe('drums')
	expect(blank.instrument.rows.map((v) => v.inst)).toEqual(part.instrument.rows.map((v) => v.inst))
	expect(blank.tones).toEqual({ trumpet: { breath: 'normal' }, flute: { breath: 'swell' }, guitar: { pick: 'steel' } })
	expect(blank.surfaces.contour.params.octave).toBe(-1)
	for (const sheet of Object.values(part.surfaces)) sheet.example()
	first.remember(true)
	const drawn = recoverBare(newPart, here).editing
	for (const [id, sheet] of Object.entries(part.surfaces)) expect(drawn.surfaces[id].count()).toBe(sheet.count())
	for (const sheet of Object.values(part.surfaces)) sheet.surface.clear()
	first.remember(true)
	const cleared = recoverBare(newPart, here).editing
	for (const sheet of Object.values(cleared.surfaces)) expect(sheet.count()).toBe(0)
	expect(cleared.active.id).toBe('drums')
})

test('an idle tab never replaces a newer edit, and its own next edit wins', () => {
	const here = browser()
	const one = recoverBare(newPart, here)
	one.editing.surfaces.embers.example()
	one.remember(true)
	const two = recoverBare(newPart, here)
	two.editing.surfaces.drums.example()
	two.remember(true)
	const newer = here.data.get(here.key)
	one.remember(true)
	one.editing.surfaces.embers.surface.clear()
	one.remember(false)
	expect(here.data.get(here.key)).toBe(newer)
	one.remember(true)
	expect(here.data.get(here.key)).not.toBe(newer)
})

test('stale or blocked storage starts the bare instrument afresh, and only an edit replaces it', () => {
	for (const bad of ['{', '{"v":2,"song":null,"tracks":[{}]}', '{"v":1,"song":null,"tracks":[{"surface":"gone"}]}']) {
		const here = browser()
		here.data.set(here.key, bad)
		const { editing, remember } = recoverBare(newPart, here)
		expect(editing.active.id).toBe('strum')
		remember(false)
		expect(here.data.get(here.key)).toBe(bad)
	}
	const blocked = {
		get localStorage() {
			throw new Error('denied')
		},
	}
	const { editing, remember } = recoverBare(newPart, blocked)
	editing.active.example()
	remember(true)
	const full = browser()
	const kept = recoverBare(newPart, full)
	kept.editing.active.example()
	kept.remember(true)
	full.localStorage.setItem = () => {
		throw new Error('quota')
	}
	kept.editing.active.surface.clear()
	kept.remember(true)
	expect(full.data.size).toBe(0)
})
