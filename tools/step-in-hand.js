// A note your Steps drawing played, taken in hand so its step can be moved from where you heard it.
// Only while that note is still the drawing: the track under your hands, on the sheet and meter it
// played from, over the same song, not erased or changed since, and not standing behind a kept loop.
// What already sounded is never touched: this moves the step, and the next pass plays what it holds.
import { clamp } from '../jam/src/instruments/lib/util.js'

// Steps has fifteen rows, bottom to top.
const TOP = 14

// `degree(row, octave)` is the key's pitch for a row. `now()` is where the player is: { track, the one
// under their hands; song; beats, the meter; fits, whether Steps can play over the song;
// stands(track), whether a kept loop plays in that track's place }.
export function createStepInHand({ degree, now }) {
	// { track, step, beats } or null.
	let held = null
	const sheet = ({ track }) => track.surfaces.steps.surface
	const cell = (h) => sheet(h).state.s[h.step]
	const pitch = (track, row) => degree(row, track.surfaces.steps.params.octave + 1)
	// Asked again before every change.
	function there({ track, beats }) {
		const at = now()
		return track === at.track && at.fits && beats === at.beats && track.active.id === 'steps' && !at.stands(track)
	}
	// The sheet draws the ring only while the step still has a note. Check on edits as well as on ↑↓.
	const valid = () => !!held && there(held) && !!cell(held)
	function letGo() {
		if (held) sheet(held).mark(null)
		held = null
	}
	return {
		get held() {
			return held
		},
		// Whether `note` is one the step in hand sounded.
		is: (note) => !!held && note.track === held.track && note.surface === 'steps' && note.step === held.step && note.beats === held.beats,
		// Takes the step behind `note` in hand and rings it on its sheet. False when the note isn't the
		// drawing any more, and then whatever was in hand is put down.
		hold(note) {
			letGo()
			const { track, step } = note
			if (note.surface !== 'steps' || step == null || note.over !== now().song) return false
			const next = { track, step, beats: note.beats }
			if (!there(next) || !cell(next) || pitch(track, cell(next)[0]) !== note.midi) return false
			held = next
			sheet(next).mark(step)
			return true
		},
		letGo,
		valid,
		// Moves the step in hand by `by` rows; it keeps its place, length, loudness and fog. Answers the
		// pitch it holds now, false if it had to be left alone (and is put down), null with none in hand.
		nudge(by) {
			if (!held) return null
			if (!valid()) {
				letGo()
				return false
			}
			const st = cell(held)
			st[0] = clamp(st[0] + by, 0, TOP)
			return pitch(held.track, st[0])
		},
	}
}
