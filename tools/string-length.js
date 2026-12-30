// How far a finger has let out Strum's strings, from 0 (the guitar as it is) to 1. A gesture is only that
// number and when it was there: tempo and chord, which every player shares, say how long the wire is.
const HOME = 0.04 // the end stops: wide enough to hit without looking
const REST = 0.025 // either side of a beat in between

// Where the lowest string's echo falls, in beats. Between two of these the length moves freely.
export const RESTS = [
	{ at: 0.4, beats: 1 / 4, name: '¼ beat' },
	{ at: 0.6, beats: 1 / 2, name: '½ beat' },
	{ at: 0.8, beats: 3 / 4, name: '¾ beat' },
	{ at: 1, beats: 1, name: '1 beat' },
]
const WAVE = 190.9 // metres a second along the wire: D3 at 0.65 m
const LONGEST = 1.3 // seconds, what dsp/live.blood keeps of a string

// The rest the finger is in, if any. They're flat, not magnetic: the length never leaps to one.
export const restAt = (at) => RESTS.find((r) => Math.abs(at - r.at) <= (r.at === 1 ? HOME : REST) + 1e-9)

// The finger as the strings read it: they're `(echo * hz) ** out` times their own length, where `hz` is the
// lowest string's pitch. Home is out 0, whatever the chord; from the first rest on out is 1, and every
// chord's lowest string comes back after `echo` seconds.
export function reachOf(at, beat) {
	const there = (beats) => Math.min(LONGEST, beats * beat)
	if (at <= HOME) return { echo: 1, out: 0 }
	const rest = restAt(at)
	if (rest) return { echo: there(rest.beats), out: 1 }
	const i = RESTS.findIndex((r) => r.at > at)
	const to = RESTS[i]
	const from = RESTS[i - 1]
	const a = from ? from.at + REST : HOME
	const b = to.at - (to.at === 1 ? HOME : REST)
	const way = (at - a) / (b - a)
	if (!from) return { echo: there(to.beats), out: way }
	return { echo: there(from.beats) ** (1 - way) * there(to.beats) ** way, out: 1 }
}

// How many times its own length each string of a chord is. All six grow alike, so their echoes keep the
// chord's ratios: a fifth over the lowest string comes round three times for its two.
export const stretchOf = ({ echo, out }, hz) => (echo * hz) ** out

export function lengthName(at, beat, hz) {
	const rest = restAt(at)
	if (rest) return rest.name
	const metres = ((stretchOf(reachOf(at, beat), hz) / hz) * WAVE) / 2
	return at <= HOME ? 'Guitar' : `${metres < 10 ? metres.toFixed(1) : Math.round(metres)} m`
}
