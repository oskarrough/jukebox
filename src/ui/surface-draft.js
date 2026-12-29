export const FACEPLATE_TRACKS = ['strum', 'steps', 'drums', 'bass']

// Every song keeps drawings of its own in this browser, shared by its tabs and never by another song.
const PER_SONG = 'jukebox:surface:'
const MOST = FACEPLATE_TRACKS.length

// The key already says which song it is, so what's kept doesn't: a rename moves it as it stands.
const drawingText = (tracks, editing) => JSON.stringify({ v: 1, tracks, editing })

// 16K characters for each track.
function readDrawing(raw, most = MOST) {
	if (!raw || raw.length > 16384 * most) return null
	try {
		// A tab's old drawing calls the tracks parts.
		const { parts, tracks = parts, ...rest } = JSON.parse(raw)
		return rest.v === 1 && Array.isArray(tracks) && tracks.length >= 1 && tracks.length <= most ? { ...rest, tracks } : null
	} catch {
		return null
	}
}

function readKey(tab, key, from = 'localStorage') {
	try {
		return tab[from].getItem(key) ?? null
	} catch {
		return null
	}
}

// Whether the browser now holds exactly `raw` there.
function writeKey(tab, key, raw) {
	try {
		if (raw === null) tab.localStorage.removeItem(key)
		else tab.localStorage.setItem(key, raw)
	} catch {}
	return readKey(tab, key) === raw
}

// The live drawing of each song, for as long as this page is open. Tests pass a `tab` of their own.
const open = new WeakMap()
const places = new WeakMap()
function liveIn(tab) {
	if (!open.has(tab)) open.set(tab, new Map())
	return open.get(tab)
}

// The same object for a song every time, so it can follow the song through a remount, a rename or an Undo.
export function drawing(song, tab = globalThis) {
	const live = liveIn(tab)
	if (!live.has(song)) live.set(song, createDrawing(song, tab))
	return live.get(song)
}

function createDrawing(song, tab) {
	// Where it's kept: the browser. `memory` has it only until the page closes: what the browser had no room
	// for, or everything once its song is gone, so that late edits have nowhere else to land.
	const place = { tab, song, gone: false, memory: null }
	const read = () => (place.gone ? place.memory : readKey(tab, PER_SONG + place.song))
	const write = (raw) => {
		const kept = !place.gone && writeKey(tab, PER_SONG + place.song, raw)
		place.memory = kept ? null : raw
		return kept || place.gone
	}
	// What the browser has always comes first: another tab may have found room.
	const latest = (raw) => readDrawing(raw ?? place.memory)
	// What the browser held when this tab last opened or saved it, and what this tab has on screen.
	let kept = read()
	let mine = null
	// What `draft` last read. Only opening it makes that this tab's own: anyone may look, and looking must
	// not let an idle tab replace a newer edit from another.
	let seen
	const it = {
		get song() {
			return place.song
		},
		get draft() {
			seen = read()
			return latest(seen)
		},
		current: () => latest(read()),
		// Dropped clips can't be stored, so they wait here while you're on another song: { version, clips }.
		clips: null,
		// The same after a remount or a rename, and different if another tab has changed the drawing since.
		version: () => JSON.stringify([kept, mine]),
		// Call after reading `draft`. Opening isn't an edit: remember how it opened, to tell what has changed since.
		opened(tracks, editing) {
			kept = seen === undefined ? read() : seen
			seen = undefined
			mine = drawingText(tracks, editing)
		},
		// The last edit wins. What changes by itself (a spark dying) never replaces another tab's newer edit.
		save(tracks, editing, edited) {
			const next = drawingText(tracks, editing)
			if (next === mine || (!edited && read() !== kept)) return
			mine = kept = next
			if (write(next)) return
			// The browser is better off with nothing than with a drawing you erased.
			kept = null
			writeKey(tab, PER_SONG + place.song, null)
		},
	}
	places.set(it, place)
	return it
}

function detach(it) {
	const place = places.get(it)
	const key = PER_SONG + place.song
	place.memory = readKey(place.tab, key) ?? place.memory
	place.gone = true
	liveIn(place.tab).delete(place.song)
	writeKey(place.tab, key, null)
	return it
}

