import { W } from '../jam/src/instruments/tide.js'
import { bareDraft, FACEPLATE_TRACKS, rememberSurface } from '../src/ui/surface-draft.js'
import { createInstrument, sounds } from './instrument.js'
import { rowLayout, validSetting } from './surfaces.js'

// Jam's state is the drawing itself. Swarm's `flies` are edited path templates and phases,
// never the positions, trails or flashes computed for a frame.
function drawn({ surfaces }) {
	return surfaces.swarm.surface.state.flies != null || Object.values(surfaces).some((sheet) => sheet.surface.drawn?.() ?? sheet.count())
}

// Loops kept from a track are worth as much as its drawings, which you may have cleared since.
const worthKeeping = (track) => drawn(track) || !!track.kept?.length

// Two 400-point scribbles in a 32 KiB draft. Each point is 12 bytes (16 characters):
// keep y exact, even a hair either side of a pitch boundary. x, the scan into a clip of
// at most 5 s, loses at most 0.25 µs. A stroke head carries its grain in whole ms;
// 1 is a head using the default, 0 a continuation. Never save the scanned audio.
const SCANS = 10_000_001
function pack(pts) {
	const bytes = new Uint8Array(pts.length * 12)
	const data = new DataView(bytes.buffer)
	pts.forEach(([x, y, head, grain], i) => {
		const ms = head ? (grain == null ? 1 : Math.round(grain * 1000)) : 0
		data.setUint32(i * 12, ms * SCANS + Math.round(x * (SCANS - 1)))
		data.setFloat64(i * 12 + 4, y)
	})
	return btoa(String.fromCharCode(...bytes))
}
function unpack(text) {
	if (typeof text !== 'string' || text.length > 6400 || text.length % 16 || /[^A-Za-z0-9+/]/.test(text)) return null
	const bytes = Uint8Array.from(atob(text), (s) => s.charCodeAt(0))
	const data = new DataView(bytes.buffer)
	const pts = []
	for (let i = 0; i < bytes.length; i += 12) {
		const code = data.getUint32(i)
		const x = (code % SCANS) / (SCANS - 1),
			y = data.getFloat64(i + 4),
			ms = Math.floor(code / SCANS)
		if (!unit(y) || (!ms && !i) || (ms > 1 && !int(ms, 22, 320))) return null
		pts.push(ms > 1 ? [x, y, 1, ms / 1000] : [x, y, ms])
	}
	return { pts }
}

function snapshot({ instrument, surfaces, level, muted, tones, resting, kept }) {
	const { surface, chosen, row, rows } = instrument
	return {
		surface,
		sound: chosen?.inst ?? null,
		row,
		rows: rows.map((v) => v.inst),
		level,
		// Muted only while a copy is open (keep-aside.js) isn't muted by you.
		muted: muted && !resting,
		...(resting && { resting }),
		...(kept?.length && { kept }),
		tones,
		drawings: Object.fromEntries(
			Object.values(surfaces).map(({ id, surface, params }) => [
				id,
				{ state: id === 'scribble' ? { pts: pack(surface.state.pts) } : (surface.snapshot?.() ?? surface.state), params },
			]),
		),
	}
}

export function remember(song, mine, editing, tab) {
	// Browsing sounds and adding a blank track aren't drawings. Clearing the last one forgets the setup.
	const tracks = mine.filter(worthKeeping)
	rememberSurface(song, tracks.map(snapshot), Math.max(0, tracks.indexOf(editing)), tab)
}

const int = (x, min, max) => Number.isInteger(x) && x >= min && x <= max
const unit = (x) => Number.isFinite(x) && x >= 0 && x <= 1
const tuple = (a, n) => Array.isArray(a) && a.length === n
const sound = (name) => sounds.find((v) => v.inst === name)

const stepBar = (state, size) =>
	state?.v === 2 &&
	state.len === size &&
	tuple(state.s, size) &&
	state.s.every(
		(n) =>
			n === 0 ||
			((tuple(n, 4) || tuple(n, 5)) &&
				int(n[0], 0, 14) &&
				int(n[1], 1, size) &&
				int(n[2], 0, 9) &&
				int(n[3], 0, 9) &&
				(n.length === 4 || int(n[4], 0, 3))),
	)

const drumLoop = (state, size) =>
	tuple(state?.hits, size) &&
	state.hits.every((m) => int(m, 0, 7)) &&
	tuple(state.vel, size) &&
	state.vel.every((a) => tuple(a, 3) && a.every((x) => int(x, 1, 9)))

