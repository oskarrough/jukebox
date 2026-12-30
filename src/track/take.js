// Your take, for the roll: every note you've sounded since Play, at the moment it sounded. The surface
// writes it here and the roll draws it over the song; nothing is kept past a reload, and none of it
// goes back to be played. Light on purpose: the roll is on the page before the surface loads.

// What the roll shows now: null, or { voices, events, live }. `voices` are your lanes, counted after
// the song's; each event is { t, d, vel, m, v, source }, `t` in seconds from where the song began and
// `source` the surface's own note. `pick(source)` is what a click on one does.
let shown = null
export const yours = {
	pick: null,
	// A played Steps note taken in hand from the roll, so the arrows can move the step that made it.
	// `hold(note)` takes it, when the note is still what its sheet holds, and says whether it did;
	// `nudge(by)` moves that step by scale degrees; `letGo()` puts it down. `keys(on)` hears whether the
	// roll has the keyboard. `picked` is the step in hand, as { is(note) }: the notes it has sounded.
	hold: null,
	nudge: null,
	letGo: null,
	keys: null,
	picked: null,
	get take() {
		// The roll can paint the next song before Surface sees the switch. The old lane numbers don't belong to it.
		return shown?.current() ? shown.take : null
	},
}

export function createTake(current = () => true) {
	let notes = []
	let lanes = []
	// Two tracks can play the same sound, even the same row, without sharing a lane.
	const byTrack = new Map()
	function laneOf(n, voice) {
		if (!byTrack.has(n.track)) byTrack.set(n.track, new Map())
		const map = byTrack.get(n.track)
		const row = n.row != null && !n.event.m
		const key = row ? n.row : voice
		if (!map.has(key)) map.set(key, row ? { name: `your row ${n.row + 1}`, drum: true, row: n.row } : { ...voice })
		return map.get(key)
	}
	return {
		// `n` is a surface's note once it has sounded, with its `event`; `voice` is the sound it played.
		add(n, voice) {
			const lane = laneOf(n, voice)
			notes.push({ n, lane })
			if (lanes.includes(lane)) return
			// Pitched sounds as they came, then the drum rows, top row first.
			const all = [...lanes, lane]
			lanes = [...all.filter((v) => !v.drum), ...all.filter((v) => v.drum).sort((a, b) => (b.row ?? -1) - (a.row ?? -1))]
		},
		// A note in the loop stays until the music comes round to it again; an intro's stay. True if any went.
		trim(at, song) {
			const kept = notes.filter(({ n }) => n.event.t < song.intro.dur || n.event.t > at - song.loop.dur)
			const went = kept.length !== notes.length
			notes = kept
			return went
		},
		reset() {
			shown = null
			byTrack.clear()
			notes = []
			lanes = []
		},
		// Puts it on the roll of a song with `base` voices: `live` while the song plays.
		show(base, live) {
			const take = notes.length
				? {
						voices: lanes,
						live,
						events: notes.map(({ n, lane }) => ({
							t: n.event.t,
							d: n.event.d || 0.1,
							vel: n.event.vel,
							m: n.event.m,
							v: base + lanes.indexOf(lane),
							source: n,
						})),
					}
				: null
			shown = take && { take, current }
		},
	}
}
