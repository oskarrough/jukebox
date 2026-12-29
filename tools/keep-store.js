// Kept loops, by the song they were kept over, and the way back from a copy of one. They last as long as this
// tab: through a reload in its sessionStorage, or only until then if it has no room. The drawings are kept
// apart from them (src/ui/surface-draft.js), for every tab. src/ui/state.js loads this for a score too, so the
// check that needs the synth's sounds is in keep-check.js.
const KEY = 'jukebox:kept'

export function createKept(tab = globalThis) {
	// Song name → { loops, origin }. A loop is { place, passage, take, crackle }, `place` being its track's among
	// the song's; `origin` is what the song was copied from, { name, passage, title }.
	let songs = null
	// The loops a reload will bring back.
	let saved = new Set()

	function all() {
		if (songs) return songs
		songs = new Map()
		try {
			const read = JSON.parse(tab.sessionStorage.getItem(KEY))
			if (read?.v === 1) older(read)
			else if (read?.v === 2)
				for (const [name, { loops, origin }] of read.songs) songs.set(name, { loops: loops.filter(Boolean), origin: way(origin) })
		} catch {
			// Blocked, or not ours: as if nothing was kept.
			songs = new Map()
		}
		saved = new Set(loopsIn())
		return songs
	}
	// From when one drawing followed you between songs, and its tracks named their loops by id.
	function older({ loops, copy }) {
		let tracks = []
		try {
			tracks = JSON.parse(tab.sessionStorage.getItem('jukebox:surface')).parts ?? []
		} catch {}
		for (const { id, name, passage, take, crackle } of loops.filter(Boolean)) {
			const place = Math.max(
				0,
				tracks.findIndex((track) => track?.kept?.includes(id)),
			)
			at(name).loops.push({ place, passage, take, crackle })
		}
		if (typeof copy?.name === 'string') at(copy.name).origin = way(copy.from)
	}
	const way = (from) => (typeof from?.name === 'string' ? from : null)
	function at(name) {
		if (!all().has(name)) songs.set(name, { loops: [], origin: null })
		return songs.get(name)
	}
	const loopsIn = () => [...songs.values()].flatMap((song) => song.loops)

	function put(some) {
		const out = []
		for (const [name, { loops, origin }] of songs) {
			const fits = loops.filter((k) => some.has(k)).map(({ place, passage, take, crackle }) => ({ place, passage, take, crackle }))
			if (fits.length || origin) out.push([name, { loops: fits, origin }])
		}
		try {
			if (out.length) tab.sessionStorage.setItem(KEY, JSON.stringify({ v: 2, songs: out }))
			else tab.sessionStorage.removeItem(KEY)
			return true
		} catch {
			// What was there still is.
			return false
		}
	}
	// A loop there's no room for is left out, never at the cost of one already saved. One you discarded goes,
	// even if that takes the rest.
	function save() {
		const loops = loopsIn()
		const still = new Set(loops.filter((k) => saved.has(k)))
		if (!put(still) && still.size < saved.size) {
			try {
				tab.sessionStorage.removeItem(KEY)
			} catch {}
			if (!put(still)) still.clear()
		}
		for (const k of loops) if (!still.has(k) && !put(still.add(k))) still.delete(k)
		saved = still
	}

	return {
		loops: (name) => all().get(name)?.loops ?? [],
		// All of one song's loops. The other songs' stay.
		set(name, loops) {
			at(name).loops = loops
			save()
		},
		// Whether a reload will bring this loop back.
		safe: (loop) => saved.has(loop),
		origin: (name) => all().get(name)?.origin ?? null,
		copied(name, from) {
			at(name).origin = from
			save()
		},
		// The song has another name now. So does the way back to it.
		move(from, to) {
			if (from === to) return
			const song = all().get(from)
			songs.delete(from)
			songs.delete(to)
			if (song) songs.set(to, song)
			for (const other of songs.values()) if (other.origin?.name === from) other.origin = { ...other.origin, name: to }
			save()
		},
		// The song is gone: its loops, and the way back to it, which mustn't lead to a later song of that name.
		// Answers what `restore` needs.
		remove(name) {
			const song = all().get(name)
			songs.delete(name)
			const copies = [...songs.values()].filter((other) => other.origin?.name === name).map((copy) => ({ copy, origin: copy.origin }))
			for (const { copy } of copies) copy.origin = null
			save()
			return { name, song, copies }
		},
		restore({ name, song, copies }) {
			if (song) all().set(name, song)
			for (const { copy, origin } of copies) copy.origin ??= origin
			save()
		},
	}
}

export const kept = createKept()
