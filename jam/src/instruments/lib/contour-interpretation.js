// What Contour's line means to the sound that plays it, for a host with sounds of its own. One drawing, three
// interpretations. Playing and drawing both read interpret(), so what you see marked is what you hear.
//   breath     an unbroken line is one breath, however often its pitch moves; a gap ends it
//   notes      one strike for each pitch the line comes to, held until it leaves it
//   landings   a hit where a line starts and at the bottom of each hill, however high or steep
// Nothing here makes sound.

// Only the flute knows a slur: any other sound would hold the first pitch for the whole breath.
export const interpretationOf = (voice) =>
	voice.drum ? 'landings' : voice.inst === 'flute' ? 'breath' : 'notes'

// ys is Contour's state.ys: a height per slot, 0 at the top, null where nothing is drawn. midiOf(y) is the pitch
// at a height. Gives what sounds, in loop order: { slot, len }, with midi for a note, and for a breath
// notes: [{ at, len, midi }] counted from its start. A line over the seam runs past the end of the loop. A line
// with no gap at all has to start somewhere, and does once a loop, at the top.
export function interpret(ys, interpretation, midiOf) {
	if (interpretation === 'landings') return landingsOf(ys)
	const breaths = linesOf(ys).map((line) => ({ ...line, notes: runsOf(ys, line, midiOf) }))
	return interpretation === 'breath' ? breaths : strikesOf(breaths, ys.length)
}

// Unbroken stretches of line.
function linesOf(ys) {
	const n = ys.length
	const drawn = (s) => ys[(s + n) % n] != null
	const lines = []
	for (let slot = 0; slot < n; slot++) {
		if (!drawn(slot) || drawn(slot - 1)) continue
		let len = 1
		while (drawn(slot + len)) len++
		lines.push({ slot, len })
	}
	return lines.length || !drawn(0) ? lines : [{ slot: 0, len: n }]
}

function runsOf(ys, { slot, len }, midiOf) {
	const runs = []
	for (let at = 0; at < len; at++) {
		const midi = midiOf(ys[(slot + at) % ys.length])
		if (runs.at(-1)?.midi === midi) runs.at(-1).len++
		else runs.push({ at, len: 1, midi })
	}
	return runs
}

function strikesOf(breaths, n) {
	const strikes = breaths.flatMap((b) =>
		b.notes.map(({ at, len, midi }) => ({ slot: (b.slot + at) % n, len, midi })),
	)
	// a pitch held over the seam of a line with no gap is one note, not two
	const last = strikes.at(-1)
	if (breaths[0]?.len === n && strikes.length > 1 && last.midi === strikes[0].midi)
		last.len += strikes.shift().len
	return strikes.sort((a, b) => a.slot - b.slot)
}

// How far a line has to fall and rise again, in heights of the sheet, to have landed: more than a hand shakes.
const SHAKE = 0.05
// a valley is flat to within this
const FLAT = 0.002
// a dip this soon after a line starts is part of its start
const START = 2

function landingsOf(ys) {
	const hits = []
	for (const { slot, len } of linesOf(ys)) {
		const y = (at) => ys[(slot + at) % ys.length]
		const land = (at) => hits.push({ slot: (slot + at) % ys.length, len: 1 })
		land(0)
		let peak = y(0) // the highest since the last landing
		let low = null // where it has come down to since, once that's further than a shake
		for (let at = 1; at < len; at++) {
			if (low === null) {
				peak = Math.min(peak, y(at))
				if (y(at) - peak > SHAKE) low = at
			} else if (y(at) > y(low) + FLAT) low = at
			else if (y(low) - y(at) > SHAKE) {
				// a line with no gap is near its start again at its end
				const near = len === ys.length ? Math.min(low, len - low) : low
				if (near > START) land(low)
				peak = y(at)
				low = null
			}
		}
	}
	return hits.sort((a, b) => a.slot - b.slot)
}

// What's left at a slot of the breath or note sounding there, for when Play lands inside it; null in a gap.
// n is the slots in the loop.
export function remainder(parts, slot, n) {
	for (const p of parts) {
		const cut = (slot - p.slot + n) % n
		if (cut >= p.len) continue
		const left = { ...p, slot: (p.slot + cut) % n, len: p.len - cut }
		if (p.notes)
			left.notes = p.notes
				.filter((x) => x.at + x.len > cut)
				.map((x) => {
					const at = Math.max(x.at, cut)
					return { at: at - cut, len: x.at + x.len - at, midi: x.midi }
				})
		return left
	}
	return null
}

// A breath handed to playNote as the synth's events, slurred the way a score's ~ notes are. t is when it starts,
// in the events' own time. Playing the first plays them all, so play only that one, and not a copy of it: the
// others are there to show.
export function breathEvents(note, { v = 0, t = 0 } = {}) {
	const run = note.notes.map((x) => ({
		v,
		t: t + x.at,
		d: x.duration,
		m: [x.midi],
		vel: note.velocity,
	}))
	// hidden, as in score.js: the run holds the events that hold it
	run.forEach((ev, i) => Object.defineProperty(ev, 'slur', { value: { run, i } }))
	return run
}
