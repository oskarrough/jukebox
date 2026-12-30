// One string of the clean electric guitar in dsp/cleanguitar.blood. The amp they all meet in is cleanAmp in amp.js, and
// what the hands do is in guitar-hand.js.
import { quant } from './physical-note.js'

// How the fretting hand holds the string: 0 pressed on the fret, 1 only resting on it, 2 halfway.
const touch = (hand) => (hand?.mute ? 1 : hand?.half ? 2 : 0)

export const cleanguitar = {
	mix: { rev: 0.12, level: 2 },
	variants: 3,
	key(sr, f, d, v, p) {
		const from = p.from || 0
		return [
			'cleanguitar',
			Math.round(sr),
			quant(f, 0.25),
			from ? quant(from, 0.5) : 0,
			from ? quant(p.glide || 0.07, 0.01) : 0,
			quant(d, 0.01),
			quant(v, 0.05),
			quant(p.bright || 1, 0.05),
			quant(p.rel || 0.015, 0.005),
			p.hand?.open ?? 0,
			touch(p.hand),
			p.hand?.scrape ? 1 : 0,
		].join(':')
	},
	tail(f, p) {
		// The pick lets go a little late after a scrape.
		return (p.rel || 0.015) * 7 + 0.02 + (p.hand?.scrape ? 0.02 : 0)
	},
	render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
		return (
			e.dsp_clean_guitar_note(
				ptr,
				maxFrames,
				sr,
				f,
				p.from || 0,
				p.glide || 0.07,
				dur,
				v,
				p.bright || 1,
				p.rel || 0.015,
				// The string the hand chose; without one, the highest that reaches the note.
				p.hand ? 440 * 2 ** ((p.hand.open - 69) / 12) : 0,
				touch(p.hand),
				p.hand?.scrape ? 1 : 0,
				seed,
			) >>> 0
		)
	},
}
