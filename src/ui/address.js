// The page's addresses: what one asks the session for, and the one that links to what's playing.
// A song has its own, /song/konvoi; how the game places it rides along as ?kind=convoy&d=20&car=1,
// and on the surface the inspector's page as ?view=surface&panel=notes.
// ?guide has the song format guide open over it.
// Older links, /?song=konvoi and /jukebox, still open the same things.

// The song behind an address that names none.
export const FIRST = 'midnight-octet'

// What an address asks for. `dev` is the dev server, which also accepts the old drawing links.
export function read(pathname, search, dev = false) {
	const q = new URLSearchParams(search)
	const path = /^\/song\/([^/]+)\/?$/.exec(pathname)?.[1]
	let named = q.get('song')
	if (named === null && path) {
		try {
			named = decodeURIComponent(path)
		} catch {
			named = path
		}
	}
	// Old links can still name an existing setup. They never choose the number of keys.
	const legacy = dev && pathname === '/' && q.size === 1 && q.has('tracks')
	// /play/contour/flute shows a surface and a sound on the current song. The names are
	// as written; the faceplate knows which exist.
	const play = !q.size ? /^\/play\/([a-z]+)\/([a-z0-9_]+)\/?$/.exec(pathname) : null
	// /room/<id> is a shared loopjam: four open rings round the table over one short loop.
	const loopjam = /^\/room\/([a-z0-9][a-z0-9-]{2,31})\/?$/.exec(pathname)?.[1] ?? null
	return {
		resume: legacy || !!play || (!loopjam && pathname === '/' && !q.size),
		tracks: legacy && (q.get('tracks') === '4' ? 4 : 2),
		pair: play ? { surface: play[1], sound: play[2] } : null,
		loopjam,
		song: named ?? FIRST,
		// Without a song the address isn't a link to one, so nothing starts playing by itself.
		linked: named !== null,
		// A link to a song opens its score, as it always has.
		view: loopjam || q.get('view') === 'surface' || (named === null && !q.has('view')) ? 'surface' : 'score',
		game: q.has('kind') || q.has('d') || q.has('car'),
		kind: q.get('kind'),
		d: q.has('d') ? Number(q.get('d')) : null,
		car: q.get('car') === '1',
		room: q.get('room'),
		// The inspector's page, by its name in small letters: notes, mix, clock-beat. It knows which exist.
		panel: /^[a-z0-9-]+$/.test(q.get('panel') ?? '') ? q.get('panel') : null,
		guide: q.has('guide'),
	}
}

// The address for what's playing.
export function write(now) {
	if (now.loopjam) return `/room/${now.loopjam}`
	if (now.pair && now.view === 'surface' && !now.panel && !now.game && !now.guide) return `/play/${now.pair.surface}/${now.pair.sound}`
	const q = new URLSearchParams()
	if (now.view === 'surface') q.set('view', now.view)
	if (now.view === 'surface' && now.panel) q.set('panel', now.panel)
	if (now.room) q.set('room', now.room)
	if (now.game) {
		q.set('kind', now.kind)
		if (String(now.d) !== '4') q.set('d', String(now.d))
		if (now.car) q.set('car', '1')
	}
	const path = `/song/${encodeURIComponent(now.song)}`
	// A bare word at the end, not guide=.
	const asked = [...(q.size ? [q] : []), ...(now.guide ? ['guide'] : [])].join('&')
	return asked ? `${path}?${asked}` : path
}
