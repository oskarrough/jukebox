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

// The makers of a chain's nodes, and what connects and ends them.
function bench(ctx) {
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
	const join = (chain) => {
		chain.reduce((a, b) => (a.connect(b), b))
		return {
			input: chain[0],
			output: chain.at(-1),
			end() {
				for (const n of nodes) n.disconnect()
			},
		}
	}
	return { nodes, G, F, W, join }
}

export function amp(ctx, { drive = 0, bright = 1 } = {}) {
	const { G, F, W, join } = bench(ctx)
	const { first, second, output } = shapes()
	return join([
		G(PICKUP_VOLTS),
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
	])
}

// A clean amp for `cleanguitar`, one for the voice like the pushed one:
//
//   strings (summed) → pickups and cable → triode → tone controls → output stage → speaker
//
// Published: the triode above, the tone circuit and its parts
// (Yeh & Smith 2006), the speaker's response (Jensen C12N). The pickups' resonance is fitted to a recorded Stratocaster. Every other number is tuned.
const CLEAN_VOLTS = 0.15 // tuned, inside the 0.2 V Novak et al. show for a single coil
const CLEAN_PUSH = 0.05 // tuned: a hard chord just reaches the bend of the output stage

export function cleanAmp(ctx, { drive = 0, bright = 1 } = {}) {
	const { nodes, G, F, W, join } = bench(ctx)
	const { first, output } = shapes()
	// The curve is a hair off zero at rest, which would thump as a quiet amp switches on.
	const level = first.map((v) => v - first[first.length >> 1])
	const tone = ctx.createIIRFilter(...toneControls(ctx.sampleRate, 0.6, 0.5, 0.25))
	nodes.push(tone)
	return join([
		G(CLEAN_VOLTS),
		F('lowpass', Math.min(4500 * bright, 0.45 * ctx.sampleRate), 1.3),
		G(1 / IN),
		W(level),
		tone,
		G(CLEAN_PUSH * 2 ** drive),
		W(output),
		// A Jensen C12N, fitted to its published curve, 8 ohms on a baffle, within 0.5 dB rms from 60 Hz to 9.5 kHz.
		F('highpass', 145, 0.89),
		F('peaking', 105, 1.19, 6.6),
		F('peaking', 388, 1.68, -3.5),
		F('peaking', 1140, 3.62, 5.5),
		F('peaking', 2080, 2.31, 10),
		F('peaking', 3610, 2.19, 5.8),
		F('lowpass', 5550, 0.78),
		F('lowpass', 7130, 0.91),
		G(0.5),
	])
}

// The treble, middle and bass knobs between a tube amp's first two stages, 0 to 1 each, as one filter: the circuit
// solved by Yeh & Smith (DAFx-06, eq. 1) with their part values, moved to samples by the bilinear transform.
export function toneControls(rate, treble, middle, bass) {
	const [t, m, l] = [treble, middle, bass]
	const [R1, R2, R3, R4] = [250e3, 1e6, 25e3, 56e3]
	const [C1, C2, C3] = [250e-12, 20e-9, 20e-9]
	const C12 = C1 * C2
	const C13 = C1 * C3
	const C23 = C2 * C3
	const C123 = C12 * C3
	const middles = l * m * (C13 + C23) * R2 * R3 - m * m * (C13 + C23) * R3 * R3
	const b = [
		0,
		t * C1 * R1 + m * C3 * R3 + (C1 + C2) * (l * R2 + R3),
		t * (C12 + C13) * R1 * R4 +
			middles +
			m * (C13 * R1 * R3 + (C13 + C23) * R3 * R3) +
			l * (C12 * R1 * R2 + (C12 + C13) * R2 * R4) +
			C12 * R1 * R3 +
			(C12 + C13) * R3 * R4,
		C123 * ((l * m * R2 * R3 + (m - m * m) * R3 * R3) * (R1 + R4) + t * R1 * R4 * ((1 - m) * R3 + l * R2)),
	]
	const a = [
		1,
		C1 * R1 + (C1 + C2) * (R3 + l * R2) + (C2 + C3) * R4 + m * C3 * R3,
		middles +
			m * (C13 * R1 * R3 - C23 * R3 * R4 + (C13 + C23) * R3 * R3) +
			l * (C12 * R1 * R2 + (C12 + C13 + C23) * R2 * R4) +
			(C12 + C13) * R1 * R4 +
			(C12 + C13 + C23) * R3 * R4 +
			C12 * R1 * R3,
		C123 * ((l * m * R2 * R3 + (m - m * m) * R3 * R3) * (R1 + R4) + R1 * R4 * ((1 - m) * R3 + l * R2)),
	]
	const k = 2 * rate
	const sampled = ([p0, p1, p2, p3]) => {
		const [q1, q2, q3] = [p1 * k, p2 * k * k, p3 * k ** 3]
		return [p0 + q1 + q2 + q3, 3 * p0 + q1 - q2 - 3 * q3, 3 * p0 - q1 - q2 + 3 * q3, p0 - q1 + q2 - q3]
	}
	return [sampled(b), sampled(a)]
}
