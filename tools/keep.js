// Keeps the last loop one track played: the notes that sounded, whatever becomes of the drawing.
import { INK } from './strum-guitar.js'

// Seconds: rounding on the clock, and the most a Jam room moves it under a running take.
const HAIR = 1e-6
const SLIP = 0.05

// `take` is what the roll shows (`yours.take`), which play.js trims to the last turn of the loop. Answers a
// song like compile's, silent through `song`'s intro, so on the same clock every note falls where it was
// heard. It shares nothing with the take, the track or the song; null if the track hasn't sounded in the loop.
// A guitar string Strum plucked also has its `string` and `steel`, for tools/strum-sound.js.
export function keep(take, track, song) {
	const { intro, loop } = song
	if (!take?.events.length || !loop.dur) return null
	const heard = []
	const last = take.events.at(-1).source.event.t
	let next = last
	for (const { source: n } of take.events.toReversed()) {
		const { t } = n.event
		// Earlier in time but later in the song: from before a jump back, and maybe played again since.
		if (t > next + SLIP) break
		next = t
		// The music has come round to this place again, or never reached the loop.
		if (t <= last - loop.dur + HAIR || t < intro.dur - HAIR) continue
		if (n.track === track) heard.unshift(n)
	}
	if (!heard.length) return null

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
