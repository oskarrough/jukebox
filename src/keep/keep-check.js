// A kept loop read back from the tab (keep-store.js), made ready to play, or refused if it couldn't be.
import { sounds } from '../track/instrument.js'
import { joinBreaths } from './keep.js'
import { toScore } from './keep-score.js'

const seconds = (x) => Number.isFinite(x) && x >= 0

// Gives the loop its `score` (toScore's). One that has it was kept or checked on this page.
export function checkLoop(loop) {
	if (loop.score) return true
	try {
		const { place, passage, take } = loop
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
		const placed = Number.isInteger(place) && typeof passage === 'string'
		if (!placed || !plays || !sounding || !turn.events.length || intro.events.length || !seconds(intro.dur)) return false
		joinBreaths(take)
		// Each note of a breath takes over from the one before.
		const touching = ({ slur, t, v }) => {
			const from = slur?.run[slur.i - 1]
			return !from || (from.v === v && Math.abs(from.t + from.d - t) < 1e-6)
		}
		if (!turn.events.every(touching)) return false
		loop.score = toScore(take)
		return true
	} catch {
		return false
	}
}
