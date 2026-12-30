import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { resonance, wah } from '../src/wah.js'
import { render } from '../scripts/render.js'

const RATE = 44100

/* The whole Cry Baby around its first two transistors, small signals, one equation per node. */
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const minus = (a) => [-a[0], -a[1]]
const over = (a, b) => {
	const d = b[0] ** 2 + b[1] ** 2
	return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]
}
function solve(A, b) {
	const n = b.length
	for (let i = 0; i < n; i++) {
		let p = i
		for (let r = i; r < n; r++) if (Math.hypot(...A[r][i]) > Math.hypot(...A[p][i])) p = r
		;[A[i], A[p]] = [A[p], A[i]]
		;[b[i], b[p]] = [b[p], b[i]]
		for (let r = i + 1; r < n; r++) {
			const m = minus(over(A[r][i], A[i][i]))
			for (let c = i; c < n; c++) A[r][c] = add(A[r][c], mul(m, A[i][c]))
			b[r] = add(b[r], mul(m, b[i]))
		}
	}
	const x = []
	for (let i = n - 1; i >= 0; i--) {
		let s = b[i]
		for (let c = i + 1; c < n; c++) s = add(s, minus(mul(A[i][c], x[c])))
		x[i] = over(s, A[i][i])
	}
	return x
}
function circuit(f, turned) {
	const [A1, B, E, C, X, Y, TOP, WIPER, B2, E2] = Array(10).keys()
	const A = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => [0, 0]))
	const b = Array.from({ length: 10 }, () => [0, 0])
	const w = 2 * Math.PI * f
	const join = (i, j, y) => {
		A[i][i] = add(A[i][i], y)
		if (j == null) return
		A[j][j] = add(A[j][j], y)
		A[i][j] = add(A[i][j], minus(y))
		A[j][i] = add(A[j][i], minus(y))
	}
	const r = (i, j, ohms) => join(i, j, [1 / Math.max(ohms, 0.01), 0])
	const c = (i, j, farads) => join(i, j, [0, w * farads])
	const transistor = (base, emitter, collector, amps) => {
		const gm = amps / 0.026
		r(base, emitter, 1430 / gm)
		for (const [node, sign] of [
			[collector, 1],
			[emitter, -1],
		]) {
			if (node == null) continue
			A[node][base] = add(A[node][base], [sign * gm, 0])
			A[node][emitter] = add(A[node][emitter], [-sign * gm, 0])
		}
	}
	c(A1, null, 10e-9)
	b[A1] = [0, w * 10e-9] // the input, through its capacitor
	r(A1, B, 68e3)
	r(B, Y, 1500)
	join(Y, X, over([1, 0], [33, w * 0.5])) // the coil and its wire
	r(Y, X, 33e3)
	r(Y, X, 42e3) // LOSS
	r(X, C, 470e3)
	r(X, null, 82e3)
	c(X, null, 4.7e-6)
	r(E, null, 390)
	r(C, null, 22e3)
	c(C, TOP, 220e-9)
	r(TOP, WIPER, 100e3 * (1 - turned))
	r(WIPER, null, 100e3 * turned)
	c(WIPER, B2, 220e-9)
	r(B2, C, 470e3)
	r(E2, null, 10e3)
	c(E2, Y, 10e-9)
	transistor(B, E, C, 0.16e-3)
	transistor(B2, E2, null, 0.39e-3)
	return Math.hypot(...solve(A, b)[TOP])
}
const db = (x) => 20 * Math.log10(x)

// What the pedal, held still, does to one click.
async function response(pedal, freqs) {
	const ctx = new OfflineAudioContext(1, RATE / 2, RATE)
	const box = wah(ctx, { wah: pedal })
	const click = ctx.createBufferSource()
	const one = ctx.createBuffer(1, 1, RATE)
	one.copyToChannel(Float32Array.of(1), 0)
	click.buffer = one // copied here, so it has to be filled by now
	click.connect(box.input)
	box.output.connect(ctx.destination)
	click.start(0.25)
	const x = (await ctx.startRendering()).getChannelData(0).slice()
	return freqs.map((f) => {
		let re = 0
		let im = 0
		x.forEach((v, i) => {
			re += v * Math.cos((2 * Math.PI * f * i) / RATE)
			im += v * Math.sin((2 * Math.PI * f * i) / RATE)
		})
		return Math.hypot(re, im)
	})
}

test('heel, middle and toe ring where a measured Cry Baby does', () => {
	for (const [pedal, f] of [
		[0, 464],
		[0.5, 838],
		[1, 2252],
	])
		expect(Math.abs(resonance(pedal).f / f - 1)).toBeLessThan(0.11)
})

test('the pedal passes what the whole circuit passes', async () => {
	const freqs = [100, 200, 400, 600, 900, 1300, 2000, 3000, 5000]
	for (const pedal of [0, 0.25, 0.5, 0.75, 1]) {
		const ours = (await response(pedal, freqs)).map(db)
		const turned = (0.91 * (9 ** (1 - pedal) - 1)) / 8
		const theirs = freqs.map((f) => db(circuit(f, turned)))
		const off = ours.map((v, i) => v - theirs[i])
		// All but one level, the output trim.
		for (const o of off) expect(Math.abs(o - db(0.42))).toBeLessThan(4) // steep slopes, a few hertz apart
	}
})

const score = (options, lines, notes = 'A3--- A3--- A3--- A3---') =>
	compile(`tempo 120\nreverb 0\nvoice clav clavinet rev=0 ${options}\npart A\nclav | ${notes} |\n${lines}\norder A`)
