import { playSound, strikeHat } from '../../synth.js'

export const sound =
	(name, db = 0) =>
	({ audio, out }, midi, t, d, vel) => {
		try {
			playSound(audio, out, name, { midi, t, d, vel, db })
		} catch (e) {
			console.warn(name, e)
		}
	}

// The seat's output identifies its own pair. Send strikes, not rendered hits.
export const hat = ({ audio, out }, time, velocity, open = false, pressure = 1) =>
	strikeHat(audio, out, time, velocity, open ? 'open' : 'closed', pressure)
