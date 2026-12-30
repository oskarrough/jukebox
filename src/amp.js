// A small guitar amp for one track: every string of the track goes into it together, so a root and
// fifth rub against each other. Native nodes, so it runs live and offline alike.
//
//   strings (summed) → pickup → triode 1 → tight → gain → triode 2 → output stage → speaker
//
// Approved by ear: change a number only when asked. Levels are volts. Published: the 12AX7 curve and its circuit (Koren; Yeh's thesis §5.4), the speaker's
// resonance and response (Yeh, Bank & Karjalainen 2008; Celestion Vintage 30). Every other number is tuned.
// Details and sources: docs/guitar-amp.md.
const PICKUP_VOLTS = 0.3 // tuned: volts for one unit of string velocity
const IN = 4 // volts either side the first curve covers
const DRIVEN = 40 // and the second

// Plate voltage against grid voltage for one 12AX7 stage with 300 V, 100 k and 1.5 k bypassed.
function triode() {
	const current = (vg, vp) => {
		const e = (vp / 600) * Math.log1p(Math.exp(600 * (1 / 100 + vg / Math.sqrt(300 + vp * vp))))
		return e > 0 ? (2 * e ** 1.4) / 1060 : 0
	}
	const plate = (vg, vk) => {
		// False position, halving the end that sticks: 12,000 of these run on the first note.
		const over = (vp) => vp + 1e5 * current(vg, vp) + vk - 300
		let lo = 0
		let hi = 300 - vk
		let below = over(lo)
		let above = over(hi)
		let side = 0
		for (let i = 0; i < 40; i++) {
			const vp = above === below ? lo : (lo * above - hi * below) / (above - below)
			const v = over(vp)
			if (Math.abs(v) < 1e-7) return vp
			if (v > 0) {
				hi = vp
				above = v
				if (side === 1) below /= 2
				side = 1
			} else {
				lo = vp
				below = v
				if (side === -1) above /= 2
				side = -1
			}
		}
		return (lo + hi) / 2
	}
	let lo = 0
	let hi = 5
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2
		if (current(-mid, plate(-mid, mid)) * 1500 > mid) lo = mid
		else hi = mid
	}
	const bias = lo
	const rest = plate(-bias, bias)
	return (v) => {
		// Past the bias the grid draws current and drags its source down: nearly flat, with a soft corner (tuned).
		const over = 0.25 * Math.log1p(Math.exp((v - bias) / 0.25))
		return plate(v - 0.96 * over - bias, bias) - rest
	}
}

let curves
// Shared with the feedback loop (dsp/howl.blood), whose own copy of this amp only drives the air.
export function shapes() {
	if (curves) return curves
	const tube = triode()
	const table = (n, f) => Float32Array.from({ length: n }, (_, i) => f((2 * i) / (n - 1) - 1))
	curves = {
		first: table(4097, (x) => tube(x * IN)),
		second: table(8193, (x) => tube(x * DRIVEN)),
		// Push-pull output: symmetric, soft (tuned).
		output: table(4097, (x) => Math.tanh(3 * x)),
	}
	return curves
}

export function amp(ctx, { drive = 0, bright = 1 } = {}) {
	const nodes = []
	const G = (v) => {
		const n = ctx.createGain()
		n.gain.value = v
		nodes.push(n)
		return n
	}
	const F = (type, f, q = 0.707, db = 0) => {
		const n = ctx.createBiquadFilter()
		n.type = type
		n.frequency.value = f
		// Web Audio takes Q in decibels for these two.
		n.Q.value = type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(q) : q
		n.gain.value = db
		nodes.push(n)
		return n
	}
	const W = (curve) => {
		const n = ctx.createWaveShaper()
		n.curve = curve
		n.oversample = '4x' // the worst alias of a loud 1.3 kHz tone is under -100 dB; without it, -49
		nodes.push(n)
		return n
	}
	const { first, second, output } = shapes()
	const input = G(PICKUP_VOLTS)
	const chain = [
		input,
		F('lowpass', 2600 * bright, 1.6), // pickup and cable
		F('highpass', 35),
		G(1 / IN),
		W(first),
		F('highpass', 120, 0.5), // small coupling capacitor: a low chord stays firm
		F('lowpass', 9000, 0.6),
		G((0.6 * 2 ** drive) / DRIVEN),
		W(second),
		F('highpass', 45, 0.6),
		F('lowpass', 7000, 0.6),
		F('peaking', 650, 0.7, 3),
		G(0.004),
		W(output),
		F('highpass', 45, 0.707),
		// The speaker, after a 12-inch Vintage 30: its resonance, a dip, the presence peak, then a steep fall.
		F('highpass', 75, 1.15),
		F('peaking', 110, 1.2, 3),
		F('peaking', 380, 0.9, -2.5),
		F('peaking', 2400, 1.3, 5.5),
		F('lowpass', 4100, 0.9),
		F('lowpass', 4500, 0.6),
		G(0.5),
	]
	chain.reduce((a, b) => (a.connect(b), b))
	return {
		input,
		output: chain.at(-1),
		end() {
			for (const n of nodes) n.disconnect()
		},
	}
}
