// Playing a compiled song live: as a source of some kind (a Späti radio, a bar
// door, an open window, a passing car, a wedding convoy, an open field), quieter
// and duller the further away it is, picked up wherever it has got to.
// Started as the playback half of NK GTA's src/music.js; the game-only parts
// (where sources are on the map, which plays where) stayed in the game.
import { sequence } from './sequence.js'
import { createSynth } from './synth.js'
import { KINDS } from './effects.js'

export { HEAR, KINDS, reach, shape, runChain, EFFECTS, effectState } from './effects.js'
export const AHEAD = 0.3 // seconds of notes scheduled ahead
// The time constant a song fades in with as it's tuned, in seconds.
const RISE = 0.15
// The soonest a note can be scheduled and still start on time, in seconds.
const SOONEST = 0.005

// Where a song has got to after `elapsed` seconds: which timeline, the index of
// the next note and that timeline's start, in seconds from the song's start.
export function cueAt(song, elapsed) {
	let list = 'intro'
	let offset = 0
	if (elapsed >= song.intro.dur && song.loop.dur > 0) {
		list = 'loop'
		offset = song.intro.dur + Math.floor((elapsed - song.intro.dur) / song.loop.dur) * song.loop.dur
	}
	const events = sequence(song, list, offset)
	let i = events.findIndex((e) => offset + e.t >= elapsed)
	if (i < 0) i = events.length
	return { list, i, offset }
}

// The notes held over from one pattern into the next that are sounding after `elapsed` seconds, each with when it began.
// Picked up in the middle, a song would otherwise open on a hole where the score says a note rings on.
export function ringingAt(song, elapsed) {
	const { list, offset } = cueAt(song, elapsed)
	const from = [[sequence(song, list, offset), offset]]
	// What the turn before, or the intro, left ringing over the start of this one.
	if (list === 'loop') {
		const prev = offset > song.intro.dur + 1e-6 ? 'loop' : 'intro'
		const at = prev === 'loop' ? offset - song.loop.dur : 0
		from.push([sequence(song, prev, at), at])
	}
	return from.flatMap(([events, off]) =>
		events.filter(({ ev, t }) => ev.carried && off + t < elapsed && off + t + ev.d > elapsed).map(({ ev, t }) => ({ ev, at: off + t })),
	)
}

// Radios don't wait for you: a source's song started `since` seconds before the
// audio clock did, so joining at `now` picks it up wherever it has got to.
export function join(song, since, now) {
	const start = -since
	return { start, cue: cueAt(song, now - start) }
}

// Schedules a session's notes up to `horizon`, looping forever.
export function feed(p, horizon, now) {
	const song = p.song
	p.session.prepare?.(song, p.start, p.cue, now)
	for (let guard = 0; guard < 5000; guard++) {
		const events = sequence(song, p.cue.list, p.cue.offset)
		if (p.cue.i >= events.length) {
			if (!song.loop.dur) return
			const next = p.cue.list === 'intro' ? song.intro.dur : p.cue.offset + song.loop.dur
			if (p.start + next > horizon) return
			p.cue = { list: 'loop', i: 0, offset: next }
			continue
		}
		const { ev, t: at } = events[p.cue.i]
		const t = p.start + p.cue.offset + at
		if (t > horizon) return
		if (t >= now - 0.03) p.session.play(ev, Math.max(t, now + 0.005))
		p.cue.i++
	}
}

// One synth for all the music, into `master`.
export function synthFor(context, master) {
	const synth = createSynth(context, master)
	synth.out.gain.value = 0.6
	return synth
}

// Starts a source's song through its own level, lowpass and pan, silent until
// tuned, picking it up wherever it has got to: from the first note `lead`
// seconds from now, which leaves time to schedule it.
export function begin(synth, context, src, song, lead = 0.05, ring = true) {
	const kind = KINDS[src.kind]
	const level = context.createGain()
	level.gain.value = 0
	const tone = context.createBiquadFilter()
	tone.type = 'lowpass'
	tone.frequency.value = kind.cutoff
	const pan = context.createStereoPanner()
	level.connect(tone).connect(pan).connect(synth.master)
	const wet = context.createGain()
	wet.gain.value = 0
	wet.connect(synth.verbIn)
	// With no running clock to join, start at zero. Reading the clock once to pick
	// a start and again to join it could skip the entire chord at that instant.
	const from = context.currentTime + lead
	const at = src.since == null ? { cue: cueAt(song, 0) } : join(song, src.since, from)
	const session = synth.session(song, level, wet)
	if (src.since == null) {
		at.start = context.currentTime + lead
		src.since = -at.start
	} else if (ring) for (const { ev, at: began } of ringingAt(song, from - at.start)) session.ring(ev, at.start + began, from)
	synth.warm(song, at.cue, undefined, at.start)
	return { src, song, level, tone, pan, wet, session, ...at }
}

export function tune(p, { level, wet, cutoff }, pan, now) {
	p.level.gain.setTargetAtTime(level, now, RISE)
	p.wet.gain.setTargetAtTime(wet, now, RISE)
	p.tone.frequency.setTargetAtTime(cutoff, now, 0.15)
	p.pan.pan.setTargetAtTime(pan, now, 0.1)
}

// An edit while the song plays: `song` takes over from `p` on the same clock,
// at the level `chain` gives (as tune takes it). The notes `p` had already
// scheduled can't be taken back, so both play them, `p` fading as fast as the
// new one rises: each is heard once, at its own level. A note already
// sounding is `p`'s alone and fades with it, never struck again.
export function handoff(p, synth, context, song, chain) {
	const now = context.currentTime
	end(p, context, RISE)
	const next = begin(synth, context, p.src, song, SOONEST, false)
	tune(next, chain, 0, now)
	// Starting it took a moment. A note too close to be on time by now is left to `p`: late, it would be
	// heard twice. The rest are scheduled now, not at the next tick, when more would be too close.
	const ready = context.currentTime
	next.cue = cueAt(song, ready + SOONEST - next.start)
	feed(next, ready + AHEAD, ready)
	return next
}

// Fades a source out and lets go of its nodes. `fade` is the fade's time
// constant in seconds: 0.3 lets a radio die away, 0.005 just avoids a click.
// An edit inside the scheduler’s lookahead can replace a held note on the next step.
export function end(p, context, fade = 0.3, at = context.currentTime) {
	p.level.gain.setTargetAtTime(0, at, fade)
	p.wet.gain.setTargetAtTime(0, at, fade)
	setTimeout(() => {
		p.session.stop(0.01)
		for (const node of [p.level, p.tone, p.pan, p.wet]) node.disconnect()
	}, 2000)
}
