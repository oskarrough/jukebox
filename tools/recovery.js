import { W } from '../src/surfaces/tide.js'
import { DISABLED_SOUNDS } from '../src/instruments.js'
import { FACEPLATE_TRACKS } from '../src/ui/surface-draft.js'
import { createInstrument, sounds } from './instrument.js'
import { pages } from './steps.js'
import { rowLayout, validSetting } from './surfaces.js'

// Four 400-point scribbles in a 64 KiB draft. Each point is 12 bytes (16 characters):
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

export function snapshot({ instrument, surfaces, level, muted, tones, robot }) {
	const { surface, chosen, row, rows } = instrument
	return {
		surface,
		sound: chosen?.inst ?? null,
		row,
		rows: rows.map((v) => v.inst),
		level,
		muted,
		tones,
		...(robot && { robot }),
		drawings: Object.fromEntries(
			Object.values(surfaces).map(({ id, surface, params }) => [
				id,
				{ state: id === 'scribble' ? { pts: pack(surface.state.pts) } : (surface.snapshot?.() ?? surface.state), params },
			]),
		),
	}
}

// One seat over the wire: only the active surface's state and params, with no `drawings` key so
// The relay (src/room-protocol.js) carries it untouched.
export function seatSnapshot(track) {
	const { surface, chosen, row, rows } = track.instrument
	const { id, surface: inst, params } = track.active
	return {
		surface,
		sound: chosen?.inst ?? null,
		row,
		rows: rows.map((v) => v.inst),
		level: track.level,
		muted: track.muted,
		bars: track.bars ?? null,
		tones: track.tones,
		state: id === 'scribble' ? { pts: pack(inst.state.pts) } : (inst.snapshot?.() ?? inst.state),
		params: { ...params },
	}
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

const validPages = (valid, bars) => (state) =>
	valid(state, bars * 16) && pages.every(({ name, beats, steps }) => state[name] === undefined || valid(state[name], bars * beats * steps))

// What a robot was handed (robot.js), or null for a track a person plays.
function robotOf(robot) {
	const { from, motif } = robot ?? {}
	const good =
		Number.isInteger(from) &&
		typeof motif?.drums === 'boolean' &&
		int(motif.steps, 24, 64) &&
		Array.isArray(motif.notes) &&
		motif.notes.length > 0 &&
		motif.notes.length <= (motif.drums ? 96 : 32) &&
		motif.notes.every((n) => tuple(n, 3) && int(n[0], 0, motif.steps - 1) && int(n[1], ...(motif.drums ? [0, 2] : [-30, 40])) && unit(n[2]))
	return good ? { from, motif } : null
}

// setState accepts older formats too. Only feed it the shapes our sheets actually write.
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
	bass: validPages(bassLoop, 4),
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
	steps: validPages(stepBar, 1),
	drums: validPages(drumLoop, 4),
	strum: validPages(strumLoop, 4),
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
	track.muted = muted
	track.robot = robotOf(data.robot)
	// Drafts from before these were kept have none.
	track.restoreTones(data.tones)
	return true
}

export function applySeatSnapshot(track, data) {
	if (!data || typeof data !== 'object') return false
	const { surface, row, rows, level, muted, state, params } = data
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
	const slot = track.surfaces[surface]
	const unpacked = surface === 'scribble' ? unpack(state?.pts) : state
	if (!unpacked || (surface !== 'scribble' && !valid[surface](unpacked))) return false
	for (const [key, spec] of Object.entries(slot.specs)) {
		const x = params?.[key]
		if (validSetting(x, spec)) slot.params[key] = x
	}
	if (slot.surface.restore) slot.surface.restore(unpacked)
	else slot.surface.setState(unpacked)
	track.instrument = createInstrument(surface, row, rows.map(sound), chosen)
	track.level = level
	track.muted = muted
	track.robot = robotOf(data.robot)
	track.bars = [1, 2, 4, 8].includes(data.bars) ? data.bars : null
	track.restoreTones(data.tones)
	return true
}

// Every song starts with Strum and Steps. Keep the slots you left, even a single blank one.
export function recover(store, newTrack, demoSound) {
	const { draft } = store
	const mine = FACEPLATE_TRACKS.slice(0, draft?.tracks.length ?? 2).map((surface, i) => {
		const name = `Track ${i + 1}`
		const track = newTrack(name, surface, i)
		const data = draft?.tracks[i]
		// A damaged drawing starts fresh in its own slot. Never shift the others.
		return draft && (!data || !restore(track, data)) ? newTrack(name, surface, i) : track
	})
	let editing = int(draft?.editing, 0, mine.length - 1) ? mine[draft.editing] : mine[0]
	// No chord row to tune Strum. Start a fresh demo on its Steps track instead.
	if (!draft && demoSound) {
		editing = mine.find((track) => track.active.id === 'steps')
		if (!DISABLED_SOUNDS.has(demoSound.inst)) editing.instrument = editing.instrument.change({ sound: demoSound })
	}
	function add() {
		const surface = FACEPLATE_TRACKS[mine.length]
		if (!surface) return
		const track = newTrack(`Track ${mine.length + 1}`, surface, mine.length)
		mine.push(track)
		return track
	}

	// A link temporarily replaces the instrument in hand. Follow the track, not its number:
	// another track can be deleted while the link is showing.
	let link = null
	const look = (track) => JSON.stringify(snapshot(track))
	const kept = (track) => (track === link?.track ? { ...track, instrument: link.before } : track)
	const setup = () => mine.map((track) => snapshot(kept(track)))
	store.opened(setup(), mine.indexOf(editing))
	// A clip stays in this document, and belongs only to the setup we left, not a newer edit in another tab.
	if (store.clips) {
		const same = store.clips.version === store.version()
		for (const [i, sample] of store.clips.clips.entries()) {
			if (!sample) continue
			const track = mine[i]
			if (same && track && !rowLayout(track.active.id)) track.instrument = track.instrument.change({ sample })
			else sample.dispose()
		}
		store.clips = null
	}
	return {
		mine,
		editing,
		add,
		remember(edited, track = editing) {
			// A clip isn't in the snapshot, but dropping one is a change all the same.
			if (edited && link) {
				const changed = track === link.track && (track.instrument.sample || look(track) !== link.look)
				if (changed || !mine.includes(link.track)) {
					link.before.sample?.dispose()
					link = null
				}
			}
			store.save(setup(), Math.max(0, mine.indexOf(track)), edited)
		},
		stashClips() {
			const clips = mine.map((track) => kept(track).instrument.sample)
			store.clips = clips.some(Boolean) ? { version: store.version(), clips } : null
		},
		opened(track, before) {
			link = { track, before: link?.before ?? before, look: look(track) }
		},
		get linked() {
			return link?.track ?? null
		},
		leaveLink() {
			const before = link?.before
			link = null
			return before
		},
	}
}
