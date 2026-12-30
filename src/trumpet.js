// One lip-reed note on the trumpet in dsp/trumpet.blood.
import { quant, riseAndFall } from './physical-note.js'

// When a trumpet's vibrato changes: [seconds into the note, 0 its usual faint one, 1 none, 2 singing], end to end.
// Empty for a note with no :vib or :novib.
function vibratoChanges(breath, d) {
	const turns = []
	let now = 0
	for (const s of breath || []) {
		const next = s.vib === 'vib' ? 2 : s.vib === 'novib' ? 1 : 0
		if (s.at >= d || next === now) continue
		turns.push(s.at, next)
		now = next
	}
	return turns
}

export const trumpet = {
	mix: { rev: 0.25, level: 1.15 },
	key(sr, f, d, v, p) {
		const from = p.from || 0
		const vibrato = vibratoChanges(p.breath, d)
		return [
			'trumpet',
			Math.round(sr),
			quant(f, 0.25),
			from ? quant(from, 0.5) : 0,
			from ? quant(p.glide || 0.07, 0.01) : 0,
			quant(d, 0.02),
			quant(v, 0.05),
			quant(p.bright || 1, 0.05),
			quant(p.att || 0.028, 0.01),
			quant(p.rel || 0.1, 0.02),
			...(riseAndFall(p.breath, d) || []).map((x) => quant(x, 0.02)),
			...(p.scoop ? ['scoop'] : []),
			...(vibrato.length ? ['vib', ...vibrato.map((x) => quant(x, 0.02))] : []),
		].join(':')
	},
	tail(f, p) {
		return Math.min(1.5, Math.max(0.14, (p.rel || 0.1) * 2.2))
	},
	render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
		// a negative rise start is a note with no breath marks, played as it always was
		const pressure = riseAndFall(p.breath, dur) || [-1, 0, 0, 0]
		const vibrato = vibratoChanges(p.breath, dur)
		const list = vibrato.length ? e.blood_alloc(vibrato.length * 4, 16) >>> 0 : ptr
		if (!list) throw new Error('trumpet wasm allocation failed')
		if (vibrato.length) new Float32Array(e.memory.buffer, list, vibrato.length).set(vibrato)
		try {
			return (
				e.dsp_trumpet_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.att || 0.028,
					p.rel || 0.1,
					seed,
					...pressure,
					p.scoop ? 1 : 0,
					list,
					vibrato.length,
				) >>> 0
			)
		} finally {
			if (vibrato.length) e.blood_free(list, vibrato.length * 4)
		}
	},
}
