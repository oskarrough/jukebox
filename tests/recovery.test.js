import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { drawing, moveDrawing } from '../src/ui/surface-draft.js'
import { createTrack, sounds } from '../src/track/instrument.js'
import { recover, snapshot } from '../src/track/recovery.js'

const audio = new OfflineAudioContext(1, 1, 44100)
const newTrack = (name, surface) =>
	createTrack(name, surface, {
		audio,
		clock: { steps: 64 },
		swing: 0.23,
		playNote() {
			throw new Error('Recovery should be silent')
		},
	})
const sound = (name) => sounds.find((v) => v.inst === name)
function browser() {
	const data = new Map()
	const localStorage = {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => data.set(key, value),
		removeItem: (key) => data.delete(key),
	}
	return {
		data,
		localStorage,
		get key() {
			return data.keys().next().value
		},
	}
}
const open = (here, song = 'a') => recover(drawing(song, here), newTrack)

test('reload restores both tracks, including hidden drawings, sound defaults versus explicit picks and independent faders', () => {
	const here = browser()
	const one = newTrack('Track 1', 'drums')
	const two = newTrack('Track 2', 'steps')
	for (const track of [one, two]) for (const sheet of Object.values(track.surfaces)) sheet.example()
	one.instrument = one.instrument.change({ row: 1, sound: sound('cello') }).change({ row: 2, sound: sound('vibes') })
	one.surfaces.swarm.params.seed = 17
	one.surfaces.swarm.surface.state.flies = [[1, 2.1, 3.8]]
	one.surfaces.steps.params.swing = 0.11
	one.muted = true
	two.level = 0.34
	two.surfaces.steps.params.octave = 1
	two.surfaces.steps.surface.state.s[0] = [11, 7, 9, 3]
	one.gesture = { action: 'not the drawing' }
	one.hand = { session: { track: one } }
	drawing('a', here).save([snapshot(one), snapshot(two)], 1, true)
	const draft = drawing('a', here).draft
	expect(JSON.stringify(draft)).not.toContain('not the drawing')
	// Thirty example drawings, including Scribble’s two 96-point phrases, fit in one track’s budget.
	expect(JSON.stringify(draft).length).toBeLessThan(16384)
	const { mine, editing } = open(here)
	expect(editing).toBe(mine[1])
	expect(mine.map((p) => p.active.id)).toEqual(['drums', 'steps'])
	expect(mine[0].instrument.row).toBe(2)
	expect(mine[0].instrument.rows.map((s) => s.inst)).toEqual(['kick', 'cello', 'vibes'])
	expect(mine[0].instrument.change({ surface: 'strum' }).sound()).toBe(sound('vibes'))
	expect(mine[1].instrument.change({ surface: 'strum' }).sound()).toBe(sound('guitar'))
	for (const [i, old] of [one, two].entries()) {
		const track = mine[i]
		expect(track.level).toBe(old.level)
		expect(track.muted).toBe(old.muted)
		for (const [id, sheet] of Object.entries(old.surfaces)) {
			expect(track.surfaces[id].params).toEqual(sheet.params)
			expect(track.surfaces[id].surface.state).toEqual(sheet.surface.state)
		}
	}
	editing.active.surface.clear()
	expect(two.active.surface.state.s[0]).toEqual([11, 7, 9, 3])
})

test("each song keeps its own drawings, settings and selection; clearing one doesn't touch the other", () => {
	const here = browser()
	const a = open(here)
	const [one, two] = a.mine
	one.active.example()
	one.surfaces.drums.example()
	two.instrument = two.instrument.change({ sound: sound('flute') })
	a.remember(true, two)
	const b = open(here, 'b')
	expect(b.mine.map((t) => t.active.count())).toEqual([0, 0])
	expect(b.mine[1].instrument.chosen).toBeNull()
	b.mine[1].active.example()
	b.remember(true, b.mine[1])
	const back = open(here)
	expect(back.editing.instrument.chosen).toBe(sound('flute'))
	expect(back.mine[0].active.count()).toBe(one.active.count())
	expect(back.editing.active.count()).toBe(0)
	back.mine[0].active.surface.clear()
	back.remember(true, back.mine[0])
	const again = open(here).editing
	expect(again.active.count()).toBe(0)
	expect(again.surfaces.drums.count()).toBeGreaterThan(0)
	expect(open(here, 'b').editing.active.count()).toBeGreaterThan(0)
})

