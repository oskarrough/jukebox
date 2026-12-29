import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { compile, excerpt } from '../src/score.js'

const song = (bar, voice = 'flute glide=0.01', head = 'reverb 0\n') => `${head}voice a ${voice}\npattern A\na | ${bar} |\nloop A`

function renderMono(text, seconds = 2.4) {
	const code = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { compile } from './src/score.js'
		import { createSynth } from './src/synth.js'
		const SR = 44100
		const s = compile(${JSON.stringify(text)})
		if (s.errors.length) throw new Error(s.errors.map((e) => e.msg).join('; '))
		const ctx = new OfflineAudioContext(2, Math.ceil(SR * ${seconds}), SR)
		let breaths = 0
		const makeBuf = ctx.createBufferSource.bind(ctx)
		ctx.createBufferSource = () => (breaths++, makeBuf())
		const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
		const session = synth.session(s)
		for (const e of s.loop.events) session.play(e, 0.05 + e.t)
		const buf = await ctx.startRendering()
		const y = buf.getChannelData(0)
		if (!y.every(Number.isFinite)) throw new Error('non-finite sample')
		const rms = (a, b) => {
			const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR)
			let sum = 0
			for (let i = i0; i < i1; i++) sum += y[i] * y[i]
			return Math.sqrt(sum / Math.max(1, i1 - i0))
		}
		// Band energy across +-3% around center frequency (robust to vibrato FM sidebands)
		const band = (fc, a, b) => {
			const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR), N = Math.max(1, i1 - i0)
			let e = 0
			const step = SR / N
			for (let f = fc * 0.97; f <= fc * 1.03; f += step) {
				const w = (2 * Math.PI * f) / SR
				const c = 2 * Math.cos(w)
				let s1 = 0, s2 = 0
				for (let i = i0; i < i1; i++) {
					const s0 = y[i] + c * s1 - s2
					s2 = s1
					s1 = s0
				}
				e += Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)
			}
			return Math.sqrt(e) / N
		}
		// Harmonic-to-fundamental ratio hypot(2f, 3f) / f
		const harmRatio = (f, a, b) => Math.hypot(band(f * 2, a, b), band(f * 3, a, b)) / Math.max(1e-9, band(f, a, b))
		// Pitch spread (cents std-dev over 10-cycle windows, rejecting breath-noise jitter)
		const pitchCentsStd = (a, b) => {
			const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR)
			const xs = []
			for (let i = i0 + 1; i < i1; i++) {
				if (y[i - 1] <= 0 && y[i] > 0) xs.push(i - y[i] / (y[i] - y[i - 1]))
			}
			const freqs = []
			for (let i = 10; i < xs.length; i += 5) {
				const p = (xs[i] - xs[i - 10]) / 10
				if (p > 10 && p < 400) freqs.push(SR / p)
			}
			if (freqs.length < 4) return 0
			const mean = freqs.reduce((s, v) => s + v, 0) / freqs.length
			const cents = freqs.map((v) => 1200 * Math.log2(v / mean))
			return Math.sqrt(cents.reduce((s, c) => s + c * c, 0) / cents.length)
		}
		// Envelope modulation strength in [loHz, hiHz] relative to DC envelope over [a, b)
		const envMod = (a, b, loHz, hiHz) => {
			const hop = 147 // 300 Hz envelope frame rate
			const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR)
			const env = []
			for (let i = i0; i + hop <= i1; i += hop) {
				let s = 0
				for (let k = 0; k < hop; k++) s += y[i + k] * y[i + k]
				env.push(Math.sqrt(s / hop))
			}
			const mean = env.reduce((s, v) => s + v, 0) / Math.max(1, env.length)
			if (mean < 1e-6) return 0
			const eSR = SR / hop
			let peak = 0
			for (let f = loHz; f <= hiHz; f += 0.5) {
				let re = 0, im = 0
				for (let n = 0; n < env.length; n++) {
					const ph = (2 * Math.PI * f * n) / eSR
					re += (env[n] - mean) * Math.cos(ph)
					im += (env[n] - mean) * Math.sin(ph)
				}
				peak = Math.max(peak, (2 * Math.hypot(re, im)) / env.length)
			}
			return peak / mean
		}
		const out = {
			breaths,
			earlyRms: rms(0.15, 0.45),
			midRms: rms(0.9, 1.2),
			lateRms: rms(1.6, 1.95),
			earlyHarm: harmRatio(783.99, 0.15, 0.45),
			midHarm: harmRatio(783.99, 0.9, 1.2),
			lateHarm: harmRatio(783.99, 1.6, 1.95),
			firstHalfVib: pitchCentsStd(0.2, 0.95),
			secondHalfVib: pitchCentsStd(1.3, 1.95),
			fullVib: pitchCentsStd(0.65, 1.9),
			flutterEarly: envMod(0.1, 0.5, 24, 31),
			flutterLate: envMod(0.7, 1.4, 24, 31),
			slurEarlyRms: rms(0.85, 1.1),
			slurLateRms: rms(1.7, 1.98),
			slurEarlyHarm: harmRatio(587.33, 0.85, 1.1),
			slurLateHarm: harmRatio(587.33, 1.7, 1.98),
		}
		console.log(JSON.stringify(out))
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	return JSON.parse(r.stdout)
}

