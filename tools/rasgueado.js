// A rasgueado under the wheel: rolling it flings the fingers off one after another, little finger first, each dragging its
// nail across all six strings. A mouse wheel gives a finger a notch. A trackpad moves the fingers by hand, so a
// slow roll picks at the strings and half a roll stops halfway. Rolling back is the index finger on its way up.
import { clamp } from '../jam/src/instruments/lib/util.js'
import { SWEEP } from '../src/guitar-hand.js'

// How hard each finger is against the index, and how much further from the bridge it plays, in metres: tuned.
const FINGERS = [
	{ force: 0.78, along: 0.012 },
	{ force: 0.86, along: 0.004 },
	{ force: 0.93, along: -0.004 },
	{ force: 1, along: -0.012 },
]
const INDEX = 3
const STRINGS = 6
const TRAVEL = 100 // trackpad pixels per finger
const PAUSE = 0.25 // seconds: after this the hand has closed again
const APART = 0.032 // no hand gets its fingers off faster
const LATE = 0.12 // a wheel can: what would sound later than this is dropped

// `strike({ string, force, time, stroke, along, finger })` sounds one string.
export function createRasgueado(strike, random = Math.random) {
	let way = 0
	let gone = 0 // how far the hand has rolled since it was closed, in fingers
	let force = 0
	let last = -Infinity
	let free = 0 // when the next finger may land
	let halted = false

	// `n` counts strings since the hand was closed: six to a finger.
	function cross(n, time) {
		const down = way > 0
		const k = n % STRINGS
		const at = down ? Math.floor(n / STRINGS) % FINGERS.length : INDEX
		strike({
			string: down ? k : STRINGS - 1 - k,
			// The nail on its way back is lighter, and lighter still on every string, as in guitar-hand.js.
			force: force * FINGERS[at].force * (down ? 1 : 0.87 * (1 - 0.08 * k)),
			time,
			stroke: down ? 'down' : 'up',
			along: FINGERS[at].along,
			finger: at,
		})
	}

	return {
		// A hand on the strings ends the roll. A trackpad goes on rolling by itself for a while: that isn't the player.
		halt: () => (halted = true),
		// `now` is the audio clock. The event brings its own time, in milliseconds.
		roll({ deltaY, deltaMode = 0, wheelDeltaY = 0, timeStamp }, now) {
			if (!deltaY) return
			const since = (timeStamp - last) / 1000
			last = timeStamp
			if (halted && since < 0.12) return
			halted = false
			const notched = deltaMode !== 0 || (Math.abs(deltaY) >= 50 && wheelDeltaY && wheelDeltaY % 120 === 0)
			const fresh = since > PAUSE || Math.sign(deltaY) !== way
			way = Math.sign(deltaY)
			if (fresh) gone = 0
			const travel = Math.min(FINGERS.length, notched ? Math.max(1, Math.abs(Math.round(wheelDeltaY / 120))) : Math.abs(deltaY) / TRAVEL)
			const wanted = clamp(0.4 + (0.03 * travel) / clamp(since, 0.016, PAUSE), 0.4, 1)
			if (fresh) force = notched ? 0.7 : 0.5
			else force += (wanted - force) / 2

			if (notched) {
				gone = Math.ceil(gone)
				const gap = SWEEP[way > 0 ? 'down' : 'up'] / (0.55 + 0.5 * force)
				for (let i = 0; i < travel; i++) {
					let time = Math.max(now, free)
					if (time - now > LATE) return
					free = time + APART
					for (let k = 0; k < STRINGS; k++) {
						cross(gone * STRINGS + k, time)
						time += gap * (0.85 + 0.3 * random())
					}
					gone++
				}
				return
			}
			// The strings passed since the last event, spread over the time it took.
			const span = Math.min(since, 0.02)
			const from = gone
			gone += travel
			for (let n = Math.ceil(from * STRINGS - 0.5); (n + 0.5) / STRINGS < gone; n++)
				cross(n, now + (span * ((n + 0.5) / STRINGS - from)) / travel)
		},
	}
}
