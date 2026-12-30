// Hearing a kept loop (src/keep/keep.js). While the song plays it stands in for its track's drawing, on the same
// clock; stopped, it plays alone from the top of the loop. The backing is never in it, so it's never doubled.
import { AHEAD, feed } from '../player.js'
import { createStrumSound } from '../strum/strum-sound.js'

// `changed` is called whenever what's heard starts or stops.
export function createKeptPlayer({ audio, playAlong, changed, strumSound = createStrumSound }) {
	let on = null
	// Counts the starts and stops, so a start that waited for its strings knows it's been overtaken.
	let turn = 0
	function stop() {
		turn++
		if (!on) return
		clearInterval(on.timer)
		on.p?.stop(0.005)
		// Once the channel has faded, or the ringing strings would click.
		const { strings } = on
		if (strings) setTimeout(strings.dispose, 20)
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
			// The guitar loads first, or the first strum would sound like another one.
			await strings.warm()
			if (mine !== turn) return
		}
		// Alone, a hair before the loop, so rounding can't lose the downbeat.
		const p = playAlong(take, start ?? audio.currentTime + 0.06 - take.intro.dur)
		if (strings) {
			// Strum's guitar has one way out, and all its strings are as loud as each other.
			const { input } = p.session.ch[plucked[0].v]
			const { session } = p
			p.session = {
				...session,
				play(e, at) {
					if (e.string == null) return session.play(e, at)
					strings.pluck(input, { midi: e.m[0], velocity: e.vel, duration: e.d, string: e.string, steel: e.steel, action: e.action }, at)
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
