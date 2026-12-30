// A note belongs to its written bar, even if it plays in a neighbouring turn.
// Share the actual attack order between the player, its lookahead and the renderer.
// Keep ev.t intact: the distances between notes of a slur mustn't wrap.
const orders = new WeakMap()

export function sequence(song, list, offset = 0) {
	const { intro, loop } = song
	let order = orders.get(song)
	if (!order) {
		order = { shifted: song.voices?.some((v) => v.offset) }
		orders.set(song, order)
	}
	const first = order.shifted && list === 'loop' && offset < intro.dur + 1e-6
	const key = first ? 'first' : list
	if (order[key]) return order[key]
	const part = song[list]
	if (!order.shifted) return (order[key] = part.events.map((ev) => ({ t: ev.t, ev })))
	const notes = []
	// The shortest legal turn is 150 ms, longer than any voice offset. Only
	// the neighbours can overlap. At the very start, nothing can play before zero.
	const before = list === 'intro' ? null : first ? intro : loop
	if (before && loop.dur) for (const ev of before.events) if (ev.t >= before.dur) notes.push({ t: ev.t - before.dur, ev, timeline: before })
	for (const ev of part.events) {
		if (ev.t < 0 && before?.dur) continue
		if (loop.dur && ev.t >= part.dur) break
		notes.push({ t: Math.max(0, ev.t), ev })
	}
	if (part.dur && loop.dur)
		for (const ev of loop.events) {
			if (ev.t >= 0) break
			notes.push({ t: part.dur + ev.t, ev, timeline: loop })
		}
	return (order[key] = notes.sort((a, b) => a.t - b.t || a.ev.v - b.ev.v))
}

// To warm the synth, take the rest of this turn and one more trip round the loop.
export function upcoming(song, cue) {
	const rest = sequence(song, cue.list, cue.offset).slice(cue.i)
	const next = cue.list === 'intro' ? song.intro.dur : (cue.offset ?? song.intro.dur) + song.loop.dur
	return rest.concat(sequence(song, 'loop', next)).map(({ ev }) => ev)
}