test('a broken drawing cannot break the other track; unknown sounds and malformed levels are not played', () => {
	const here = browser()
	const one = newTrack('Track 1', 'drums')
	const two = newTrack('Track 2', 'steps')
	one.active.example()
	two.active.example()
	drawing('a', here).save([snapshot(one), snapshot(two)], 0, true)
	const raw = here.data.get(here.key)
	for (const corrupt of [
		(p) => delete p.drawings.strum,
		(p) => p.drawings.drift.state.stones.push(...Array(6).fill({ x: 0.1, y: 0.2 })),
		(p) => (p.drawings.scribble.state.pts = '!'.repeat(16)),
		(p) => (p.drawings.scribble.state.pts = 'A'.repeat(6416)),
		(p) => p.drawings.sweep.state.auto.pop(),
		(p) => (p.drawings.sweep.state.auto[0] = [0.5, 2]),
		(p) => p.drawings.bloom.state.ys.pop(),
		(p) => (p.drawings.bloom.state.fs[0] = 0.2),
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
		const draft = JSON.parse(raw)
		corrupt(draft.tracks[0])
		draft.tracks[1].drawings.steps.params.swing = 'not a number'
		here.data.set(here.key, JSON.stringify(draft))
		const { mine, editing } = open(here)
		expect(mine).toHaveLength(2)
		expect(editing.active.id).toBe('strum')
		expect(editing.active.count()).toBe(0)
		expect(mine[1].active.count()).toBe(two.active.count())
		expect(mine[1].active.id).toBe('steps')
		expect(mine[1].active.params.swing).toBe(0.23)
	}
})

test('earlier four-sheet drafts start with the new drawings empty', () => {
	const here = browser()
	const track = newTrack('Your track', 'steps')
	track.active.example()
	const store = drawing('a', here)
	store.save([snapshot(track)], 0, true)
	const draft = store.draft
	const { swarm, steps, drums, strum } = draft.tracks[0].drawings
	draft.tracks[0].drawings = { swarm, steps, drums, strum }
	here.data.set(here.key, JSON.stringify(draft))
	const { editing } = open(here)
	expect(editing.active.id).toBe('steps')
	expect(editing.active.count()).toBe(4)
	for (const sheet of Object.values(editing.surfaces)) if (sheet !== editing.active) expect(sheet.count()).toBe(0)
})

test('a hidden fire resumes with each spark’s own age and number', () => {
	const here = browser()
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: true }
	const notes = []
	const make = (name, id) => createTrack(name, id, { audio, clock, playNote: (n) => notes.push(n) })
	const track = make('Your track', 'embers')
	const fire = track.active.surface
	fire.setState({
		sparks: [
			{ s: 0, x: 0.6, y: 0.3, born: -2, id: 4 },
			{ s: 0, x: 0.3, y: 0.2, born: -1, id: 7 },
		],
	})
	track.setControl('embers.life', 3)
	for (const i of [9, 10]) fire.step(0, 8 * i)
	track.instrument = track.instrument.change({ surface: 'bass' })
	const store = drawing('a', here)
	store.save([snapshot(track)], 0, true)
	const { editing, remember } = recover(store, make)
	const restored = editing.surfaces.embers.surface
	expect(restored.snapshot().sparks.map((s) => s.born)).toEqual([-3, -2])
	notes.length = 0
	for (const i of [0, 1, 2]) restored.step(0, i * 8)
	expect(notes.map((n) => [n.ember, n.time])).toEqual([
		[4, 0],
		[7, 0],
		[7, 8],
	])
	remember(false)
	expect(open(here).editing.surfaces.embers.count()).toBe(0)
})

