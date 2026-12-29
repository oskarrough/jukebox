// How Flip's Strum guitar reaches the mix: the worker-rendered guitar, plugged into your track's channel, so it
// gets the jukebox guitar's level and reverb and follows the fader and Mute. A string that isn't rendered
// yet is stood in for by Jam's pluck, cut short.
import { kit, mtof } from '../jam/src/instruments/lib/kit.js'
import { createStrumGuitar } from './strum-guitar.js'

export function createStrumSound(audio, create = createStrumGuitar) {
	const out = audio.createGain()
	const guitar = create(audio, out)
	let into = null
	function standIn({ midi, velocity, duration }, at) {
		const gain = audio.createGain()
		gain.gain.setTargetAtTime(0, at + Math.min(duration, 0.2), 0.03)
		gain.connect(out)
		kit(audio).voices.pluck(gain, { freq: mtof(midi), time: at, gain: velocity * 0.5, damp: 0.99 })
	}
	return {
		// `channel` is the session input to play into; `note` is Strum's, sounding at `at`.
		pluck(channel, note, at) {
			if (channel !== into) {
				out.disconnect()
				out.connect(channel)
				into = channel
			}
			if (!guitar.pluck({ ...note, time: at })) standIn(note, at)
		},
		warm: (pitches, steel = false) => guitar.warm(pitches, { steel }),
		stop: () => guitar.stop(),
		dispose: () => guitar.dispose(),
	}
}
