// Sounds that stay until they're let go, for a surface whose marks are held rather than struck, under a host with
// sounds of its own. A mark is one holdNote for as long as it's there, so moving it can only ever bend it.
//   holdNote({ time, ...values }) → { set(changes, time), end(time) }
//     set   only what changed, and only on the note that changed
//     end   lets go at `time`, whatever was set for later; at or before its own start it never sounds
// Nothing here makes sound.
export function heldNotes(holdNote) {
	const held = new Map() // mark → { note, start, values, sent }

	// Each value's changes stay in order: one asked for now waits for the note's start, or for a change of the same
	// value already sent ahead. The others don't wait, so a breath sent a step ahead never makes a drag late.
	function change(h, values, time) {
		const due = new Map()
		for (const [k, v] of Object.entries(values)) {
			if (h.values[k] === v) continue
			h.values[k] = v
			h.sent[k] = Math.max(h.sent[k] ?? h.start, time)
			due.set(h.sent[k], { ...due.get(h.sent[k]), [k]: v })
		}
		for (const [at, changes] of due) h.note?.set(changes, at)
	}

	return {
		// Make what sounds match the marks. valuesOf(mark) gives everything its sound follows.
		tend(marks, valuesOf, time) {
			for (const [mark, h] of held) {
				if (marks.includes(mark)) continue
				held.delete(mark)
				h.note?.end(time)
			}
			for (const mark of marks) {
				const values = valuesOf(mark)
				const h = held.get(mark)
				if (h) change(h, values, time)
				else held.set(mark, { note: holdNote({ ...values, time }), start: time, values, sent: {} })
			}
		},
	}
}

// Marks from a new state, kept as the same objects where they're the same marks, so undo or another player's drag
// bends what sounds instead of starting it again: first the ones that haven't moved, then the rest in order.
export function sameMarks(old, next) {
	const spare = old.slice()
	const take = (i) => (i < 0 ? undefined : spare.splice(i, 1)[0])
	const still = next.map((p) => take(spare.findIndex((m) => m.x === p.x && m.y === p.y)))
	return next.map((p, i) => Object.assign(still[i] ?? spare.shift() ?? {}, p))
}
