export const quant = (x, step) => Math.round(x / step)

// A breath on trumpet, sax or bass clarinet (or a bow stroke on cello), as one rise
// and one fall in seconds into the sounding note: [riseFrom, riseTo, fallFrom, fallTo],
// or null for a note with no < or >. The first < is the rise and the first > after
// it the fall; <> peaks halfway through its span.
export function riseAndFall(breath, d) {
	let rise = null
	let fall = null
	for (const s of breath || []) {
		if (s.at >= d || fall) break
		const end = Math.min(s.at + s.d, d)
		const mid = s.shape === '<>' ? (s.at + end) / 2 : null
		if (s.shape?.startsWith('<') && !rise) rise = [s.at, mid ?? end]
		if (s.shape?.endsWith('>')) fall = [mid ?? s.at, end]
	}
	return rise || fall ? [...(rise || [0, 0]), ...(fall || [0, 0])] : null
}
