// What you do to the levels of others in a loopjam, for your ears only. It belongs to who made the drawing, not to
// the seat: it follows them round the table, stays on what they leave behind, and ends for that seat when someone
// else sits down. The seat's own level and mute, `track.level` and `track.muted`, are for everyone.
export function createEars() {
	const made = new WeakMap() // track: whose drawing is on it
	const kept = new Map() // who: { level, muted }, only what you changed
	const of = (track) => kept.get(made.get(track))
	return {
		// `who` is anything that stays the same for one player or robot; null when the seat is empty.
		sits(track, who) {
			if (who != null) made.set(track, who)
			else if (!made.has(track)) made.set(track, {})
		},
		level: (track) => of(track)?.level ?? track.level,
		muted: (track) => of(track)?.muted ?? track.muted,
		adjust(track, changes) {
			const mine = { ...of(track), ...changes }
			// Back where they have it themselves, it's theirs to change again.
			for (const name of ['level', 'muted']) if (mine[name] === track[name]) delete mine[name]
			kept.set(made.get(track), mine)
		},
	}
}
