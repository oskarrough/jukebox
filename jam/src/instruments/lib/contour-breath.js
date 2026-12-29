// Contour's line as breaths, for a host that plays it with a sound of its own. An unbroken stretch is one
// breath, however often its pitch moves; a gap ends it and the next stretch is another. Nothing here makes sound.

// ys is Contour's state.ys: a height per slot, null where nothing is drawn. midiOf(y) is the pitch at a height.
// A breath is { slot, len, notes: [{ at, len, midi }] }: slot is where in the loop it starts, the rest counts
// slots from there. A line drawn across the seam is one breath that runs past the end of the loop, so never cut
// it there. A line with no gap at all has to breathe somewhere, and does once a loop, at the top.
export function breathsOf(ys, midiOf) {
	const n = ys.length
	const drawn = (s) => ys[(s + n) % n] != null
	const breaths = []
	for (let slot = 0; slot < n; slot++) {
		if (!drawn(slot) || drawn(slot - 1)) continue
		breaths.push(breathOver(ys, midiOf, slot))
	}
	return breaths.length || !drawn(0) ? breaths : [breathOver(ys, midiOf, 0)]
}

function breathOver(ys, midiOf, slot) {
	const n = ys.length
	const notes = []
	let len = 0
	for (; len < n && ys[(slot + len) % n] != null; len++) {
		const midi = midiOf(ys[(slot + len) % n])
		if (notes.at(-1)?.midi === midi) notes.at(-1).len++
		else notes.push({ at: len, len: 1, midi })
	}
	return { slot, len, notes }
}

// What's left of the breath sounding at a slot, for when Play lands inside one; null in a gap.
// n is the slots in the loop.
export function breathFrom(breaths, slot, n) {
	for (const b of breaths) {
		const cut = (slot - b.slot + n) % n
		if (cut >= b.len) continue
		const notes = b.notes
			.filter((x) => x.at + x.len > cut)
			.map((x) => {
				const at = Math.max(x.at, cut)
				return { at: at - cut, len: x.at + x.len - at, midi: x.midi }
			})
		return { slot, len: b.len - cut, notes }
	}
	return null
}

// The breath as the synth's events, slurred the way a score's ~ notes are, timed from its start. Playing the
// first plays them all; the others are there to show. Only the flute knows a slur: any other sound would hold
// the first pitch for the whole breath.
export function breathEvents(breath, { v = 0, vel = 0.6, slotDur }) {
	const run = breath.notes.map((x) => ({
		v,
		t: x.at * slotDur,
		d: x.len * slotDur,
		m: [x.midi],
		vel,
	}))
	// hidden, as in score.js: the run holds the events that hold it
	run.forEach((ev, i) => Object.defineProperty(ev, 'slur', { value: { run, i } }))
	return run
}
