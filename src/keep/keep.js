// Keeps the last loop one track played: the notes that sounded, whatever becomes of the drawing.
import { INK } from '../strum/strum.js'

// Seconds: rounding on the clock, and the most a loopjam moves it under a running take.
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

const UNDERWAY = 'Contour’s flute is part way through a breath. Press again on the line’s last note, or in the gap after it.'

// Why there's nothing to keep, or null.
export function whyNotKeep(take, track, song) {
	const heard = lastTurn(take, track, song)
	if (!heard.length) return 'Nothing heard from this track in the loop yet.'
	if (heard.some((n) => n.inst === 'sample')) return 'Keep can’t copy a local clip. Play a whole loop with another sound.'
	if (heard.some((n) => n.surface === 'scribble')) return 'Keep can’t copy Scribble’s grains. Your drawing still plays them.'
	if (heard.some((n) => n.surface === 'sweep')) return 'Keep can’t copy Sweep’s moving filter yet. Your drawing still plays it.'
	if (heard.some((n) => n.length)) return 'Keep can’t copy strings let out past the guitar yet. Bring String length home and play a loop.'
	return whyNotBreath(heard, song)
}

// A flute plays an unbroken line in one breath, begun at its first note. Only a whole one can be kept: a copy
// of any less would have to strike again where the flute didn't.
function whyNotBreath(heard, { intro, loop }) {
	const runs = [...new Set(heard.map((n) => n.event.slur?.run).filter(Boolean))]
	const crosses = (run) => {
		const [first, last] = [run[0], run.at(-1)]
		const turn = Math.floor((first.t - intro.dur + HAIR) / loop.dur)
		return turn < 0 || last.t + last.d > intro.dur + (turn + 1) * loop.dur + HAIR
	}
	if (runs.some(crosses))
		return 'Contour’s flute holds one breath across the start of the loop, which can’t be kept. Leave a gap in the line there.'
	// Its later notes join the take as they sound, and an edit or Stop cuts what's left of it short.
	const cut = ({ event, notes }) => event.slur && event.d < notes[event.slur.i].duration - HAIR
	if (heard.some(cut)) return 'Contour’s flute was cut off in a breath. Let the line play through once, then keep it.'
	if (runs.some((run) => heard.filter((n) => n.event.slur?.run === run).length < run.length)) return UNDERWAY
	return null
}

// The breath `track` is part way through, if that's all that stops it being kept: its notes, heard and still to
// come (keep-wait.js waits for them). Else null.
export function underway(take, track, song) {
	if (whyNotKeep(take, track, song) !== UNDERWAY) return null
	const { event } = lastTurn(take, track, song).at(-1)
	const run = event.slur?.run
	return run && event !== run.at(-1) ? run : null
}

// Notes with the same `run` are one breath. The synth knows a breath by the slur its notes share, which can't be
// copied or saved with them, so it's put back here, as score.js makes one.
export function joinBreaths(take) {
	const runs = Map.groupBy(
		take.loop.events.filter((e) => e.run != null),
		(e) => e.run,
	)
	for (const run of runs.values()) run.forEach((e, i) => Object.defineProperty(e, 'slur', { value: { run, i } }))
	return take
}

// Answers a song like compile's, silent through `song`'s intro, so on the same clock every note falls where it
// was heard. It shares nothing with the take, the track or the song; null if whyNotKeep has a reason.
// Notes of one breath share a `run`. A guitar string Strum plucked also has its `string`, `steel` and `action`, for src/strum/strum-sound.js.
export function keep(take, track, song) {
	if (whyNotKeep(take, track, song)) return null
	const { intro, loop } = song
	const heard = lastTurn(take, track, song)

	const voices = []
	const byMix = new Map()
	function voiceOf({ voice, surface, steel, action }) {
		// Replay and Score both read sound settings from the voice. Give each setting heard its own channel,
		// including a plain hit (spot: null) alongside one in the centre (spot: 0).
		const vol = track.level * track.instrument.change({ surface }).gain(voice)
		const channel = { ...voice, vol }
		if (surface === 'strum' && voice.inst === 'guitar') {
			channel.bright = INK[steel ? 'steel' : 'nylon'].bright
			channel.action = action ?? null
		}
		const mix = JSON.stringify(channel)
		if (!byMix.has(mix)) byMix.set(mix, voices.push(channel) - 1)
		return byMix.get(mix)
	}
	const breaths = [...new Set(heard.map((n) => n.event.slur?.run))].filter((run) => run?.length > 1)
	const events = heard.map((n) => {
		const into = (((n.event.t - intro.dur) % loop.dur) + loop.dur) % loop.dur
		const t = loop.dur - into < HAIR ? 0 : into
		const s = loop.sections.findLastIndex(({ start }) => start <= t + HAIR)
		const event = { ...n.event, v: voiceOf(n), t, s }
		if (breaths.includes(n.event.slur?.run)) event.run = breaths.indexOf(n.event.slur.run)
		if (n.surface === 'strum' && n.inst === 'guitar')
			Object.assign(event, { string: n.string, steel: !!n.steel, ...(n.action && { action: n.action }) })
		return event
	})
	events.sort((a, b) => a.t - b.t)
	const { tempo, beats, steps, key, reverb } = song
	return joinBreaths(
		structuredClone({ tempo, beats, steps, key, reverb, voices, intro: { ...intro, events: [] }, loop: { ...loop, events } }),
	)
}
