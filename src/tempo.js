// A pattern's straight grid, in steps and seconds from its start. Swing moves a
// note along the grid before conversion. Keep the map plain data: Keep copies it.
// BPM changes linearly over written beats. Integrate 60/BPM, rather than sampling
// at each step, so doubling the resolution doesn't change the performance.
function seconds({ bpm, slope }, beats) {
	return slope ? (60 / slope) * Math.log1p((beats * slope) / bpm) : (beats * 60) / bpm
}

export function tempoMap(tempo, beats) {
	if (!Array.isArray(tempo)) return { tempo }
	const length = beats / (tempo.length - 1)
	let start = 0
	const bend = tempo.map((bpm, i) => {
		const slope = ((tempo[i + 1] ?? bpm) - bpm) / length
		const part = { beat: i * length, start, bpm, slope }
		start += seconds(part, length)
		return part
	})
	return { tempo: tempo[0], bend }
}

export function stepTime(s, step) {
	if (!s.bend) return step * (60 / s.tempo / s.steps)
	const beat = step / s.steps
	const part = s.bend.findLast((p) => p.beat <= beat)
	return part ? part.start + seconds(part, beat - part.beat) : (60 * beat) / s.tempo
}

export function stepAt(s, time) {
	if (!s.bend) return time / (60 / s.tempo / s.steps)
	const part = s.bend.findLast((p) => p.start <= time)
	if (!part) return (time * s.tempo * s.steps) / 60
	const { beat, start, bpm, slope } = part
	const minutes = (time - start) / 60
	return (beat + (slope ? (bpm / slope) * Math.expm1(slope * minutes) : bpm * minutes)) * s.steps
}

export function tempoAt(s, time) {
	const part = s.bend?.findLast((p) => p.start <= time)
	return part ? part.bpm * Math.exp(((time - part.start) * part.slope) / 60) : s.tempo
}

export const barTime = (s, bar) => (s.bend ? stepTime(s, bar * s.beats * s.steps) : bar * s.barDur)
export const barAtTime = (s, time) => Math.min(s.bars - 1, Math.floor((stepAt(s, time) + 1e-9) / (s.beats * s.steps)))

// Unfold the intro and loop in both directions. Sections here have absolute
// starts in seconds and steps (loadBacking); a lone pattern repeats by itself.
export function passageTime(sections, loopAt = 0) {
	const first = sections[loopAt]
	const last = sections.at(-1)
	const start = first.start
	const step = first.step ?? 0
	const duration = last.start + last.dur - start
	const length = (last.step ?? 0) + last.bars * last.beats * last.steps - step
	return {
		// An edit to the notes alone mustn't interrupt a held drawing.
		key: JSON.stringify([loopAt, sections.map((s) => [s.bars, s.tempo, s.bend?.map((p) => p.bpm)])]),
		time(at) {
			const turn = Math.max(0, Math.floor((at - step) / length))
			const once = at - turn * length
			const s = sections.findLast((s) => (s.step ?? 0) <= once) ?? sections[0]
			return turn * duration + s.start + stepTime(s, once - (s.step ?? 0))
		},
		step(time) {
			const turn = Math.max(0, Math.floor((time - start) / duration))
			const once = time - turn * duration
			const s = sections.findLast((s) => s.start <= once) ?? sections[0]
			return turn * length + (s.step ?? 0) + stepAt(s, once - s.start)
		},
	}
}