const strumLoop = (state, size) =>
	Array.isArray(state?.hits) &&
	state.hits.length <= 96 &&
	state.hits.every((h) => (tuple(h, 3) || (tuple(h, 4) && h[3] === 1)) && int(h[0], 0, size - 1) && int(h[1], 0, 5) && unit(h[2]))

// The knot changes len without changing the written cells until the next stroke.
const bassLoop = (state, size) =>
	typeof state?.riff === 'string' &&
	state.riff.length <= size &&
	/^[.0-7]+$/.test(state.riff) &&
	state.ink === '0'.repeat(state.riff.length) &&
	(state.len === undefined || int(state.len, 1, size))

// setState accepts Jam's older formats too. Only feed it the shapes our sheets actually write.
const valid = {
	sweep: ({ auto }) => tuple(auto, 64) && auto.every((a) => a === null || (tuple(a, 2) && a.every(unit))),
	bloom: ({ ys, fs }) => tuple(ys, 64) && ys.every((y) => y === null || unit(y)) && tuple(fs, 64) && fs.every((y) => y === null),
	drift: ({ stones }) => Array.isArray(stones) && stones.length <= 5 && stones.every((s) => unit(s?.x) && unit(s.y)),
	contour: ({ ys, w }) => w === undefined && tuple(ys, 64) && ys.every((y) => y === null || unit(y)),
	embers: ({ sparks }) =>
		Array.isArray(sparks) &&
		sparks.length <= 48 &&
		sparks.every((sp) => int(sp?.s, 0, 63) && unit(sp.x) && unit(sp.y) && sp.y <= 0.85 && int(sp.born, -1e9, -1) && int(sp.id, 1, 1e9)) &&
		new Set(sparks.map((sp) => sp.id)).size === sparks.length,
	gears: ({ gears }) => tuple(gears, 3) && gears.every((g) => int(g?.k, 0, 16) && int(g.rot, 0, 15)),
	tide: ({ tide, ink }) => typeof tide === 'string' && tide.length === W && /^[.0-9a-zA-Z]+$/.test(tide) && ink === '0'.repeat(W),
	bass: (state) => bassLoop(state, 64) && (state.waltz === undefined || bassLoop(state.waltz, 48)),
	bell: ({ marbles }) => {
		if (typeof marbles !== 'string') return false
		if (!marbles) return true
		const drops = marbles.split(';')
		return (
			drops.length <= 32 &&
			drops.every((drop) => {
				const fields = drop.split(',')
				return fields.length === 4 && fields[3] === '0' && fields.slice(0, 3).every((x) => x !== '' && unit(Number(x)))
			})
		)
	},
	orbits: ({ planets }) =>
		Array.isArray(planets) &&
		planets.length <= 10 &&
		planets.every((p) => unit(p?.r) && p.r >= 0.15 && Number.isFinite(p.a) && p.a >= -8 && p.a <= 1 && unit(p.m)),
	swarm: ({ wires, flies }) =>
		Array.isArray(wires) &&
		wires.length <= 8 &&
		wires.every((w) => tuple(w, 4) && w.every(unit)) &&
		(flies == null ||
			(Array.isArray(flies) &&
				flies.length <= 24 &&
				flies.every((f) => tuple(f, 3) && int(f[0], 0, 23) && Number.isFinite(f[1]) && Number.isFinite(f[2])))),
	steps: (state) => stepBar(state, 16) && (state.waltz === undefined || stepBar(state.waltz, 12)),
	drums: (state) => drumLoop(state, 64) && (state.waltz === undefined || drumLoop(state.waltz, 48)),
	strum: (state) => strumLoop(state, 64) && (state.waltz === undefined || strumLoop(state.waltz, 48)),
}

