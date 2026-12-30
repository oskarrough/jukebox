// Keep, pressed part way through a breath (src/keep/keep.js), waits for that breath's last note and no other. It has
// no clock of its own: the inspector asks as each note sounds and as the song's time moves on.

// `run` is the breath's notes, as underway answers them.
export function createWait(track, run) {
	const last = run.at(-1)
	const planned = run.map((e) => e.d)
	return {
		// 'done' once the last note has sounded, 'over' if it never will, or you wouldn't hear it; else 'waiting'.
		// `notes` are the track's, newest first; `time` is in seconds from where the song began.
		state(notes, time, playing) {
			if (notes.some((n) => n.event === last)) return 'done'
			// An edit, a jump, Stop or another sound cuts the breath: it shortens the note it lands in, and the rest never
			// come. Landing right between two notes it shortens none, so their time passes, or something else sounds.
			const cut = run.some((e, i) => e.d < planned[i]) || notes[0]?.event.slur?.run !== run || time > last.t + 0.2
			return !playing || cut || track.muted || !track.level ? 'over' : 'waiting'
		},
	}
}
