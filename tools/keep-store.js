// Kept loops through a reload, in this tab only. Beside the drawings' draft (src/ui/surfaceDraft.js), not in
// it: a long loop must never cost you your drawings. Each track's draft names its loops by id (recovery.js).
import { sounds } from './instrument.js'
import { toScore } from './keep-score.js'

const KEY = 'jukebox:kept'

// `loops` are { id, name, passage, take, crackle }, and `copy` what keep-aside.js needs to put things back.
// False if the browser won't hold them. Then it holds none: an old one mustn't outlive its Discard.
export function writeKept({ loops, copy }, tab = globalThis) {
	try {
		if (!loops.length && !copy) tab.sessionStorage.removeItem(KEY)
		else {
			const saved = loops.map(({ id, name, passage, take, crackle }) => ({ id, name, passage, take, crackle }))
			tab.sessionStorage.setItem(KEY, JSON.stringify({ v: 1, loops: saved, copy }))
		}
		return true
	} catch {
		try {
			tab.sessionStorage.removeItem(KEY)
		} catch {}
		return false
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
		return [{ id, name, passage, take, crackle: crackle === true, score: toScore(take) }]
	} catch {
		return []
	}
}
