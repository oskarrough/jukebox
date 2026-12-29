import { mtof } from '../../jam/src/instruments/lib/kit.js'
import { INK } from '../strum-guitar.js'
import { createLiveGuitar } from './host.js'

// Pass as the guitar factory to createStrumSound. Warm once per track, not per
// pitch; a cold preview still returns false for Strum's existing stand-in.
export function createLiveStrum(audio, out, { seed = 1 } = {}) {
	let loading
	let guitar
	let disposed = false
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
		}, fallback)
		return loading
	}

	return {
		warm,
		flush: () => guitar?.flush(),
		pluck({ string, midi, time, duration, velocity, steel, pos, hard }) {
			if (!guitar) {
				warm()
				return false
			}
			const { bright } = INK[steel ? 'steel' : 'nylon']
			guitar.pluck(mtof(midi), velocity, { string, time, duration, pos, hard, values: { bright, damping: 0 } })
			return true
		},
		set(string, values, time) {
			guitar?.set(values, { string, time })
		},
		// Muting a string, or stopping the entire track, also drops its queued gestures.
		stop(string) {
			guitar?.reset(string)
		},
		dispose() {
			disposed = true
			guitar?.dispose()
			guitar = null
		},
	}
}
