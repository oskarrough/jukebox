// A browser draft has the same identity as a file, even while its title is changing.
import { kept } from '../../tools/keep-store.js'
import { drawing, importDrawing, legacyDrawing, legacySurface } from './surface-draft.js'

const DRAFTS = 'jukebox:drafts'
const MADE = 'jukebox:made'
export const LAST = 'jukebox:last-song'

export function load(key, fallback) {
	try {
		return JSON.parse(localStorage.getItem(key)) ?? fallback
	} catch {
		return fallback
	}
}
export function store(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value))
	} catch {}
}

// Four bars to play on. The chords tune the strings but don't play a note by themselves.
export const blank = (title) => `title ${title}
key Dm
tempo 96
reverb 0.38

pattern A
chords | Dm9 | Gm9 | C13 | Fmaj9 A7b9 |

loop A
`

// Everything here that imports (migrate, legacyDrawing, legacySurface, importDrawing, ?tracks links in address.js,
// `older` in tools/keep-store.js) can go at the end of January 2027: it rescues drafts and loops from before 30 December 2026.
// The old Home score and its drawing lived apart. Keep both originals as backups. A
// marker survives deleting or saving the copy, so neither action brings it back.
export function draftsFor(files, tracks = false) {
	const drafts = load(DRAFTS, {})
	// Your edits to a song that has since left music/ stay, as a song of your own.
	const made = [...new Set([...load(MADE, []), ...Object.keys(drafts)])].filter(
		(n) => typeof drafts[n] === 'string' && !Object.hasOwn(files, n),
	)
	const exists = (n) => Object.hasOwn(files, n) || made.includes(n)
	function migrate(count) {
		const key = count ? `jukebox:imported-tracks:${count}` : 'jukebox:imported-home'
		const done = load(key, null)
		if (done) return made.includes(done) ? done : null
		const surface = legacyDrawing(count)
		const initial = blank('Untitled')
		const old = load('jukebox:home-score', initial)
		const score = typeof old === 'string' ? old : initial
		if (!surface && (count || score === initial)) return null
		// Use a stable slot so a failed second write can be retried on reload.
		const base = count ? `recovered-${count}` : 'recovered'
		let name = base
		for (let i = 2; Object.hasOwn(files, name) || (Object.hasOwn(drafts, name) && drafts[name] !== score); i++) name = `${base}-${i}`
		const copied = !surface || importDrawing(name, surface)
		drafts[name] = score
		if (!made.includes(name)) made.push(name)
		store(DRAFTS, drafts)
		store(MADE, made)
		if (copied && load(DRAFTS, {})[name] === score && load(MADE, []).includes(name)) store(key, name)
		return name
	}
	const migrated = migrate(false)
	const linked = tracks && migrate(tracks)
	// The one drawing a tab used to share across named songs belongs only to
	// the song recorded on it. Never replay it after that song was discarded.
	const old = legacySurface()
	const song = old && (kept.origin(old.song)?.name ?? old.song)
	if (song && exists(song)) {
		try {
			const key = 'jukebox:imported-surface'
			if (!sessionStorage.getItem(key) && (drawing(song).draft || importDrawing(song, old))) sessionStorage.setItem(key, old.song)
		} catch {}
	}
	const last = load(LAST, null)
	const recent = last && exists(last.song) ? last : null
	return {
		drafts,
		made,
		linked,
		resume: recent ?? { song: migrated ?? (old && exists(old.song) ? old.song : made.at(-1)), view: 'surface' },
	}
}

// Write only the songs changed here. A tab still showing an older list mustn't
// forget a draft that another tab just made.
export function persist(files, texts, made, changed) {
	const drafts = load(DRAFTS, {})
	const order = new Set(load(MADE, []))
	for (const n of changed) {
		if (made.includes(n)) order.add(n)
		else order.delete(n)
		if (typeof texts[n] === 'string' && texts[n] !== files[n]) drafts[n] = texts[n]
		else delete drafts[n]
	}
	store(DRAFTS, drafts)
	store(MADE, [...order])
}