// Whether a song has anything to lose, in the browser or only on this page.
function taken(song, tab) {
	const it = liveIn(tab).get(song)
	return readKey(tab, PER_SONG + song) !== null || !!it?.clips || (!!it && places.get(it).memory !== null)
}

// The song has a new name. False, with nothing changed, if that name already has a drawing or there's no room.
export function moveDrawing(from, to, tab = globalThis) {
	if (from === to) return true
	const it = drawing(from, tab)
	const [old, next] = [PER_SONG + from, PER_SONG + to]
	if (taken(to, tab)) return false
	const raw = readKey(tab, old)
	// The original goes only once the copy reads back, even if that takes room for both.
	if (raw !== null && !writeKey(tab, next, raw)) {
		writeKey(tab, next, null)
		return false
	}
	writeKey(tab, old, null)
	const live = liveIn(tab)
	if (live.has(to)) detachBlank(live.get(to))
	live.delete(from)
	live.set(to, it)
	places.get(it).song = to
	return true
}

// Someone may still hold the blank one that was open under this name. It mustn't write over its successor.
function detachBlank(it) {
	places.get(it).gone = true
}

// The song is gone. Its drawing leaves the browser with it, but stays whole in what this returns, clips
// and any last edits too, for restoreDrawing. A new song of the same name starts blank.
export const removeDrawing = (song, tab = globalThis) => detach(drawing(song, tab))

// Undo. False if a new song of that name has a drawing by now. With no room in the browser it's back on this page only.
export function restoreDrawing(removed) {
	const place = places.get(removed)
	if (!place) return false
	if (!place.gone) return true
	const { tab, song, memory } = place
	if (taken(song, tab)) return false
	const live = liveIn(tab)
	if (live.has(song)) detachBlank(live.get(song))
	live.set(song, removed)
	place.gone = false
	if (writeKey(tab, PER_SONG + song, memory)) place.memory = null
	return true
}

// Undo is over: lets a removed drawing's clips go. Does nothing to one that was restored, so it's safe to call late.
export function forgetDrawing(removed) {
	if (!places.get(removed)?.gone) return
	for (const clip of removed.clips?.clips ?? []) clip?.dispose()
	removed.clips = null
}

// Gives `song` a drawing from before each had its own (legacyDrawing, legacySurface). True once the browser
// reads it back, or already had this very one. False if the song has another, which stays, or if there's no
// room: then the song still opens with it on this page, and it's worth importing again next time.
export function importDrawing(song, draft, tab = globalThis) {
	const { v, tracks = draft?.parts, editing } = draft ?? {}
	if (v !== 1 || !Array.isArray(tracks)) return false
	const raw = drawingText(tracks, editing)
	if (!readDrawing(raw)) return false
	const key = PER_SONG + song
	const there = readKey(tab, key)
	if (there !== null) return there === raw
	const place = places.get(drawing(song, tab))
	// Newer than the import, though the browser has no room for it either.
	if (place.memory !== null && place.memory !== raw) return false
	const kept = writeKey(tab, key, raw)
	place.memory = kept ? null : raw
	return kept
}

// Where drawings were before each song had its own. Only ever read: they stay as a backup.
const HOME = 'jukebox:bare-surface'
const OLD_LINKS = { 2: 'jukebox:bare-tracks', 4: 'jukebox:bare-tracks:4' }
const IN_TAB = 'jukebox:surface'

// Home's setup, or the one an old ?tracks=2 or ?tracks=4 link kept: exactly that one, or null.
export function legacyDrawing(tracks = false, tab = globalThis) {
	const key = tracks === false ? HOME : OLD_LINKS[tracks]
	const d = key ? readDrawing(readKey(tab, key)) : null
	return d?.song === null ? d : null
}

// The one drawing a tab used to carry between named songs; `song` is the one it was last over.
export function legacySurface(tab = globalThis) {
	const d = readDrawing(readKey(tab, IN_TAB, 'sessionStorage'), 2)
	return typeof d?.song === 'string' ? d : null
}
