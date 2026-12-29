// A single drawing setup follows the player between songs. Check the song once, at boot:
// a link (even in a tab opened with a copy of sessionStorage) isn't a request to recover it.
const KEY = 'jukebox:surface'

function valid(raw, song) {
	if (!raw || raw.length > 32768) return null
	try {
		// The drafts of a song call the tracks parts, their older name.
		const { parts, tracks = parts, ...rest } = JSON.parse(raw)
		const d = { ...rest, tracks }
		if (d.v === 1 && d.song === song && Array.isArray(d.tracks) && d.tracks.length >= 1 && d.tracks.length <= 2) return d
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
// The preview at /?tracks has its own, so neither ever changes what the other opens with.
const TRACKS = 'jukebox:bare-tracks'

export function bareDraft(tab = globalThis, preview = false) {
	const key = preview ? TRACKS : BARE
	const read = () => {
		try {
			return tab.localStorage.getItem(key)
		} catch {
			return null
		}
	}
	// What the browser held when this tab last looked, and what this tab has on screen.
	let kept = read()
	let mine = null
	const written = (tracks, editing) => JSON.stringify({ v: 1, song: null, tracks, editing })
	return {
		draft: valid(kept, null),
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
