// Plugs Strum's guitar into the track's channel, for its level, reverb, fader and Mute.
// Until the guitar has loaded, Jam's pluck stands in for it, cut short.
import { kit } from '../jam/src/instruments/lib/kit.js'
import { mtof } from '../jam/src/instruments/lib/util.js'
import { renderKnock, warmKnock } from '../src/dsp.js'
import { createLiveStrum } from './live-blood/strum.js'

// The knock shares the guitar's channel. In a score `golpe` has its own, so this is their balance in Faltan Palmas: the two
// levels in src/synth.js times the two in the song.
const KNOCK = (0.9 * 0.42) / (4.2 * 0.6)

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
	function route(channel) {
		if (channel === into) return
		out.disconnect()
		out.connect(channel)
		into = channel
	}
	return {
		// A knock on the wood, at `spot` { x, y, force } (renderKnock in src/dsp.js).
		knock(channel, spot) {
			route(channel)
			const samples = renderKnock(audio.sampleRate, spot)
			const buffer = audio.createBuffer(1, samples.length, audio.sampleRate)
			buffer.copyToChannel(samples, 0)
			const src = audio.createBufferSource()
			const gain = audio.createGain()
			gain.gain.value = KNOCK
			src.buffer = buffer
			src.connect(gain).connect(out)
			src.onended = () => gain.disconnect()
			src.start()
		},
		// `channel` is the session input to play into; `note` is Strum's, sounding at `at`.
		pluck(channel, note, at) {
			route(channel)
			if (!guitar.pluck({ ...note, time: at })) standIn(note, at)
		},
		damp: guitar.damp,
		lengthen: guitar.lengthen,
		retune: guitar.retune,
		warm() {
			warmKnock()
			return guitar.warm()
		},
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
