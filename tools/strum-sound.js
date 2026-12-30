// Plugs Strum's guitar into the track's channel, for its level, reverb, fader and Mute.
// Until the guitar has loaded, Jam's pluck stands in for it, cut short.
import { kit, mtof } from '../jam/src/instruments/lib/kit.js'
import { createLiveStrum } from './live-blood/strum.js'

export function createStrumSound(audio, create = createLiveStrum) {
	const out = audio.createGain()
	const guitar = create(audio, out)
	let into = null
	let standby
	function cutStandIns() {
		standby?.disconnect()
		standby = null
	}
	function standIn({ midi, velocity, duration }, at) {
		// These notes can be queued before the real guitar is ready to stop them.
		if (!standby) {
			standby = audio.createGain()
			standby.connect(out)
		}
		const gain = audio.createGain()
		gain.gain.setTargetAtTime(0, at + Math.min(duration, 0.2), 0.03)
		gain.connect(standby)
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
		damp: guitar.damp,
		lengthen: guitar.lengthen,
		retune: guitar.retune,
		warm: guitar.warm,
		stop() {
			cutStandIns()
			guitar.stop()
		},
		dispose() {
			cutStandIns()
			guitar.dispose()
		},
	}
}