test('each song opens as you left it, controls out of use and hidden drawings too, drawn on or not', () => {
	const here = browser()
	const first = open(here)
	const track = first.editing
	expect(track.active.id).toBe('strum')
	first.remember(true)
	first.remember(false)
	expect(here.data.size).toBe(0)
	track.setControl('guitar.pick', 'steel')
	track.instrument = track.instrument.change({ surface: 'contour', sound: sound('flute') })
	track.setControl('flute.breath', 'swell')
	track.setControl('contour.octave', -1)
	track.instrument = track.instrument.change({ surface: 'drums', row: 2 }).change({ sound: sound('cello') })
	track.setControl('cello.bow', 'rise')
	first.remember(true)
	const blank = open(here).editing
	expect(blank.active.id).toBe('drums')
	expect(blank.instrument.rows.map((v) => v.inst)).toEqual(track.instrument.rows.map((v) => v.inst))
	expect(blank.tones).toEqual(track.tones)
	expect(blank.tones).toMatchObject({
		cello: { bow: 'rise' },
		trumpet: { breath: 'normal' },
		flute: { breath: 'swell' },
		guitar: { pick: 'steel' },
	})
	expect(blank.surfaces.contour.params.octave).toBe(-1)
	for (const sheet of Object.values(track.surfaces)) sheet.example()
	first.remember(true)
	const drawn = open(here).editing
	for (const [id, sheet] of Object.entries(track.surfaces)) expect(drawn.surfaces[id].count()).toBe(sheet.count())
	for (const sheet of Object.values(track.surfaces)) sheet.surface.clear()
	first.remember(true)
	const cleared = open(here).editing
	for (const sheet of Object.values(cleared.surfaces)) expect(sheet.count()).toBe(0)
	expect(cleared.active.id).toBe('drums')
})

