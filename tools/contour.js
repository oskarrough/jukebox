// A flute plays the whole line on the first attack. The take still needs each change of pitch,
// with the height, sound and slot it had when we gave the line to the synth.
import { fromMidi, prefersFlats } from '../src/key.js'

export function playContour(gesture, key, start, pending, play) {
	const { track } = gesture
	const first = track.note(gesture, key, start)
	play(track, first, first.time)
	// Resolved events in pending are for display only: crossings never plays them again.
	pending.push(first)
	const run = first.event.slur?.run
	if (!run) return
	const { ys } = track.active.surface.state
	for (let i = 1; i < run.length; i++) {
		const event = run[i]
		const { slot, at, midi, duration } = first.notes[i]
		const label = fromMidi(midi, prefersFlats(key))
		pending.push({ ...first, event, slot, step: slot, y: ys[slot], midi, duration, time: first.time + at, label, title: label })
	}
}

// Edits can cut a line on a future step. Leave what will sound before that point,
// but don't let an unheard end of a phrase turn up on the roll under the next sound.
export function cutContour(track, time, pending, recent) {
	const here = (n) => n.track === track && n.surface === 'contour'
	for (let i = pending.length - 1; i >= 0; i--) {
		const n = pending[i]
		if (!here(n)) continue
		if (n.time >= time - 1e-6) pending.splice(i, 1)
		else n.event.d = Math.min(n.event.d, time - n.time)
	}
	const last = recent.find(here)
	if (!last || last.time >= time || last.time + last.event.d <= time) return false
	last.event.d = time - last.time
	return true
}
