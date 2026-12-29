import { expect, test } from 'bun:test'
import {
	drawing,
	FACEPLATE_TRACKS,
	forgetDrawing,
	importDrawing,
	legacyDrawing,
	legacySurface,
	moveDrawing,
	removeDrawing,
	restoreDrawing,
} from '../src/ui/surface-draft.js'

const key = (song) => `jukebox:surface:${song}`
const track = (id) => ({ surface: 'steps', id })
function storage(room = Infinity) {
	const data = new Map()
	return {
		data,
		getItem: (k) => data.get(k) ?? null,
		setItem(k, v) {
			const used = [...data].reduce((n, [key, value]) => n + (key === k ? 0 : value.length), 0)
			if (used + v.length > room) throw new Error('quota')
			data.set(k, v)
		},
		removeItem: (k) => data.delete(k),
	}
}
// Tabs of one browser share its local storage, not the page's live drawings.
const tabOf = (localStorage) => ({ localStorage, sessionStorage: storage() })
// As the player mounts one: read it, then say how it opened.
function mount(song, tab, blank = [track('blank')]) {
	const it = drawing(song, tab)
	it.opened(it.draft?.tracks ?? blank, it.draft?.editing ?? 0)
	return it
}

test('each song keeps one to four tracks of its own, drawn on or not, and opening one writes nothing', () => {
	const local = storage()
	const here = tabOf(local)
	const a = mount('a', here)
	a.save([track('blank')], 0, true)
	expect(local.data.size).toBe(0)
	const four = FACEPLATE_TRACKS.map(track)
	a.save(four, 3, true)
	expect(drawing('a', here)).toBe(a)
	expect(drawing('b', here).draft).toBeNull()
	expect(drawing('a', tabOf(local)).draft).toMatchObject({ tracks: four, editing: 3 })
	a.save([track('one')], 0, true)
	expect(a.current()).toEqual({ v: 1, tracks: [track('one')], editing: 0 })
	for (const bad of ['{', 'null', '{"v":2,"tracks":[{}]}', '{"v":1,"tracks":[]}', '{"v":1,"tracks":[1,2,3,4,5]}', 'x'.repeat(65537)]) {
		local.data.set(key('a'), bad)
		expect(a.draft).toBeNull()
	}
})

test('looking at a drawing never lets an idle tab replace a newer edit; its own next edit wins', () => {
	const local = storage()
	const one = mount('a', tabOf(local))
	one.save([track(1)], 0, true)
	mount('a', tabOf(local)).save([track(2)], 0, true)
	expect(one.draft.tracks).toEqual([track(2)])
	one.save([track('spark died')], 0, false)
	expect(one.current().tracks).toEqual([track(2)])
	one.save([track(3)], 0, true)
	expect(one.current().tracks).toEqual([track(3)])
})

test('the version lasts through a remount and a rename, but not another tab’s edit', () => {
	const local = storage()
	const here = tabOf(local)
	const it = mount('a', here)
	it.save([track(1)], 0, true)
	const version = it.version()
	it.clips = { version, clips: ['a clip'] }
	expect(mount('a', here).version()).toBe(version)
	expect(moveDrawing('a', 'b', here)).toBe(true)
	expect(mount('b', here).version()).toBe(version)
	expect(drawing('b', here).clips.clips).toEqual(['a clip'])
	mount('b', tabOf(local)).save([track(2)], 0, true)
	expect(it.version()).toBe(version)
	expect(mount('b', here).version()).not.toBe(version)
})

