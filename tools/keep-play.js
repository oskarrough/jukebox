// Hearing a kept loop (tools/keep.js). While the song plays it stands in for its track's drawing, on the same
// clock; stopped, it plays alone from the top of the loop. The backing is never in it, so it's never doubled.
import { AHEAD, end, feed } from '../src/player.js'
import { playDry } from './backings.js'
import { createStrumSound } from './strum-sound.js'

// `changed` is called whenever what's heard starts or stops.
export function createKeptPlayer({ audio, synth, changed, strumSound = createStrumSound }) {
	let on = null
	// Counts the starts and stops, so a start that waited for its strings knows it's been overtaken.
	let turn = 0
	function stop() {
		turn++
		if (!on) return
		clearInterval(on.timer)
		if (on.p) end(on.p, audio, 0.005)
		on.strings?.dispose()
		on = null
		changed()
	}
	// `take` is keep's; `start` when the song began on the audio clock, or null when it's stopped.
	async function play(track, take, start) {
		stop()
		const mine = turn
		const plucked = take.loop.events.filter((e) => e.string != null)
		const strings = plucked.length ? strumSound(audio) : null
		on = { take, strings, holds: start == null ? null : track }
		changed()
		audio.resume()
		if (strings) {
			// The strings are rendered first, or the first strum would sound like another guitar.
			await Promise.all([false, true].map((steel) => strings.warm(pitches(plucked, steel), steel)))
			if (mine !== turn) return
		}
		// Alone, a hair before the loop, so rounding can't lose the downbeat.
		const p = playDry(synth, audio, take, start ?? audio.currentTime + 0.06 - take.intro.dur)
		if (strings) {
			// Strum's guitar has one way out, and all its strings are as loud as each other.
			const { input } = p.session.ch[plucked[0].v]
			const { session } = p
			p.session = {
				...session,
				play(e, at) {
					if (e.string == null) return session.play(e, at)
					strings.pluck(input, { midi: e.m[0], velocity: e.vel, duration: e.d, string: e.string, steel: e.steel }, at)
				},
			}
		}
		on.p = p
		const more = () => feed(p, audio.currentTime + AHEAD, audio.currentTime)
		more()
		on.timer = setInterval(more, 25)
	}
	return {
		play,
		stop,
		// The take being heard, and whether it's standing in for `track`.
		get take() {
			return on?.take ?? null
		},
		holds: (track) => !!on && on.holds === track,
	}
}

const pitches = (events, steel) => [...new Set(events.filter((e) => e.steel === steel).map((e) => e.m[0]))]