test('breath marks parse on notes and split holds, validate tags, and stay flute-only', () => {
	const s = compile(song('G5<-------:novib --------:vib'))
	expect(s.errors).toEqual([])
	expect(s.loop.events).toHaveLength(1)
	expect(s.loop.events[0].d).toBeCloseTo(2)
	expect(s.loop.events[0].breath).toEqual([
		{ at: 0, d: 1, shape: '<', vib: 'novib', flutter: false, vel: 1 },
		{ at: 1, d: 1, shape: '', vib: 'vib', flutter: false, vel: 1 },
	])

	// unmarked flute notes and non-flute parts get no breath payload
	expect(compile(song('G5---------------')).loop.events[0].breath).toBeUndefined()
	const oboe = compile(song('G5<-------:novib --------:flutter', 'oboe'))
	expect(oboe.errors).toEqual([])
	expect(oboe.loop.events[0].breath).toBeUndefined()

	// unknown :mark errors cleanly
	const bad = compile(song('G5:bogus---------------'))
	expect(bad.errors).toHaveLength(1)
	expect(bad.errors[0].msg).toContain(':bogus')

	// % copies spans independently and = extends cleanly
	const rep = compile(song('C6---:flutter -------- .... | %'))
	expect(rep.errors).toEqual([])
	expect(rep.loop.events).toHaveLength(2)
	expect(rep.loop.events[1].breath).toEqual(rep.loop.events[0].breath)
	expect(rep.loop.events[1].breath).not.toBe(rep.loop.events[0].breath)

	const held = compile(song('G5<--------------- | ='))
	expect(held.errors).toEqual([])
	expect(held.loop.events).toHaveLength(1)
	expect(held.loop.events[0].d).toBeCloseTo(4)
	expect(held.loop.events[0].breath).toHaveLength(2)
})

test('excerpt trims breath spans to the cut window', () => {
	const whole = compile(song('G5<-------:novib --------:vib'))
	const cut = excerpt(
		whole.loop.events.map((e) => [e, e.t]),
		0,
		1.25,
	)
	expect(cut).toHaveLength(1)
	expect(cut[0].d).toBeCloseTo(1.25)
	expect(cut[0].breath.map((s) => [s.at, s.d])).toEqual([
		[0, 1],
		[1, 0.25],
	])
})

test('swell (<), taper (>) and messa di voce (<>) shape both loudness and upper harmonics', () => {
	const swell = renderMono(song('G5<---------------'))
	expect(swell.breaths).toBe(1)
	expect(20 * Math.log10(swell.lateRms / swell.earlyRms)).toBeGreaterThan(6)
	expect(swell.lateHarm).toBeGreaterThan(swell.earlyHarm * 1.8)

	const taper = renderMono(song('G5>---------------'))
	expect(taper.breaths).toBe(1)
	expect(20 * Math.log10(taper.lateRms / taper.earlyRms)).toBeLessThan(-6)
	expect(taper.lateHarm).toBeLessThan(taper.earlyHarm * 0.6)

	const mdv = renderMono(song('G5<>---------------'))
	expect(mdv.breaths).toBe(1)
	expect(mdv.midRms).toBeGreaterThan(mdv.earlyRms * 1.5)
	expect(mdv.midRms).toBeGreaterThan(mdv.lateRms * 1.5)
	expect(mdv.midHarm).toBeGreaterThan(mdv.earlyHarm * 1.5)
	expect(mdv.midHarm).toBeGreaterThan(mdv.lateHarm * 1.5)
})

test('vibrato switches cleanly between straight (:novib), default and expressive (:vib) on one breath', () => {
	const novib = renderMono(song('G5---------------:novib'))
	const plain = renderMono(song('G5---------------'))
	const wide = renderMono(song('G5---------------:vib'))
	expect(novib.fullVib).toBeLessThan(2)
	expect(plain.fullVib).toBeGreaterThan(novib.fullVib + 4)
	expect(wide.fullVib).toBeGreaterThan(plain.fullVib * 1.4)

	const shift = renderMono(song('G5<-------:novib --------:vib'))
	expect(shift.breaths).toBe(1)
	expect(shift.firstHalfVib).toBeLessThan(2)
	expect(shift.secondHalfVib).toBeGreaterThan(10)
	expect(20 * Math.log10(shift.lateRms / shift.earlyRms)).toBeGreaterThan(6)
})

test('flutter-tongue rolls continuously on one breath without re-attacking and clears into pure tone', () => {
	const fl = renderMono(song('C6---:flutter -------- ....'))
	expect(fl.breaths).toBe(1)
	expect(fl.flutterEarly).toBeGreaterThan(0.18)
	expect(fl.flutterLate).toBeLessThan(0.05)
	expect(fl.flutterEarly).toBeGreaterThan(fl.flutterLate * 5)
})

test('a slurred phrase with a tapering landing note stays on one breath', () => {
	const sl = renderMono(song('Eb5- ~D5- ~C#5- ~D5>---------'))
	expect(sl.breaths).toBe(1)
	expect(20 * Math.log10(sl.slurLateRms / sl.slurEarlyRms)).toBeLessThan(-5)
	expect(sl.slurLateHarm).toBeLessThan(sl.slurEarlyHarm * 0.7)
})

test('The Fourth Tumbler compiles cleanly with its three flute breath gestures and keeps comparisons intact', () => {
	const text = readFileSync(new URL('../music/the-fourth-tumbler.song', import.meta.url), 'utf8')
	const s = compile(text)
	expect(s.errors).toEqual([])
	const fluteIdx = s.voices.findIndex((v) => v.name === 'flute')
	const fluteEvents = s.loop.events.filter((e) => e.v === fluteIdx)
	const shaped = fluteEvents.filter((e) => e.breath)
	expect(shaped).toHaveLength(3)
	expect(shaped.some((e) => e.breath.some((b) => b.shape === '>'))).toBe(true)
	expect(shaped.some((e) => e.breath.some((b) => b.shape === '<' && b.vib === 'novib') && e.breath.some((b) => b.vib === 'vib'))).toBe(true)
	expect(shaped.some((e) => e.breath.some((b) => b.flutter))).toBe(true)
})