test('a renamed song takes its drawing and its next edits along, never onto another song’s', () => {
	const local = storage()
	const here = tabOf(local)
	const it = mount('new', here)
	it.save([track(1)], 0, true)
	mount('taken', here).save([track('theirs')], 0, true)
	expect(moveDrawing('new', 'taken', here)).toBe(false)
	expect(it.song).toBe('new')
	expect(drawing('taken', here).draft.tracks).toEqual([track('theirs')])

	// Someone looked at the new name before it was taken.
	const stale = mount('tune', here)
	expect(moveDrawing('new', 'tune', here)).toBe(true)
	expect([it.song, drawing('tune', here), local.data.has(key('new'))]).toEqual(['tune', it, false])
	it.save([track(2)], 0, true)
	stale.save([track('stale')], 0, true)
	expect(it.draft.tracks).toEqual([track(2)])
	expect(drawing('new', here)).not.toBe(it)
	expect(drawing('new', here).draft).toBeNull()
})

test('a rename there is no room for never touches the original, not even for a moment', () => {
	const local = storage()
	const here = tabOf(local)
	const it = mount('a', here)
	it.save([track(1)], 0, true)
	const raw = local.data.get(key('a'))
	const writes = []
	const { removeItem } = local
	local.removeItem = (k) => (writes.push(k), removeItem(k))
	local.setItem = (k) => {
		writes.push(k)
		throw new Error('quota')
	}
	expect(moveDrawing('a', 'b', here)).toBe(false)
	expect(writes).not.toContain(key('a'))
	expect([it.song, drawing('a', here), ...local.data]).toEqual(['a', it, [key('a'), raw]])
})

test('a deleted song’s last edits stay with it for Undo, and a new song of that name starts blank', () => {
	const local = storage()
	const here = tabOf(local)
	const it = mount('a', here)
	it.save([track(1)], 0, true)
	const removed = removeDrawing('a', here)
	expect(removed).toBe(it)
	// The surface unmounts after its song has gone.
	it.save([track('last edit')], 0, true)
	it.clips = { version: it.version(), clips: ['a clip'] }
	expect(local.data.size).toBe(0)
	const blank = drawing('a', here)
	expect([blank === it, blank.draft, blank.clips]).toEqual([false, null, null])

	expect(restoreDrawing(removed)).toBe(true)
	expect(restoreDrawing(removed)).toBe(true)
	blank.save([track('stale')], 0, true)
	expect(mount('a', here)).toBe(it)
	expect(it.draft.tracks).toEqual([track('last edit')])
	expect(it.clips.version).toBe(it.version())

	removeDrawing('a', here)
	mount('a', here).save([track('new song')], 0, true)
	expect(restoreDrawing(it)).toBe(false)
	it.save([track('too late')], 0, true)
	expect(drawing('a', here).draft.tracks).toEqual([track('new song')])
	expect(drawing('a', here).clips).toBeNull()
})

test('old setups are read exactly, never changed, and imported once', () => {
	const local = storage()
	const here = tabOf(local)
	const home = JSON.stringify({ v: 1, song: null, tracks: FACEPLATE_TRACKS.map(track), editing: 2 })
	local.data.set('jukebox:bare-surface', home)
	expect(legacyDrawing(2, here)).toBeNull()
	expect(legacyDrawing(4, here)).toBeNull()
	expect(legacyDrawing(3, here)).toBeNull()
	local.data.set('jukebox:bare-tracks', JSON.stringify({ v: 1, song: null, tracks: [track(2)], editing: 0 }))
	local.data.set('jukebox:bare-tracks:4', JSON.stringify({ v: 1, song: null, tracks: [track(4)], editing: 0 }))
	expect(legacyDrawing(2, here).tracks).toEqual([track(2)])
	expect(legacyDrawing(4, here).tracks).toEqual([track(4)])

	const old = legacyDrawing(false, here)
	expect(importDrawing('mine', old, here)).toBe(true)
	expect(importDrawing('mine', old, here)).toBe(true)
	expect(drawing('mine', here).draft).toEqual({ v: 1, tracks: old.tracks, editing: 2 })
	expect(importDrawing('mine', legacyDrawing(2, here), here)).toBe(false)
	expect(drawing('mine', here).draft.tracks).toEqual(old.tracks)
	expect(local.data.get('jukebox:bare-surface')).toBe(home)

	// One track stays one, from Home or a named song.
	importDrawing('from-home', legacyDrawing(2, here), here)
	expect(drawing('from-home', here).draft.tracks).toEqual([track(2)])
	const named = JSON.stringify({ v: 1, song: 'dorian', parts: [track('d')], editing: 0 })
	here.sessionStorage.setItem('jukebox:surface', named)
	expect(legacySurface(here)).toEqual({ v: 1, song: 'dorian', tracks: [track('d')], editing: 0 })
	expect(importDrawing('dorian', legacySurface(here), here)).toBe(true)
	expect(importDrawing('dorian', JSON.parse(named), here)).toBe(true)
	expect(here.sessionStorage.getItem('jukebox:surface')).toBe(named)
	for (const bad of ['{', 'null', '{"v":1,"song":null,"parts":[{}]}', '{"v":1,"song":"a","parts":[]}', '{"v":2,"song":"a","parts":[{}]}']) {
		here.sessionStorage.setItem('jukebox:surface', bad)
		expect(legacySurface(here)).toBeNull()
	}
	for (const bad of [null, {}, { v: 1, tracks: [] }, { v: 1, tracks: Array(5).fill({}) }]) expect(importDrawing('x', bad, here)).toBe(false)
})