const paths = (s) => s.loop.events.map((e) => e.foot)

test('a foot line moves the pedal over the notes', () => {
	const s = score('', 'clav.wah | <------- 0.5... >--- |')
	expect(s.errors).toEqual([])
	expect(s.voices[0].wah).toBe(0)
	const [a, b, c, d] = paths(s)
	expect(a[0]).toEqual([0, 0])
	expect(a.at(-1)[1]).toBeCloseTo(0.5)
	expect(b.at(-1)).toEqual([0.5, 1])
	expect(c.at(-1)[1]).toBeCloseTo(0.5)
	expect(d.at(-1)[1]).toBeCloseTo(0)
})

test('dashes take one move over bars and parts, dots leave the foot there', () => {
	const s = compile(
		'tempo 120\nvoice v clavinet\npart A\nv | A3--------------- | A3--------------- |\nv.wah | <--------------- | = |\npart B\nv | A3--------------- |\nv.wah | -------- ........ |\norder A B',
	)
	expect(s.errors).toEqual([])
	const [a, b, c] = paths(s)
	expect(a.at(-1)[1]).toBeCloseTo(0.4)
	expect(b.at(-1)[1]).toBeCloseTo(0.8)
	expect(c[1]).toEqual([1, 1])
	expect(c.at(-1)[1]).toBe(1)
	// Round again, the foot is back at the heel within 80 ms.
	expect(a[0][1]).toBe(1)
	expect(a[1][0]).toBeCloseTo(0.08)
	expect(a[1][1]).toBeLessThan(0.02)
})

test('two numbers are the ends of a move', () => {
	const s = score('', 'clav.wah | 0.2<0.8------- 0.8>0.4--- <>0.5--- |')
	expect(s.errors).toEqual([])
	const [a, b, c, d] = paths(s)
	expect(a[1][1]).toBeCloseTo(0.2 + 0.6 * 0.08)
	expect(b.at(-1)[1]).toBeCloseTo(0.8)
	expect(c.at(-1)[1]).toBeCloseTo(0.4)
	expect(d.at(-2)[1]).toBeCloseTo(0.5)
	expect(d.at(-1)[1]).toBe(0)
})

test('it says what a foot line takes', () => {
	expect(score('', 'clav.wah | <--- x--- .... .... |').errors[0].msg).toStartWith('A foot line takes <')
	expect(score('', 'clav.wah | <--- >--- |').errors[0].msg).toBe('8 steps, needs 16')
	expect(score('', 'clav.vol | <--- >--- .... .... |').errors[0].msg).toBe('Only .wah has a line of its own, like clav.wah')
	expect(score('', 'bass.wah | _ |').errors[0].msg).toBe('No voice called bass')
	expect(score('wah=2', '').errors[0].msg).toBe('wah takes 0 to 1, heel to toe: where the foot rests on the pedal')
})

test('without a pedal there is none, on the notes or in the mix', () => {
	const s = score('', '')
	expect(s.voices[0].wah).toBe(null)
	expect(s.loop.events[0].foot).toBeUndefined()
})

// Energy around `f` against `g`, in dB, from a to b seconds.
function tilt([x], f, g, a, b) {
	const power = (hz) => {
		let sum = 0
		for (let k = 0.8; k < 1.25; k *= 1.01) {
			let re = 0
			let im = 0
			for (let i = Math.floor(a * RATE); i < b * RATE; i++) {
				re += x[i] * Math.cos((2 * Math.PI * hz * k * i) / RATE)
				im += x[i] * Math.sin((2 * Math.PI * hz * k * i) / RATE)
			}
			sum += re * re + im * im
		}
		return 10 * Math.log10(sum)
	}
	return power(f) - power(g)
}

test('a foot opens it, a hard note opens it further, on any voice', async () => {
	for (const inst of ['clavinet', 'saw', 'eguitar']) {
		const one = async (options, note, foot = '') =>
			tilt(
				await render(
					compile(`tempo 120\nreverb 0\nvoice v ${inst} rev=0 ${options}\npart A\nv | ${note}------- ........ |\n${foot}\norder A`),
					0.9,
				),
				2000,
				450,
				0.03,
				0.12,
			)
		expect(await one('wah=1', 'A2')).toBeGreaterThan((await one('wah=0', 'A2')) + 12)
		expect(await one('touch=1', 'A2!!')).toBeGreaterThan((await one('touch=1', 'A2??')) + 6)
	}
	const drum = async (wah) =>
		tilt(
			await render(compile(`tempo 120\nreverb 0\nvoice v asnare rev=0 wah=${wah}\npart A\nv | x............... |\norder A`), 0.5),
			2000,
			450,
			0,
			0.1,
		)
	expect(await drum(1)).toBeGreaterThan((await drum(0)) + 8)
})

test('it follows a real Cry Baby from heel to toe', async () => {
	// Read off the measured crosses in Holters & Zölzer, DAFx-11, Figure 4, against the level at each peak.
	const freqs = [100, 200, 700, 1000, 2000, 3000, 5000]
	const heel = [-28.7, -22.4, -21.8, -27.7, -35.3, -38.7, -42.9]
	const toe = [-30, -25.4, -16.6, -12.8, -0.6, -5.3, -13.2]
	for (const [pedal, measured, peak] of [
		[0, heel, 417],
		[1, toe, 2200],
	]) {
		const [top, ...ours] = (await response(pedal, [peak, ...freqs])).map(db)
		ours.forEach((v, i) => expect(Math.abs(v - top - measured[i])).toBeLessThan(1.5))
	}
})
