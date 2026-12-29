import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { surfaceDraft } from '../src/ui/surface-draft.js'
import { createTrack, sounds } from '../tools/instrument.js'
import { recover, recoverBare, remember } from '../tools/recovery.js'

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

test('reload restores both tracks, including hidden drawings, sound defaults versus explicit picks and independent faders', () => {
	const here = tab()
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
	remember('a', [one, two], two, here)
	// Tabs already open have drafts under the older name.
	expect(JSON.parse(here.sessionStorage.getItem('jukebox:surface')).parts).toHaveLength(2)
	const draft = surfaceDraft('a', here)
	expect(JSON.stringify(draft)).not.toContain('not the drawing')
	// Thirty example drawings, including Scribble’s two 96-point phrases, fit in half the tab limit.
	expect(JSON.stringify(draft).length).toBeLessThan(32768 / 2)
	const { mine, editing } = recover(draft, newTrack)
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

test('only drawn tracks follow the song in this tab, and a cleared surface never comes back', () => {
	const here = tab()
	const one = newTrack('Track 1', 'drums')
	const two = newTrack('Track 2', 'steps')
	const save = (song) => remember(song, [one, two], two, here)
	save('a')
	expect(surfaceDraft('a', here)).toBeNull()
	one.active.example()
	one.surfaces.strum.example()
	save('a')
	expect(surfaceDraft('a', here).tracks).toHaveLength(1)
	expect(surfaceDraft('a', tab())).toBeNull()
	expect(surfaceDraft('b', here)).toBeNull()
	one.active.surface.clear()
	save('b')
	expect(surfaceDraft('a', here)).toBeNull()
	const { editing } = recover(surfaceDraft('b', here), newTrack)
	expect(editing.active.surface.state.hits.some(Boolean)).toBe(false)
	expect(editing.surfaces.strum.surface.state.hits.length).toBeGreaterThan(0)
	one.surfaces.strum.surface.clear()
	save('b')
	expect(surfaceDraft('b', here)).toBeNull()
})

test('a broken drawing cannot break the other track; unknown sounds and malformed levels are not played', () => {
	const here = tab()
	const one = newTrack('Track 1', 'drums')
	const two = newTrack('Track 2', 'steps')
	one.active.example()
	two.active.example()
	remember('a', [one, two], one, here)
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
		const draft = surfaceDraft('a', here)
		corrupt(draft.tracks[0])
		draft.tracks[1].drawings.steps.params.swing = 'not a number'
		const { mine, editing } = recover(draft, newTrack)
		expect(mine).toHaveLength(1)
		expect(editing.active.id).toBe('steps')
		expect(editing.active.params.swing).toBe(0.23)
	}
})

test('unavailable storage, invalid JSON, a future version or failed write leave the player usable', () => {
	const one = newTrack('Your track', 'drums')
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
	const track = newTrack('Your track', 'steps')
	track.active.example()
	remember('a', [track], track, here)
	const draft = surfaceDraft('a', here)
	const { swarm, steps, drums, strum } = draft.tracks[0].drawings
	draft.tracks[0].drawings = { swarm, steps, drums, strum }
	const { editing } = recover(draft, newTrack)
	expect(editing.active.id).toBe('steps')
	expect(editing.active.count()).toBe(4)
	for (const sheet of Object.values(editing.surfaces)) if (sheet !== editing.active) expect(sheet.count()).toBe(0)
})

test('a hidden fire resumes with each spark’s own age and number', () => {
	const here = tab()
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
	remember('a', [track], track, here)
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
	const first = recoverBare(newTrack, here)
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
	const blank = recoverBare(newTrack, here).editing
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
	const drawn = recoverBare(newTrack, here).editing
	for (const [id, sheet] of Object.entries(track.surfaces)) expect(drawn.surfaces[id].count()).toBe(sheet.count())
	for (const sheet of Object.values(track.surfaces)) sheet.surface.clear()
	first.remember(true)
	const cleared = recoverBare(newTrack, here).editing
	for (const sheet of Object.values(cleared.surfaces)) expect(sheet.count()).toBe(0)
	expect(cleared.active.id).toBe('drums')
})

test('an idle tab never replaces a newer edit, and its own next edit wins', () => {
	const here = browser()
	const one = recoverBare(newTrack, here)
	one.editing.surfaces.embers.example()
	one.remember(true)
	const two = recoverBare(newTrack, here)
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

test('Home clips can return only to the same setup, even if a different tab edited it before we left', () => {
	const here = browser()
	const home = recoverBare(newTrack, here)
	const track = home.mine[1]
	track.active.example()
	track.instrument = track.instrument.change({ sample: { name: 'local.wav' } })
	home.remember(true, track)
	const version = home.version()
	expect(version).not.toContain('local.wav')
	const other = recoverBare(newTrack, here)
	expect(other.version()).toBe(version)
	other.editing.active.surface.clear()
	other.remember(true, other.editing)
	home.remember(false, track)
	expect(home.version()).toBe(version)
	expect(recoverBare(newTrack, here).version()).not.toBe(version)
})

test('stale or blocked storage starts the bare instrument afresh, and only an edit replaces it', () => {
	for (const bad of ['{', '{"v":2,"song":null,"tracks":[{}]}', '{"v":1,"song":null,"tracks":[{"surface":"gone"}]}']) {
		const here = browser()
		here.data.set(here.key, bad)
		const { editing, remember } = recoverBare(newTrack, here)
		expect(editing.active.id).toBe('strum')
		remember(false)
		expect(here.data.get(here.key)).toBe(bad)
	}
	const blocked = {
		get localStorage() {
			throw new Error('denied')
		},
	}
	const { editing, remember } = recoverBare(newTrack, blocked)
	editing.active.example()
	remember(true)
	const full = browser()
	const kept = recoverBare(newTrack, full)
	kept.editing.active.example()
	kept.remember(true)
	full.localStorage.setItem = () => {
		throw new Error('quota')
	}
	kept.editing.active.surface.clear()
	kept.remember(true)
	expect(full.data.size).toBe(0)
})

test('a song adds one complementary track; the faceplate adds two blank tracks and keeps them', () => {
	for (const [surface, next] of [
		['drums', 'steps'],
		['steps', 'drums'],
	]) {
		const song = recover(null, newTrack)
		song.editing.instrument = song.editing.instrument.change({ surface })
		expect(song.add().active.id).toBe(next)
		expect(song.add()).toBeUndefined()
	}
	const here = browser()
	let setup = recoverBare(newTrack, here)
	for (const n of [3, 4]) {
		const track = setup.add()
		expect(track.name).toBe(`Track ${n}`)
		setup.remember(true, track)
		setup = recoverBare(newTrack, here)
		expect(setup.mine.length).toBe(n)
		expect(setup.editing).toBe(setup.mine[n - 1])
		expect(setup.editing.active.count()).toBe(0)
	}
	expect(setup.add()).toBeUndefined()
})

test('old links use home until they have an existing setup to recover', () => {
	const here = browser()
	const first = recoverBare(newTrack, here, 4)
	expect(first.mine.map((t) => t.active.id)).toEqual(['strum', 'steps'])
	first.editing.active.example()
	first.remember(true, first.editing)
	const again = recoverBare(newTrack, here, 2)
	expect(again.editing.active.count()).toBe(first.editing.active.count())
	again.remember(true, again.add())
	expect([...here.data.keys()]).toEqual([here.key])
	expect(recoverBare(newTrack, here).mine.length).toBe(3)
	expect(recoverBare(newTrack, here, 4).mine.length).toBe(3)
})

test('each old link reopens its own drawings without replacing home or the other link', () => {
	const here = browser()
	const home = recoverBare(newTrack, here)
	home.editing.active.example()
	home.remember(true, home.editing)
	const before = here.data.get(here.key)
	const old = browser()
	const first = recoverBare(newTrack, old)
	const [beat, tune] = first.mine
	beat.instrument = beat.instrument.change({ surface: 'drums' })
	beat.active.example()
	tune.instrument = tune.instrument.change({ sound: sound('cello') })
	tune.active.example()
	first.remember(true, tune)
	here.data.set('jukebox:bare-tracks', old.data.get(old.key))
	const bass = first.add()
	bass.instrument = bass.instrument.change({ surface: 'bass' })
	const last = first.add()
	last.instrument = last.instrument.change({ surface: 'strum' })
	last.active.example()
	first.remember(true, last)
	here.data.set('jukebox:bare-tracks:4', old.data.get(old.key))
	const pair = recoverBare(newTrack, here, 2)
	expect(pair.editing).toBe(pair.mine[1])
	expect(pair.mine.map((t) => t.active.count())).toEqual([beat.active.count(), tune.active.count()])
	expect(pair.mine.map((t) => t.instrument.sound().inst)).toEqual(['kick', 'cello'])
	pair.remember(true, pair.add())
	const four = recoverBare(newTrack, here, 4)
	expect(four.mine.map((t) => t.active.id)).toEqual(['drums', 'steps', 'bass', 'strum'])
	expect(four.editing.active.count()).toBe(last.active.count())
	four.editing.active.surface.clear()
	four.remember(true, four.editing)
	expect(recoverBare(newTrack, here, 2).mine.length).toBe(3)
	expect(recoverBare(newTrack, here, 4).editing.active.count()).toBe(0)
	expect(here.data.get(here.key)).toBe(before)
})

test('four full drawings come back in their own slots at home, apart from songs', () => {
	const here = browser()
	const open = () => recoverBare(newTrack, here)
	const { mine, remember, add } = open()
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
	const again = open()
	expect(again.editing).toBe(again.mine[3])
	for (const [i, t] of again.mine.entries()) {
		expect([t.name, t.instrument.sound().inst, t.level, t.muted]).toEqual([`Track ${i + 1}`, names[i], mine[i].level, mine[i].muted])
		expect(t.active.surface.state).toEqual(mine[i].active.surface.state)
	}
	const draft = JSON.parse(raw)
	draft.tracks[1].level = 3
	here.data.set(key, JSON.stringify(draft))
	expect(open().mine.map((t) => t.active.id)).toEqual(['scribble', 'steps', 'scribble', 'scribble'])
	here.data.set(key, raw.padEnd(65537))
	expect(open().mine.every((t) => !t.active.count())).toBe(true)
	const song = tab()
	song.sessionStorage.setItem('jukebox:surface', JSON.stringify({ ...draft, song: 'a' }))
	expect(surfaceDraft('a', song)).toBeNull()
})

test("a link's surface and sound show without replacing what the faceplate was left with, until you change something", () => {
	const here = browser()
	const first = recoverBare(newTrack, here)
	first.editing.instrument = first.editing.instrument.change({ surface: 'steps', sound: sound('cello') })
	first.editing.surfaces.steps.example()
	first.remember(true, first.editing)
	const kept = [...here.data.values()].join()

	const linked = recoverBare(newTrack, here)
	const track = linked.editing
	track.instrument = track.instrument.change({ surface: 'contour', sound: sound('flute') })
	linked.opened(track)
	linked.remember(true, track)
	linked.remember(false, track)
	expect([...here.data.values()].join()).toBe(kept)
	// The drawing left on Steps is still under the link's surface.
	expect(track.surfaces.steps.count()).toBe(first.editing.surfaces.steps.count())

	track.surfaces.contour.example()
	linked.remember(true, track)
	const after = recoverBare(newTrack, here).editing
	expect(after.active.id).toBe('contour')
	expect(after.instrument.sound().inst).toBe('flute')
	expect(after.surfaces.steps.count()).toBe(first.editing.surfaces.steps.count())
})

test('leaving a link goes back to the surface and sounds kept, and a sound never picked stays unpicked', () => {
	const here = browser()
	const first = recoverBare(newTrack, here)
	first.editing.instrument = first.editing.instrument.change({ surface: 'steps' })
	first.remember(true, first.editing)

	const linked = recoverBare(newTrack, here)
	const track = linked.editing
	track.instrument = track.instrument.change({ surface: 'contour', sound: sound('cello') })
	linked.opened(track)
	const home = linked.home(track)
	expect(home.surface).toBe('steps')
	expect(home.chosen).toBe(null)
	// The next surface takes its own sound, as it would have before the link.
	expect(home.change({ surface: 'strum' }).sound().inst).toBe('guitar')
	expect(track.instrument.change({ surface: 'strum' }).sound().inst).toBe('cello')

	// One you did pick comes back picked, and nothing kept is a fresh faceplate.
	track.instrument = home.change({ sound: sound('trumpet') })
	linked.remember(true, track)
	expect(linked.home(track).chosen).toBe(sound('trumpet'))
	const empty = recoverBare(newTrack, browser())
	expect(empty.home(empty.editing)).toMatchObject({ surface: 'strum', chosen: null })
})

test('a setup saved with one track is Track 1 exactly as it was, beside a blank Steps, and only an edit rewrites it', () => {
	const here = browser()
	const first = recoverBare(newTrack, here)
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
	here.data.set('jukebox:bare-tracks', 'the preview')

	const { mine, editing, remember } = recoverBare(newTrack, here)
	expect(editing).toBe(mine[0])
	remember(false, editing)
	remember(true, editing)
	expect(here.data.get(here.key)).toBe(single)
	expect([mine[1].name, mine[1].active.id, mine[1].instrument.chosen]).toEqual(['Track 2', 'steps', null])
	for (const sheet of Object.values(mine[1].surfaces)) expect(sheet.count()).toBe(0)
	mine[1].active.example()
	remember(true, mine[1])
	const now = JSON.parse(here.data.get(here.key))
	expect(now.tracks[0]).toEqual(saved.tracks[0])
	expect([now.tracks.length, now.editing]).toEqual([2, 1])
	expect(here.data.get('jukebox:bare-tracks')).toBe('the preview')
})

test('two full tracks still fit what a browser reopens', () => {
	const here = browser()
	const { mine, remember } = recoverBare(newTrack, here)
	for (const track of mine) {
		for (const sheet of Object.values(track.surfaces)) sheet.example()
		track.surfaces.scribble.surface.state.pts = Array.from({ length: 400 }, (_, i) => [i / 400, 0.5, i ? 0 : 1])
	}
	remember(true, mine[1])
	expect(here.data.get(here.key).length).toBeLessThan(32768)
	expect(recoverBare(newTrack, here).mine[1].surfaces.scribble.count()).toBe(mine[1].surfaces.scribble.count())
})

test("a link shows on one track; drawing on the other keeps neither the link nor loses that track's own choice", () => {
	const here = browser()
	const { mine, remember, opened, home } = recoverBare(newTrack, here)
	const [one, two] = mine
	one.instrument = one.instrument.change({ surface: 'steps', sound: sound('cello') })
	remember(true, one)
	one.instrument = one.instrument.change({ surface: 'contour', sound: sound('flute') })
	opened(one)
	two.active.example()
	remember(true, two)
	const kept = JSON.parse(here.data.get(here.key)).tracks
	expect([kept[0].surface, kept[0].sound, kept[1].drawings.steps.state.s.some(Boolean)]).toEqual(['steps', 'cello', true])
	expect(home(one)).toMatchObject({ surface: 'steps', chosen: sound('cello') })
	// Drawing on the link's own track makes it yours.
	one.active.example()
	remember(true, one)
	expect(JSON.parse(here.data.get(here.key)).tracks[0]).toMatchObject({ surface: 'contour', sound: 'flute' })
})

test('a clip dropped on a link makes the link yours, and never reaches what is kept', () => {
	const here = browser()
	const { mine, remember, opened, ...bare } = recoverBare(newTrack, here)
	const [one] = mine
	one.instrument = one.instrument.change({ surface: 'contour', sound: sound('flute') })
	opened(one)
	remember(true, one)
	expect(here.data.size).toBe(0)
	one.instrument = one.instrument.change({ sample: { name: 'private.wav' } })
	remember(true, one)
	expect(JSON.parse(here.data.get(here.key)).tracks[0]).toMatchObject({ surface: 'contour', sound: 'flute' })
	expect(here.data.get(here.key)).not.toContain('private')
	expect(bare.home(one).sample).toBe(null)
})