test('blocked or full storage never breaks the player, claims an import or brings back an erased drawing', () => {
	const blocked = {
		get localStorage() {
			throw new Error('denied')
		},
		get sessionStorage() {
			throw new Error('denied')
		},
	}
	const it = mount('a', blocked)
	it.save([track(1)], 0, true)
	expect(it.draft.tracks).toEqual([track(1)])
	expect([legacyDrawing(false, blocked), legacySurface(blocked)]).toEqual([null, null])
	expect(importDrawing('a', { v: 1, tracks: [{}] }, blocked)).toBe(false)
	expect(it.draft.tracks).toEqual([track(1)])
	expect(moveDrawing('a', 'b', blocked)).toBe(true)
	expect(drawing('b', blocked)).toBe(it)
	expect(restoreDrawing(removeDrawing('b', blocked))).toBe(true)

	const local = storage()
	const full = mount('a', tabOf(local))
	full.save([track(1)], 0, true)
	local.setItem = () => {
		throw new Error('quota')
	}
	full.save([track('erased')], 0, true)
	expect(local.data.size).toBe(0)
	expect(full.draft.tracks).toEqual([track('erased')])
})

test('an import there is no room for still opens on this page, isn’t claimed as kept, and can be tried again', () => {
	const local = storage(10)
	const here = tabOf(local)
	const old = { v: 1, song: null, tracks: [track(1), track(2)], editing: 1 }
	expect(importDrawing('a', old, here)).toBe(false)
	expect(local.data.size).toBe(0)
	expect(mount('a', here).draft.tracks).toEqual(old.tracks)
	expect(drawing('a', tabOf(local)).draft).toBeNull()
	const roomy = storage()
	local.setItem = (k, v) => roomy.setItem(k, v)
	local.getItem = roomy.getItem
	expect(importDrawing('a', old, here)).toBe(true)
	expect(drawing('a', tabOf(roomy)).draft.tracks).toEqual(old.tracks)
	expect(drawing('a', here).draft.tracks).toEqual(old.tracks)
})

test('when Undo runs out the clips are let go once, but never those of a song brought back', () => {
	const here = tabOf(storage())
	const it = mount('a', here)
	let disposed = 0
	const clips = { version: it.version(), clips: [undefined, { dispose: () => disposed++ }] }
	it.clips = clips
	expect(moveDrawing('b', 'a', here)).toBe(false)
	removeDrawing('a', here)
	restoreDrawing(it)
	forgetDrawing(it)
	expect([disposed, it.clips]).toEqual([0, clips])
	removeDrawing('a', here)
	forgetDrawing(it)
	forgetDrawing(it)
	expect([disposed, it.clips]).toEqual([1, null])
})
