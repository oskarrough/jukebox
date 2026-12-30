import { mtof } from '../../jam/src/instruments/lib/util.js'
import { STROKES } from '../../src/guitar-hand.js'
import { reachOf } from '../string-length.js'
import { INK } from '../strum.js'
import { createLiveGuitar, MAX_VELOCITY } from './host.js'

// Strum's guitar. Warm it once per track; until then a pluck returns false, for a stand-in.
export function createLiveStrum(audio, out, { seed = 1 } = {}) {
	let loading
	let guitar
	let disposed = false
	let palm = null
	// How far the strings are let out, over a beat of `beat` seconds; nothing until someone does.
	let reach = null
	function damp(depth, time = audio.currentTime) {
		palm = depth
		if (!guitar) return
		// Widen the light end for touchscreens that don't report pressure.
		const damping = depth == null ? 0 : 0.16 + 0.8 * depth ** 2
		for (let string = 0; string < 6; string++) guitar.set({ damping }, { string, time })
	}
	function lengthen(at, beat, time = audio.currentTime) {
		if (!reach && !at) return
		reach = reachOf(at, beat)
		for (let string = 0; string < 6; string++) guitar?.reach(reach, { string, time })
	}
	function fallback(error) {
		console.warn('Live guitar unavailable; using Strum’s stand-in', error)
		guitar?.dispose()
		guitar = null
	}
	function warm() {
		if (disposed) return
		loading ??= createLiveGuitar(audio, { strings: 6, seed }).then((node) => {
			if (disposed) return node.dispose()
			node.onprocessorerror = fallback
			node.connect(out)
			guitar = node
			if (palm != null) damp(palm)
			if (reach) for (let string = 0; string < 6; string++) guitar.reach(reach, { string })
		}, fallback)
		return loading
	}

	return {
		warm,
		damp,
		lengthen,
		// The chord changed under strings that are out: what still echoes comes home in the new one.
		retune(midi, time, duration) {
			if (!reach?.out || !guitar) return
			midi.forEach((m, string) => guitar.retune({ freq: mtof(m) }, { string, time, duration, low: mtof(midi[0]) }))
		},
		flush: () => guitar?.flush(),
		shake: (knock) => guitar?.shake(knock),
		pluck({ string, midi, time, duration, velocity, steel, action, pos, hard, low, stroke, along }) {
			if (!guitar) {
				warm()
				return false
			}
			// Strum already supplies Blood velocities. Match render_guitar_into's
			// harder, nearer-bridge steel pluck; changing loss alone barely colours it.
			const { bright, gain } = INK[action === 'low' ? 'flamenco' : steel ? 'steel' : 'nylon']
			guitar.pluck(mtof(midi), (velocity * gain) / MAX_VELOCITY, {
				string,
				time,
				duration,
				low: low == null ? undefined : mtof(low),
				pos: pos ?? 0.175 / Math.sqrt(bright),
				hard: hard ?? bright,
				values: { bright, low: action === 'low' ? 1 : 0 },
				// Strum's strings are tuned to the chord, so each one is open.
				...(stroke && { stroke: STROKES.indexOf(stroke), open: mtof(midi), along }),
			})
			return true
		},
		set(string, values, time) {
			guitar?.set(values, { string, time })
		},
		// Muting a string, or stopping the entire track, also drops its queued gestures.
		stop(string) {
			guitar?.reset(string)
			// A reset clears pending events, including any lift, but retains controls.
			if (string == null) damp(null)
			else guitar?.set({ damping: 0 }, { string })
		},
		dispose() {
			disposed = true
			guitar?.dispose()
			guitar = null
		},
	}
}
