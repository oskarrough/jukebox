// Kept loops through a reload, in this tab only. Beside the drawings' draft (src/ui/surface-draft.js), not in
// it: a long loop must never cost you your drawings. Each track's draft names its loops by id (recovery.js).
import { sounds } from './instrument.js'
import { joinBreaths } from './keep.js'
import { toScore } from './keep-score.js'

const KEY = 'jukebox:kept'

// The most a drawings' draft can be (surface-draft.js), in characters. A new loop has to leave it that much.
const ROOM = 'x'.repeat(32768)

// `loops` are { id, name, passage, take, crackle }, and `copy` what keep-aside.js needs to put things back.
// Answers the ids a reload will bring back. A loop there's no room for is left out, never at the cost of one
// already saved; one that isn't in `loops` any more was discarded, and goes even if that takes the rest.
export function writeKept({ loops, copy }, tab = globalThis) {
	const before = savedIds(tab)
	const saved = loops.filter((k) => before.includes(k.id))
	// A write that fails leaves what was there.
	if (!put(saved, copy, tab) && saved.length < before.length) {
		put([], null, tab)
		put(saved, copy, tab)
	}
	for (const loop of loops) if (!saved.includes(loop) && hasRoom(() => put([...saved, loop], copy, tab), tab)) saved.push(loop)
	return savedIds(tab)
}

function put(loops, copy, tab) {
	try {
		if (!loops.length && !copy) tab.sessionStorage.removeItem(KEY)
		else {
			const saved = loops.map(({ id, name, passage, take, crackle }) => ({ id, name, passage, take, crackle }))
			tab.sessionStorage.setItem(KEY, JSON.stringify({ v: 1, loops: saved, copy }))
		}
		return true
	} catch {
		return false
	}
}

// Whether `write` succeeds with ROOM to spare.
function hasRoom(write, tab) {
	const key = `${KEY}-room`
	try {
		tab.sessionStorage.setItem(key, ROOM)
		const fits = write()
		tab.sessionStorage.removeItem(key)
		return fits
	} catch {
		return false
	}
}

function savedIds(tab) {
	try {
		return JSON.parse(tab.sessionStorage.getItem(KEY)).loops.map((k) => k.id)
	} catch {
		return []
	}
}

// What was written, less anything that couldn't be played. Each loop comes with its `score` (toScore's).
export function readKept(tab = globalThis) {
	try {
		const { v, loops, copy } = JSON.parse(tab.sessionStorage.getItem(KEY)) ?? {}
		if (v !== 1) return { loops: [], copy: null }
		return { loops: loops.flatMap(whole), copy: typeof copy?.name === 'string' && typeof copy.from?.name === 'string' ? copy : null }
	} catch {
		// Blocked, or not ours: as if nothing was kept.
		return { loops: [], copy: null }
	}
}

const seconds = (x) => Number.isFinite(x) && x >= 0
function whole(loop) {
	try {
		const { id, name, passage, take, crackle } = loop
		const { intro, loop: turn, voices } = take
		const plays = voices.every((v) => sounds.some((s) => s.inst === v.inst && s.drum === v.drum) && seconds(v.vol))
		const sounding = turn.events.every(
			({ v, t, d, vel, m }) =>
				voices[v] &&
				seconds(t) &&
				t < turn.dur &&
				seconds(d) &&
				seconds(vel) &&
				(voices[v].drum || (m.length > 0 && m.every(Number.isFinite))),
		)
		const named = Number.isInteger(id) && typeof name === 'string' && typeof passage === 'string'
		if (!named || !plays || !sounding || !turn.events.length || intro.events.length || !seconds(intro.dur)) return []
		joinBreaths(take)
		// Each note of a breath takes over from the one before.
		const touching = ({ slur, t, v }) => {
			const from = slur?.run[slur.i - 1]
			return !from || (from.v === v && Math.abs(from.t + from.d - t) < 1e-6)
		}
		if (!turn.events.every(touching)) return []
		return [{ id, name, passage, take, crackle: crackle === true, score: toScore(take) }]
	} catch {
		return []
	}
}