test('an idle tab never replaces a newer edit, and its own next edit wins', () => {
	const here = browser()
	const one = open(here)
	one.editing.surfaces.embers.example()
	one.remember(true)
	const two = open({ localStorage: here.localStorage })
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

test("only this song in this tab gets the clip back, even under a link; another tab's edit cancels it", () => {
	const here = browser()
	const other = { localStorage: here.localStorage }
	const setup = open(here)
	const track = setup.mine[1]
	track.active.example()
	let disposed = false
	const sample = { name: 'local.wav', dispose: () => (disposed = true) }
	track.instrument = track.instrument.change({ sample })
	setup.remember(true, track)
	const before = track.instrument
	track.instrument = before.change({ surface: 'contour', sound: sound('flute') })
	setup.opened(track, before)
	setup.remember(false, track)
	setup.stashClips()
	expect(here.data.get(here.key)).not.toContain('local.wav')
	expect(open(here, 'b').mine[1].instrument.sample).toBeNull()
	expect(open(other).editing.instrument.sample).toBeNull()
	const back = open(here)
	expect(back.editing.instrument.sample).toBe(sample)
	expect(back.editing.active.id).toBe('steps')
	expect(drawing('a', here).clips).toBeNull()
	const newer = open(other)
	newer.editing.active.surface.clear()
	newer.remember(true)
	back.remember(false)
	back.stashClips()
	expect(open(here).editing.instrument.sample).toBeNull()
	expect(disposed).toBe(true)
})

test('Save carries a pending edit and clip to the new name, never to the next song with the old name', () => {
	const here = browser()
	const setup = open(here)
	const track = setup.editing
	const sample = { name: 'local.wav' }
	track.active.example()
	track.instrument = track.instrument.change({ sample })
	setup.remember(true)
	track.level = 0.21
	expect(moveDrawing('a', 'saved', here)).toBe(true)
	setup.remember(true)
	setup.stashClips()
	const fresh = open(here).editing
	expect(fresh.instrument.sample).toBeNull()
	expect(fresh.active.count()).toBe(0)
	const saved = open(here, 'saved').editing
	expect(saved.level).toBe(0.21)
	expect(saved.active.count()).toBe(track.active.count())
	expect(saved.instrument.sample).toBe(sample)
})

test('stale or blocked storage starts the song afresh, and only an edit replaces it', () => {
	for (const bad of ['{', '{"v":2,"song":"a","tracks":[{}]}', '{"v":1,"song":"a","tracks":[{"surface":"gone"}]}']) {
		const here = browser()
		const first = open(here)
		first.editing.active.example()
		first.remember(true)
		here.data.set(here.key, bad)
		const { editing, remember } = open(here)
		expect(editing.active.id).toBe('strum')
		remember(false)
		expect(here.data.get(here.key)).toBe(bad)
	}
	const blocked = {
		get localStorage() {
			throw new Error('denied')
		},
	}
	const { editing, remember } = open(blocked)
	editing.active.example()
	remember(true)
	expect(open(blocked).editing.active.count()).toBeGreaterThan(0)
	const full = browser()
	const kept = open(full)
	kept.editing.active.example()
	kept.remember(true)
	full.localStorage.setItem = () => {
		throw new Error('quota')
	}
	kept.editing.active.surface.clear()
	kept.remember(true)
	expect(full.data.size).toBe(0)
	expect(open(full).editing.active.count()).toBe(0)
})

test('every song can add two blank tracks and keep them', () => {
	const here = browser()
	let setup = open(here)
	for (const n of [3, 4]) {
		const track = setup.add()
		expect(track.name).toBe(`Track ${n}`)
		setup.remember(true, track)
		setup = open(here)
		expect(setup.mine.length).toBe(n)
		expect(setup.editing).toBe(setup.mine[n - 1])
		expect(setup.editing.active.count()).toBe(0)
	}
	expect(setup.add()).toBeUndefined()
})

test('four full drawings come back in their own slots in their song', () => {
	const here = browser()
	const reload = () => open(here)
	const { mine, remember, add } = reload()
	add()
	add()
	expect(mine.map((t) => t.active.id)).toEqual(['strum', 'steps', 'drums', 'bass'])
	const names = ['piano', 'sine', 'hat', 'strings']
	for (const [i, t] of mine.entries()) {
		for (const sheet of Object.values(t.surfaces)) sheet.example()
		t.instrument = t.instrument.change({ surface: 'scribble', sound: sound(names[i]) })
		t.active.surface.setState({ pts: Array.from({ length: 400 }, (_, k) => [k / 400, (i + (k % 4)) / 8, ...(k % 100 ? [0] : [1, 0.12])]) })
		t.muted = i === 1
		t.level = 0.4 + i / 10
	}
	remember(true, mine[3])
	const key = here.key
	const raw = here.data.get(key)
	expect(raw.length).toBeGreaterThan(32768)
	expect(raw.length).toBeLessThan(65536)
	const again = reload()
	expect(again.editing).toBe(again.mine[3])
	for (const [i, t] of again.mine.entries()) {
		expect([t.name, t.instrument.sound().inst, t.level, t.muted]).toEqual([`Track ${i + 1}`, names[i], mine[i].level, mine[i].muted])
		expect(t.active.surface.state).toEqual(mine[i].active.surface.state)
	}
	const draft = JSON.parse(raw)
	draft.tracks[1].level = 3
	here.data.set(key, JSON.stringify(draft))
	expect(reload().mine.map((t) => t.active.id)).toEqual(['scribble', 'steps', 'scribble', 'scribble'])
	here.data.set(key, raw.padEnd(65537))
	expect(reload().mine.every((t) => !t.active.count())).toBe(true)
})

test("a link's surface and sound show without replacing what the song was left with, until you change something", () => {
	const here = browser()
	const first = open(here)
	first.editing.instrument = first.editing.instrument.change({ surface: 'steps', sound: sound('cello') })
	first.editing.surfaces.steps.example()
	first.remember(true, first.editing)
	const kept = [...here.data.values()].join()

	const linked = open(here)
	const track = linked.editing
	const before = track.instrument
	track.instrument = before.change({ surface: 'contour', sound: sound('flute') })
	linked.opened(track, before)
	linked.remember(true, track)
	linked.remember(false, track)
	expect([...here.data.values()].join()).toBe(kept)
	// The drawing left on Steps is still under the link's surface.
	expect(track.surfaces.steps.count()).toBe(first.editing.surfaces.steps.count())

	track.surfaces.contour.example()
	linked.remember(true, track)
	const after = open(here).editing
	expect(after.active.id).toBe('contour')
	expect(after.instrument.sound().inst).toBe('flute')
	expect(after.surfaces.steps.count()).toBe(first.editing.surfaces.steps.count())
})

test('leaving a link goes back to the surface and sounds kept, and a sound never picked stays unpicked', () => {
	const here = browser()
	const first = open(here)
	first.editing.instrument = first.editing.instrument.change({ surface: 'steps' })
	first.remember(true, first.editing)

	const linked = open(here)
	const track = linked.editing
	const before = track.instrument
	track.instrument = before.change({ surface: 'contour', sound: sound('cello') })
	linked.opened(track, before)
	const kept = linked.leaveLink()
	expect(kept.surface).toBe('steps')
	expect(kept.chosen).toBe(null)
	// The next surface takes its own sound, as it would have before the link.
	expect(kept.change({ surface: 'strum' }).sound().inst).toBe('guitar')
	expect(track.instrument.change({ surface: 'strum' }).sound().inst).toBe('cello')

	track.instrument = kept.change({ sound: sound('trumpet') })
	linked.remember(true, track)
	expect(open(here).editing.instrument.chosen).toBe(sound('trumpet'))
})

test('a setup saved with one track is Track 1 exactly as it was, until you add a second, and only an edit rewrites it', () => {
	const here = browser()
	const first = open(here)
	expect(first.mine.map((t) => [t.name, t.active.id, t.active.count()])).toEqual([
		['Track 1', 'strum', 0],
		['Track 2', 'steps', 0],
	])
	const [old] = first.mine
	old.instrument = old.instrument.change({ surface: 'steps', sound: sound('cello') })
	old.setControl('steps.octave', 1)
	for (const sheet of Object.values(old.surfaces)) sheet.example()
	first.remember(true, old)
	const saved = JSON.parse(here.data.get(here.key))
	saved.tracks.length = 1
	const single = JSON.stringify(saved)
	here.data.set(here.key, single)

	const { mine, editing, remember, add } = open(here)
	expect(editing).toBe(mine[0])
	remember(false, editing)
	remember(true, editing)
	expect(here.data.get(here.key)).toBe(single)
	expect(mine).toHaveLength(1)
	expect(editing.name).toBe('Track 1')
	expect(snapshot(editing)).toEqual(saved.tracks[0])
	add()
	expect([mine[1].name, mine[1].active.id, mine[1].instrument.chosen]).toEqual(['Track 2', 'steps', null])
	for (const sheet of Object.values(mine[1].surfaces)) expect(sheet.count()).toBe(0)
	mine[1].active.example()
	remember(true, mine[1])
	const now = JSON.parse(here.data.get(here.key))
	expect(now.tracks[0]).toEqual(saved.tracks[0])
	expect([now.tracks.length, now.editing]).toEqual([2, 1])
})

test('two full tracks still fit what a browser reopens', () => {
	const here = browser()
	const { mine, remember } = open(here)
	for (const track of mine) {
		for (const sheet of Object.values(track.surfaces)) sheet.example()
		track.surfaces.scribble.surface.state.pts = Array.from({ length: 400 }, (_, i) => [i / 400, 0.5, i ? 0 : 1])
	}
	remember(true, mine[1])
	expect(here.data.get(here.key).length).toBeLessThan(32768)
	expect(open(here).mine[1].surfaces.scribble.count()).toBe(mine[1].surfaces.scribble.count())
})

test("a link shows on one track; drawing on the other keeps neither the link nor loses that track's own choice", () => {
	const here = browser()
	const { mine, remember, opened } = open(here)
	const [one, two] = mine
	one.instrument = one.instrument.change({ surface: 'steps', sound: sound('cello') })
	remember(true, one)
	const before = one.instrument
	one.instrument = before.change({ surface: 'contour', sound: sound('flute') })
	opened(one, before)
	two.active.example()
	remember(true, two)
	const kept = JSON.parse(here.data.get(here.key)).tracks
	expect([kept[0].surface, kept[0].sound, kept[1].drawings.steps.state.s.some(Boolean)]).toEqual(['steps', 'cello', true])
	// Drawing on the link's own track makes it yours.
	one.active.example()
	remember(true, one)
	expect(JSON.parse(here.data.get(here.key)).tracks[0]).toMatchObject({ surface: 'contour', sound: 'flute' })
})

test('deleting a track beside a link keeps the original clip with its track; deleting that track lets the clip go', () => {
	const here = browser()
	const setup = open(here)
	const track = setup.mine[1]
	const last = setup.add()
	let disposed = false
	const before = track.instrument.change({ sample: { dispose: () => (disposed = true) } })
	track.instrument = before.change({ surface: 'contour', sound: sound('flute') })
	setup.opened(track, before)
	setup.mine.shift()
	setup.remember(true, track)
	expect(setup.linked).toBe(track)
	expect(drawing('a', here).draft.tracks[0].surface).toBe('steps')
	expect(disposed).toBe(false)
	setup.mine.shift()
	setup.remember(true, last)
	expect(setup.linked).toBeNull()
	expect(disposed).toBe(true)
	expect(open(here).editing.active.id).toBe('drums')
})

test('a clip dropped on a link makes the link yours, and never reaches what is kept', () => {
	const here = browser()
	const setup = open(here)
	const { mine, remember, opened } = setup
	const [one] = mine
	const before = one.instrument
	one.instrument = before.change({ surface: 'contour', sound: sound('flute') })
	opened(one, before)
	remember(true, one)
	expect(here.data.size).toBe(0)
	one.instrument = one.instrument.change({ sample: { name: 'private.wav' } })
	remember(true, one)
	expect(JSON.parse(here.data.get(here.key)).tracks[0]).toMatchObject({ surface: 'contour', sound: 'flute' })
	expect(here.data.get(here.key)).not.toContain('private')
	expect(setup.linked).toBeNull()
})
