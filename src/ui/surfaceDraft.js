// A single drawing setup follows the player between songs. Check the song once, at boot:
// a link (even in a tab opened with a copy of sessionStorage) isn't a request to recover it.
const KEY = 'jukebox:surface'

export function surfaceDraft(song, tab = globalThis) {
	try {
		const raw = tab.sessionStorage.getItem(KEY)
		if (!raw || raw.length > 32768) return null
		const d = JSON.parse(raw)
		if (d?.v === 1 && d.song === song && Array.isArray(d.parts) && d.parts.length >= 1 && d.parts.length <= 2) return d
	} catch {
		// Storage can be disabled or unreadable. The player still works.
	}
	return null
}

export function rememberSurface(song, parts, editing, tab = globalThis) {
	try {
		if (parts.length) tab.sessionStorage.setItem(KEY, JSON.stringify({ v: 1, song, parts, editing }))
		else if (surfaceDraft(song, tab)) tab.sessionStorage.removeItem(KEY)
	} catch {
		// A failed replacement mustn't bring an earlier, now erased drawing back.
		try {
			tab.sessionStorage.removeItem(KEY)
		} catch {}
	}
}
