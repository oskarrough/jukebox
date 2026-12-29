// Keeps the last loop one track played: the notes that sounded, whatever becomes of the drawing.
import { INK } from './strum-guitar.js'

// Seconds: rounding on the clock, and the most a Jam room moves it under a running take.
const HAIR = 1e-6
const SLIP = 0.05

// `track`'s notes in the last turn of the loop, as heard. `take` is what the roll shows (`yours.take`), which
// play.js trims as the music comes round. On each note play.js leaves the song it was heard `over`, and
// `silent` if the track was muted or turned right down.
function lastTurn(take, track, { intro, loop }) {
	const heard = []
	if (!take?.events.length || !loop.dur) return heard
	const last = take.events.at(-1).source.event.t
	let next = last
	for (const { source: n } of take.events.toReversed()) {
		const { t } = n.event
		// Earlier in time but later in the song: from before a jump back, and maybe played again since.
		if (t > next + SLIP) break
		// The score has been given another tempo or length since: its places aren't these.
		if (n.over && (n.over.loop.dur !== loop.dur || n.over.intro.dur !== intro.dur)) break
		next = t
		// The music has come round to this place again, or never reached the loop.
		if (t <= last - loop.dur + HAIR || t < intro.dur - HAIR) continue
		if (n.track === track && !n.silent) heard.unshift(n)
	}
	return heard
}

// Why there's nothing to keep, or null.
export function whyNotKeep(take, track, song) {
	const heard = lastTurn(take, track, song)
	if (!heard.length) return 'Nothing heard from this track in the loop yet.'
	if (heard.some((n) => n.surface === 'scribble')) return 'Keep can’t copy Scribble’s grains. Your drawing still plays them.'
	if (heard.some((n) => n.surface === 'sweep')) return 'Keep can’t copy Sweep’s moving filter yet. Your drawing still plays it.'
	// One breath over many notes can cross the seam, where a kept copy would have to strike again.
	if (heard.some((n) => n.event.slur)) return 'Contour’s flute plays a line in one breath, which can’t be kept yet. Try another sound.'
	return null
}

// Answers a song like compile's, silent through `song`'s intro, so on the same clock every note falls where it
// was heard. It shares nothing with the take, the track or the song; null if whyNotKeep has a reason.
// A guitar string Strum plucked also has its `string` and `steel`, for tools/strum-sound.js.
export function keep(take, track, song) {
	if (whyNotKeep(take, track, song)) return null
	const { intro, loop } = song
	const heard = lastTurn(take, track, song)

	const voices = []
	const byMix = new Map()
	function voiceOf({ voice, surface, steel }) {
		// As loud as the track's channel for it, and a guitar as bright as its pick.
		const vol = track.level * track.instrument.change({ surface }).gain(voice)
		const bright = voice.inst === 'guitar' ? INK[steel ? 'steel' : 'nylon'].bright : voice.bright
		const mix = `${voice.inst} ${vol} ${bright}`
		if (!byMix.has(mix)) byMix.set(mix, voices.push({ ...voice, vol, bright }) - 1)
		return byMix.get(mix)
	}
	const events = heard.map((n) => {
		const into = (((n.event.t - intro.dur) % loop.dur) + loop.dur) % loop.dur
		const t = loop.dur - into < HAIR ? 0 : into
		const s = loop.sections.findLastIndex(({ start }) => start <= t + HAIR)
		const event = { ...n.event, v: voiceOf(n), t, s }
		if (n.surface === 'strum' && n.inst === 'guitar') Object.assign(event, { string: n.string, steel: !!n.steel })
		return event
	})
	events.sort((a, b) => a.t - b.t)
	const { tempo, beats, steps, key, reverb } = song
	return structuredClone({ tempo, beats, steps, key, reverb, voices, intro: { ...intro, events: [] }, loop: { ...loop, events } })
}
