// The parts you can hear even with the transport stopped: drawings and touches,
// kept loops, score auditions and short previews. Each keeps its own fade and level.
import { DRY } from '../effects.js'
import { begin, end, tune } from '../player.js'

export function createListening(synth, context, sound = DRY) {
	const parts = new Map()
	function playAlong(song, start = 0, volume = 1) {
		const p = begin(synth, context, { kind: 'radio', since: -start }, song)
		// No fade-in: the very first tap must already be in the right place.
		p.level.gain.value = sound.level * volume
		p.wet.gain.value = sound.wet * volume
		p.tone.frequency.value = sound.cutoff
		parts.set(p, volume)
		p.stop = (fade, at) => {
			// Never turn a fading part back up when the listener moves.
			parts.delete(p)
			end(p, context, fade, at)
		}
		return p
	}
	function listen(next, now) {
		sound = next
		const { level, wet, cutoff } = sound
		for (const [part, volume] of parts) {
			tune(part, { level: level * volume, wet: wet * volume, cutoff }, 0, now)
		}
	}
	return { playAlong, listen }
}
