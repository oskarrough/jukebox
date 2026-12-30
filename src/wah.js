// A wah pedal for one voice: whatever has `wah=`, `touch=` or a foot line (`clav.wah | <--- >--- |`) goes through it
// before its amp, level, pan, echo and room. Native nodes, so it runs live and offline alike. Only built when asked for.
//
//   voice → input capacitor → resonance (low-pass + band-pass + a little straight through) → out
//                                 ↑ pitch, sharpness and gains all follow the pedal: foot + touch
//
// Published: the Dunlop Cry Baby GCB-95 and its parts (ElectroSmash; Holters & Zölzer, DAFx-11, Table 1), solved below
// for small signals. tests/wah.test.js checks it against the whole circuit solved node by node.
// Measured: LOSS and WIRE, from the real pedal in Holters & Zölzer's Figure 4; with them the formula follows its three
// curves within 1 dB from 60 Hz to 10 kHz. The taper is from the one J. O. Smith measured (ccrma.stanford.edu/realsimple/faust_strings: 464, 838
// and 2252 Hz), and the heel from both and from recorded playing.
// Tuned: TRIM, how strength moves the pedal and how fast it falls back.
// Left out: the transistor's clipping. A Clavinet D6 gives 100 mV, where it changes the hardest notes by 0.3 dB or less;
// it's plain from about 400 mV. docs/sound-gaps.md has the comparison with recordings.
const R1 = 68e3 // in series with the input
const C1 = 10e-9 // the input capacitor
const RB = 1500 // from the coil to the first transistor
const L = 0.5 // the coil
const R7 = 33e3 // across the coil
const LOSS = 42e3 // what the coil's core loses, as a resistor across it
const WIRE = 33 // ohms of wire in the coil: it takes the edge off the peak at the heel
const C3 = 10e-9 // the capacitor the pedal seems to enlarge
const GAIN = 30.3 // the first stage: 22k (less what hangs on it) over 390 ohms and the transistor's own 163
const HEEL = 0.93 // how much of that comes back to C3 with the heel down; none with the toe down

const TRIM = 0.42 // a clavinet riff is as loud with the pedal halfway as without one
const POINTS = 257

// Where the resonance is and what gets through, for a pedal from 0 (heel) to 1 (toe).
export function resonance(pedal) {
	// An audio-taper pot: halfway down it has turned a quarter.
	const back = GAIN * HEEL * ((9 ** (1 - pedal) - 1) / 8)
	const w = 1 / Math.sqrt(L * C3 * (1 + back))
	const loss = 1 / (1 / R7 + 1 / LOSS + WIRE / (w * L) ** 2)
	const through = RB / (1 + back)
	const scale = GAIN / (R1 + RB)
	return {
		f: w / (2 * Math.PI),
		q: loss / (w * L),
		low: scale * (RB - through),
		band: scale * (loss + RB - through),
		straight: scale * through,
	}
}

let curves
function shapes() {
	if (curves) return curves
	// A shaper reads -1 to 1; the pedal uses the upper half and stops at both ends.
	const at = Array.from({ length: POINTS }, (_, i) => resonance(Math.max(0, (2 * i) / (POINTS - 1) - 1)))
	const curve = (f) => Float32Array.from(at, f)
	return (curves = {
		f: curve((r) => r.f),
		q: curve((r) => r.q),
		db: curve((r) => 20 * Math.log10(r.q)), // Web Audio takes a low-pass's Q in decibels
		low: curve((r) => r.low),
		band: curve((r) => r.band),
		straight: curve((r) => r.straight),
	})
}

// How far a note of this strength pushes the pedal: ?? 0.11, plain 0.5, !! 1.
const push = (vel) => Math.min(1, (vel / 1.25) ** 1.5)

export function wah(ctx, { wah: rest = 0, touch = 0 } = {}) {
	const nodes = []
	const keep = (n) => (nodes.push(n), n)
	const gain = (v) => {
		const n = keep(ctx.createGain())
		n.gain.value = v
		return n
	}
	const source = (v) => {
		const n = keep(ctx.createConstantSource())
		n.offset.value = v
		n.start()
		return n
	}
	const k = 2 * ctx.sampleRate * C1 * (R1 + RB)
	const input = keep(ctx.createIIRFilter([k / (1 + k), -k / (1 + k)], [1, (1 - k) / (1 + k)]))
	const output = gain(TRIM)
	const foot = source(rest ?? 0)
	const hand = touch ? source(0) : null
	// Every parameter starts at nothing and takes its whole value from the pedal, sample by sample.
	const follow = (curve, param) => {
		param.value = 0
		const n = keep(ctx.createWaveShaper())
		n.curve = curve
		foot.connect(n)
		hand?.connect(n)
		n.connect(param)
	}
	const c = shapes()
	for (const [type, q, level] of [
		['lowpass', c.db, c.low],
		['bandpass', c.q, c.band],
	]) {
		const filter = keep(ctx.createBiquadFilter())
		filter.type = type
		follow(c.f, filter.frequency)
		follow(q, filter.Q)
		const out = gain(0)
		follow(level, out.gain)
		input.connect(filter).connect(out).connect(output)
	}
	const straight = gain(0)
	follow(c.straight, straight.gain)
	input.connect(straight).connect(output)
	return {
		input,
		output,
		// A note at `t`: where the foot goes from here to the next one (`path`, [seconds, position] points), and a push
		// from how hard it's played. `gone` is how long ago it began, when it's picked up in the middle.
		play(t, vel, path, gone = 0) {
			if (path) {
				const next = path.findIndex(([at]) => at > gone)
				const last = path[(next < 0 ? path.length : next) - 1]
				const now = next < 0 ? last[1] : last[1] + ((path[next][1] - last[1]) * (gone - last[0])) / (path[next][0] - last[0])
				foot.offset.setValueAtTime(now, t)
				if (next > 0) for (const [at, to] of path.slice(next)) foot.offset.linearRampToValueAtTime(to, t + at - gone)
			}
			if (hand && !gone) {
				hand.offset.setTargetAtTime(touch * push(vel), t, 0.008)
				hand.offset.setTargetAtTime(0, t + 0.04, 0.16)
			}
		},
		end() {
			foot.stop()
			hand?.stop()
			for (const n of nodes) n.disconnect()
		},
	}
}

