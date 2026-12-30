// One key of the Clavinet in dsp/clavinet.blood: a tip that pins its string while the key is down. `bridge` listens through its other pickup.
import { quant } from './physical-note.js'

export const clavinet = {
	mix: { rev: 0.05, level: 0.8 },
	variants: 3,
	key(sr, f, d, v, p) {
		// How long the key is down is most of the note, so it's kept to 5 ms.
		return ['clavinet', Math.round(sr), quant(f, 0.25), quant(d, 0.005), quant(v, 0.02), quant(p.bright || 1, 0.05)].join(':')
	},
	tail() {
		return 0.25
	},
	render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
		return e.dsp_clavinet_note(ptr, maxFrames, sr, f, dur, v, p.bright || 1, p.bridge ? 1 : 0, seed) >>> 0
	},
}
