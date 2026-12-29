// A single drawing setup follows the player between songs. Check the song on reload:
// a link (even in a tab opened with a copy of sessionStorage) isn't a request to recover it.
const KEY = 'jukebox:surface'

// Same budget per track: 32K characters in a song, 64K on the faceplate.
function valid(raw, song, slots = 2) {
	if (!raw || raw.length > 16384 * slots) return null
	try {
		// The drafts of a song call the tracks parts, their older name.
		const { parts, tracks = parts, ...rest } = JSON.parse(raw)
		const d = { ...rest, tracks }
		// Reloading Home can ask which song the player left, never for a bare drawing here.
		if (song === undefined ? typeof d.song !== 'string' : d.song !== song) return null
		if (d.v === 1 && Array.isArray(d.tracks) && d.tracks.length >= 1 && d.tracks.length <= slots) return d
	} catch {}
	return null
}

export function surfaceDraft(song, tab = globalThis) {
	try {
		return valid(tab.sessionStorage.getItem(KEY), song)
	} catch {
		// Storage can be disabled or unreadable. The player still works.
		return null
	}
}

export function rememberSurface(song, tracks, editing, tab = globalThis) {
	try {
		if (tracks.length) tab.sessionStorage.setItem(KEY, JSON.stringify({ v: 1, song, parts: tracks, editing }))
		else if (surfaceDraft(song, tab)) tab.sessionStorage.removeItem(KEY)
	} catch {
		// A failed replacement mustn't bring an earlier, now erased drawing back.
		try {
			tab.sessionStorage.removeItem(KEY)
		} catch {}
	}
}

// The bare instrument has no song behind it, and one setup in this browser that every tab opens with.
// Null in place of the song keeps it apart from the drafts above.
const BARE = 'jukebox:bare-surface'
export const FACEPLATE_TRACKS = ['strum', 'steps', 'drums', 'bass']

export function bareDraft(tab = globalThis, legacy = false) {
	// Never start a new setup on an old link, or write an existing one over home.
	let key = legacy === 4 ? 'jukebox:bare-tracks:4' : legacy === 2 ? 'jukebox:bare-tracks' : BARE
	const read = () => {
		try {
			return tab.localStorage.getItem(key)
		} catch {
			return null
		}
	}
	// What the browser held when this tab last looked, and what this tab has on screen.
	const parse = (raw) => valid(raw, null, FACEPLATE_TRACKS.length)
	let kept = read()
	let draft = parse(kept)
	if (key !== BARE && !draft) {
		key = BARE
		kept = read()
		draft = parse(kept)
	}
	let mine = null
	const written = (tracks, editing) => JSON.stringify({ v: 1, song: null, tracks, editing, single: tracks.length === 1 || undefined })
	return {
		draft,
		// Identify this tab’s last setup, not a newer one another tab may already have written.
		// Include the tracks on screen too: if storage failed, the same empty slot can open different tracks.
		version: () => JSON.stringify([key, kept, mine]),
		current: () => parse(read()),
		// Opening the page isn't an edit: remember how it opened, to tell what has changed since.
		opened(tracks, editing) {
			mine = written(tracks, editing)
		},
		// The last edit wins. What changes by itself (a spark dying) never replaces another tab's newer edit.
		save(tracks, editing, edited) {
			const next = written(tracks, editing)
			if (next === mine || (!edited && read() !== kept)) return
			mine = kept = next
			try {
				tab.localStorage.setItem(key, next)
			} catch {
				// As above: better nothing than a drawing you erased.
				kept = null
				try {
					tab.localStorage.removeItem(key)
				} catch {}
			}
		},
	}
}