/* ------------------------------------------------------------- the foot line */
// Two ends and what's between them, as in tempo=132>90, then dashes to take longer and dots to stay.
const END = '(\\d+(?:\\.\\d+)?|\\.\\d+)?'
const WORD = new RegExp(`^${END}(<>|[<>])?${END}(-*)(\\.*)$`)
const QUICK = 0.08 // seconds a foot takes from one end to the other; recorded players rock in 0.08 to 0.12

// The bars of a foot line as moves: { step, len, from, to, back }, or { step, len, more } for dashes that carry one on.
export function parseFoot(bars, barSteps, err) {
	const moves = []
	bars.forEach((src, bar) => {
		const start = bar * barSteps
		const bad = (msg, about) => err(msg, { bar, ...about })
		if (src === '%') {
			if (!bar) bad('No bar to repeat', { kind: 'repeat', word: '%' })
			for (const m of moves.filter((m) => m.step >= start - barSteps)) moves.push({ ...m, step: m.step + barSteps })
			return
		}
		if (src === '_') return
		if (src === '=') return void moves.push({ step: start, len: barSteps, more: true })
		let k = 0
		for (const word of src.split(/\s+/)) {
			const [, a, mark, b, dashes, dots] = WORD.exec(word) ?? []
			if (dashes == null || a > 1 || b > 1) {
				bad('A foot line takes < to open, > to close, <> for both, 0 (heel) to 1 (toe), - to go on and . to stay', {
					kind: 'foot',
					word,
				})
				return
			}
			const step = start + k
			const len = dashes.length + (mark || a ? 1 : 0)
			// Each mark says both its ends, so a part sounds the same wherever the foot was before it. A number is one end.
			const [from, to] = mark ? [a ?? +(mark === '>'), b ?? +(mark !== '>')] : [null, a]
			if (mark || a) moves.push({ step, len, from: from == null ? null : Number(from), to: Number(to), back: mark === '<>' })
			else if (len) moves.push({ step, len, more: true })
			k += len + dots.length
		}
		if (k !== barSteps) bad(`${k === 1 ? '1 step' : `${k} steps`}, needs ${barSteps}`, { kind: 'steps', used: k, need: barSteps })
	})
	return moves
}

// Where the foot is over time, as [seconds, position] points with straight lines between, starting from `rest`.
function walk(moves, rest) {
	const points = [[-Infinity, rest]]
	let now = rest
	for (const { t, end, from, to, back } of moves) {
		points.push([t, now])
		if (from == null) points.push([Math.min(end, t + QUICK), to])
		else {
			const top = back ? (t + end) / 2 : end
			// Coming from elsewhere, the foot catches up with the line it's meant to be on.
			const quick = Math.min(QUICK, (top - t) / 2)
			if (now !== from) points.push([t + quick, from + ((to - from) * quick) / (top - t)])
			points.push([top, to])
			if (back) points.push([end, from])
		}
		now = back ? from : to
	}
	return points
}

function at(points, t) {
	const i = points.findLastIndex((p) => p[0] <= t)
	const [t0, a] = points[i]
	const next = points[i + 1]
	return next && t > t0 && t0 > -Infinity ? a + ((next[1] - a) * (t - t0)) / (next[0] - t0) : a
}

// Gives each note of one voice the foot's path from its attack to the next, so a player can join anywhere.
// `intro` and `loop` are { events, moves, dur }, the voice's own.
export function pace(intro, loop, rest) {
	const first = walk(intro.moves, rest)
	const settled = at(walk(loop.moves, at(first, Infinity)), Infinity)
	// Round again, the foot is where the last turn left it.
	const round = walk(loop.moves, settled)
	for (const [part, points] of [
		[intro, first],
		[loop, round],
	]) {
		// The last note can ring into the next turn, and the foot doesn't stop for the bar line.
		const on = [...points.filter(([t]) => t < part.dur), [part.dur, at(points, part.dur)]]
		const over = loop.events[0]?.t ?? 0
		if (loop.dur) for (const [t, p] of round) if (t >= 0) on.push([part.dur + t, p])
		const wall = part.dur + Math.max(0, over)
		part.events.forEach((ev, i) => {
			let next = i + 1
			while (part.events[next]?.t <= ev.t) next++
			const until = part.events[next]?.t ?? Math.max(wall, ev.t)
			ev.foot = [[0, at(on, ev.t)]]
			for (const [t, p] of on) if (t > ev.t && t < until) ev.foot.push([t - ev.t, p])
			if (until > ev.t) ev.foot.push([until - ev.t, at(on, until)])
		})
	}
}
