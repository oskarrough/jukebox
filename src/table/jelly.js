// Jelly: things give where you press them, then spring back with a wobble.

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches

export function spring({ k = 520, c = 11 } = {}) {
	const s = { x: 0, v: 0, target: 0 }
	s.step = (dt) => {
		if (reduce || s.settled()) {
			s.x = s.target
			s.v = 0
			return s.x
		}
		// semi-implicit Euler, a few substeps so a dropped frame doesn't explode it
		const n = Math.max(1, Math.ceil(dt / 0.008)),
			h = dt / n
		for (let i = 0; i < n; i++) {
			s.v += (k * (s.target - s.x) - c * s.v) * h
			s.x += s.v * h
		}
		return s.x
	}
	s.settled = () => Math.abs(s.x - s.target) < 0.002 && Math.abs(s.v) < 0.01
	return s
}

export const dentAt = (t, a, w = 0.35) => {
	let d = t - a
	d = Math.atan2(Math.sin(d), Math.cos(d))
	return Math.exp(-((d / w) ** 2))
}