function restore(track, data) {
	const { surface, row, rows, level, muted, drawings } = data
	if (
		typeof surface !== 'string' ||
		!Object.hasOwn(track.surfaces, surface) ||
		!int(row, 0, 2) ||
		!tuple(rows, 3) ||
		!rows.every(sound) ||
		!unit(level) ||
		typeof muted !== 'boolean'
	)
		return false
	const chosen = data.sound === null ? null : sound(data.sound)
	if (chosen === undefined) return false
	for (const { id, surface, specs, params } of Object.values(track.surfaces)) {
		const saved = drawings?.[id]
		// Earlier drafts contain only the original four drawings. A missing active drawing is never valid.
		if (saved === undefined && id !== data.surface && !['swarm', 'steps', 'drums', 'strum'].includes(id)) continue
		const state = id === 'scribble' ? unpack(saved?.state?.pts) : saved?.state
		if (!state || (id !== 'scribble' && !valid[id](state))) return false
		for (const [key, spec] of Object.entries(specs)) {
			const x = saved.params?.[key]
			if (validSetting(x, spec)) params[key] = x
		}
		if (surface.restore) surface.restore(state)
		else surface.setState(state)
	}
	track.instrument = createInstrument(surface, row, rows.map(sound), chosen)
	track.level = level
	track.resting = data.resting === true
	track.muted = muted || track.resting
	track.kept = Array.isArray(data.kept) ? data.kept.filter(Number.isInteger) : []
	// Drafts from before these were kept have none.
	track.restoreTones(data.tones)
	return true
}

// `blank` is for the bare instrument, where a setup is kept even with nothing drawn: the surface each track
// starts on. One that can't be read starts again in its own place, and the others stay in theirs.
export function recover(draft, newTrack, blank) {
	const mine = []
	let editing
	for (const [i, data] of draft?.tracks.entries() ?? []) {
		let track = newTrack('Your track', 'swarm')
		const good = data && restore(track, data)
		if (blank && !good) track = newTrack('Your track', blank[i])
		else if (!good || !(blank || worthKeeping(track))) continue
		mine.push(track)
		if (i === draft.editing) editing = track
	}
	for (const surface of (blank ?? ['swarm']).slice(mine.length)) mine.push(newTrack('Your track', surface))
	if (mine.length > 1) for (const [i, track] of mine.entries()) track.name = `Track ${i + 1}`
	function add() {
		if (!blank && mine.length > 1) return
		const surface = blank ? FACEPLATE_TRACKS[mine.length] : rowLayout(mine[0].active.id) ? 'steps' : 'drums'
		if (!surface) return
		mine[0].name = 'Track 1'
		const track = newTrack(`Track ${mine.length + 1}`, surface)
		mine.push(track)
		return track
	}
	return { mine, editing: editing ?? mine[0], add }
}

// Start with two keys. Added tracks come back in their own places, even when blank.
export function recoverBare(newTrack, tab, legacy = false) {
	const store = bareDraft(tab, legacy)
	const blank = FACEPLATE_TRACKS.slice(0, Math.max(store.draft?.single ? 1 : 2, store.draft?.tracks.length ?? 0))
	const { mine, editing, add } = recover(store.draft, newTrack, blank)
	const first = FACEPLATE_TRACKS.map((surface, i) => mine[i]?.instrument ?? createInstrument(surface))
	const at = (track) => Math.max(0, mine.indexOf(track))
	// The track a link's surface and sound are showing on, until you change something there yourself.
	let link = null
	const look = (track) => JSON.stringify(snapshot(track))
	// What the browser keeps for this track now, to go back to when a link is left: its surface, its
	// row and sounds, and whether its sound was ever picked. The drawings stay as they are.
	function home(track) {
		const kept = store.current()?.tracks[at(track)]
		if (!kept) return first[at(track)]
		const { surface, row, rows } = kept
		const chosen = kept.sound === null ? null : sound(kept.sound)
		const fits = Object.hasOwn(track.surfaces, surface) && int(row, 0, 2) && tuple(rows, 3) && rows.every(sound) && chosen !== undefined
		return fits ? createInstrument(surface, row, rows.map(sound), chosen) : first[at(track)]
	}
	// Whatever you do on another track, a link's choice isn't kept in place of yours.
	const setup = () => mine.map((track) => snapshot(track === link?.track ? { ...track, instrument: home(track) } : track))
	store.opened(setup(), at(editing))
	return {
		mine,
		editing,
		add,
		home,
		version: store.version,
		remember(edited, track) {
			// A clip isn't in what's kept, but dropping one is a change all the same.
			if (edited && link && track === link.track && (look(track) !== link.look || track.instrument.sample !== link.sample)) link = null
			store.save(setup(), at(track), edited)
		},
		// A link chose the surface and sound, not the player: nothing to keep yet.
		opened: (track) => (link = { track, look: look(track), sample: track.instrument.sample }),
		get linked() {
			return link?.track ?? null
		},
		left: () => (link = null),
	}
}
