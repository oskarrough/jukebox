import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'

function runNode(code) {
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	if (r.status !== 0) throw new Error(r.stderr || r.stdout || `node exited ${r.status}`)
	return JSON.parse(r.stdout.trim())
}

test('upright bass keeps accurate register pitch, low-G H2>=H1 balance, woody-to-round decay, pull dynamics, and short-note stop', () => {
	const out = runNode(`
		import { renderPhysical } from './src/dsp.js'
		const SR = 44100

		const harm = (s, f, t0, t1, k) => {
			const i0 = Math.floor(t0 * SR), i1 = Math.min(s.length, Math.floor(t1 * SR)), N = Math.max(1, i1 - i0)
			let re = 0, im = 0
			const w = (2 * Math.PI * f * k) / SR
			for (let i = 0; i < N; i++) {
				const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))
				const x = s[i0 + i] * win
				re += x * Math.cos(w * i)
				im += x * Math.sin(w * i)
			}
			return (2 * Math.hypot(re, im)) / N
		}

		const bandRms = (s, t0, t1, fLo, fHi) => {
			const i0 = Math.floor(t0 * SR), i1 = Math.min(s.length, Math.floor(t1 * SR)), N = Math.max(1, i1 - i0)
			const df = SR / N
			const k0 = Math.max(1, Math.floor(fLo / df)), k1 = Math.min(Math.floor(N / 2), Math.ceil(fHi / df))
			let p = 0
			for (let k = k0; k <= k1; k++) {
				let re = 0, im = 0
				const w = (2 * Math.PI * k) / N
				for (let n = 0; n < N; n++) {
					const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (N - 1))
					const x = s[i0 + n] * win
					re += x * Math.cos(w * n)
					im += x * Math.sin(w * n)
				}
				p += (re * re + im * im) / (N * N)
			}
			return Math.sqrt(p)
		}

		const rms = (s, t0, t1) => {
			const i0 = Math.floor(t0 * SR), i1 = Math.min(s.length, Math.floor(t1 * SR))
			let e = 0
			for (let i = i0; i < i1; i++) e += s[i] * s[i]
			return Math.sqrt(e / Math.max(1, i1 - i0))
		}

		const estF = (s, f, t0, winSec) => {
			const i0 = Math.floor(t0 * SR), N = Math.floor(winSec * SR)
			const lag0 = Math.round(SR / f)
			const minL = Math.max(10, Math.floor(lag0 * 0.88)), maxL = Math.ceil(lag0 * 1.12)
			const corrs = new Float64Array(maxL + 2)
			let bestL = minL, bestC = -1e30
			for (let l = minL - 1; l <= maxL + 1; l++) {
				let c = 0
				for (let i = 0; i < N; i++) c += s[i0 + i] * s[i0 + i + l]
				corrs[l] = c
				if (l >= minL && l <= maxL && c > bestC) { bestC = c; bestL = l }
			}
			const cm = corrs[bestL - 1], c0 = corrs[bestL], cp = corrs[bestL + 1]
			const denom = cm - 2 * c0 + cp
			const delta = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (cm - cp)) / denom)) : 0
			return SR / (bestL + delta)
		}

		const pitchErrs = [41.203, 49.0, 55.0, 73.416, 97.999, 130.813].map((f) => {
			const s = renderPhysical('upright', SR, f, 0.5, 0.8, { bright: 1, rel: 0.18 }, 12345)
			if (!s.every(Number.isFinite)) throw new Error('non-finite sample')
			return Math.abs(estF(s, f, 0.22, 0.1) - f) / f
		})

		const g1Soft = renderPhysical('upright', SR, 49.0, 0.5, 0.48, { bright: 1, rel: 0.18 }, 12345)
		const g1Norm = renderPhysical('upright', SR, 49.0, 0.5, 0.8, { bright: 1, rel: 0.18 }, 12345)
		const g1Hard = renderPhysical('upright', SR, 49.0, 0.5, 1.0, { bright: 1, rel: 0.18 }, 12345)
		const g1Forte = renderPhysical('upright', SR, 49.0, 0.5, 1.25, { bright: 1, rel: 0.18 }, 12345)

		const g1H2OverH1Db = 20 * Math.log10(harm(g1Norm, 49.0, 0.1, 0.3, 2) / harm(g1Norm, 49.0, 0.1, 0.3, 1))
		const g1EarlyMidDb = 20 * Math.log10(bandRms(g1Norm, 0.0, 0.06, 450, 2200) / bandRms(g1Norm, 0.15, 0.32, 450, 2200))
		const softAttackRatio = bandRms(g1Soft, 0.0, 0.04, 450, 2400) / bandRms(g1Soft, 0.0, 0.09, 30, 3500)
		const hardAttackRatio = bandRms(g1Hard, 0.0, 0.04, 450, 2400) / bandRms(g1Hard, 0.0, 0.09, 30, 3500)
		const forteAttackRatio = bandRms(g1Forte, 0.0, 0.04, 450, 2400) / bandRms(g1Forte, 0.0, 0.09, 30, 3500)
		const normAttackRatio = bandRms(g1Norm, 0.0, 0.04, 450, 2400) / bandRms(g1Norm, 0.0, 0.09, 30, 3500)
		const fortePeak = g1Forte.reduce((m, x) => Math.max(m, Math.abs(x)), 0)

		const d2Short = renderPhysical('upright', SR, 73.416, 0.25, 0.8, { bright: 1, rel: 0.18 }, 12345)
		const d2Long = renderPhysical('upright', SR, 73.416, 0.75, 0.8, { bright: 1, rel: 0.18 }, 12345)
		const shortStopRatio = rms(d2Short, 0.31, 0.4) / rms(d2Long, 0.31, 0.4)

		const d2Open = renderPhysical('upright', SR, 73.416, 0.6, 0.8, { bright: 1, rel: 0.18 }, 12345)
		const eb2Stop = renderPhysical('upright', SR, 77.782, 0.6, 0.8, { bright: 1, rel: 0.18 }, 12345)
		const openDecay = rms(d2Open, 0.35, 0.48) / rms(d2Open, 0.05, 0.15)
		const stopDecay = rms(eb2Stop, 0.35, 0.48) / rms(eb2Stop, 0.05, 0.15)

		console.log(JSON.stringify({
			maxPitchErr: Math.max(...pitchErrs),
			g1H2OverH1Db,
			g1EarlyMidDb,
			hardVsNormAttackDb: 20 * Math.log10(hardAttackRatio / normAttackRatio),
			forteVsSoftAttackDb: 20 * Math.log10(forteAttackRatio / softAttackRatio),
			softVsNormRmsDb: 20 * Math.log10(rms(g1Soft, 0.02, 0.25) / rms(g1Norm, 0.02, 0.25)),
			fortePeak,
			shortStopRatio,
			openOverStopDecay: openDecay / stopDecay,
		}))
	`)
	expect(out.maxPitchErr).toBeLessThan(0.004)
	// Askenfelt 1982 Fig. 13 directional check on low G1: H2 >= H1 (~+3 to +13 dB on full-toned basses)
	expect(out.g1H2OverH1Db).toBeGreaterThan(2.0)
	expect(out.g1H2OverH1Db).toBeLessThan(14.0)
	// Woody attack clears into round sustain
	expect(out.g1EarlyMidDb).toBeGreaterThan(12.0)
	// Hard pull (! / !!) opens up finger/ebony attack relative to soft/normal pulls without clipping
	expect(out.hardVsNormAttackDb).toBeGreaterThan(0.7)
	expect(out.forteVsSoftAttackDb).toBeGreaterThan(1.5)
	expect(out.softVsNormRmsDb).toBeLessThan(-4.0)
	expect(out.fortePeak).toBeLessThan(0.98)
	// Short note stops cleanly in the pocket; open string sustains slightly longer than stopped neighbor
	expect(out.shortStopRatio).toBeLessThan(0.25)
	expect(out.openOverStopDecay).toBeGreaterThan(1.2)
})

test('repeated upright bass plucks alternate physically instead of replaying bit-identical cached clones', () => {
	const out = runNode(`
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { compile } from './src/score.js'
		import { createSynth } from './src/synth.js'
		const SR = 44100
		const text = 'reverb 0\\ntempo 120\\nvoice bass upright rel=0.18\\npattern A\\nbass | D2- .. D2- .. D2- .. D2- .. |\\nloop A'
		const s = compile(text)
		const ctx = new OfflineAudioContext(2, Math.ceil(SR * 2.2), SR)
		const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
		const session = synth.session(s)
		for (const e of s.loop.events) session.play(e, 0.05 + e.t)
		const buf = await ctx.startRendering()
		const y = buf.getChannelData(0)
		const slice = (t0) => y.slice(Math.floor(t0 * SR), Math.floor((t0 + 0.22) * SR))
		const a = slice(0.05), b = slice(0.55), c = slice(1.05), d = slice(1.55)
		const relDiff = (u, v) => {
			let de = 0, e = 0
			for (let i = 0; i < u.length; i++) { de += (u[i] - v[i]) ** 2; e += u[i] * u[i] }
			return Math.sqrt(de / Math.max(1e-18, e))
		}
		const rms = (u) => Math.sqrt(u.reduce((s, x) => s + x * x, 0) / u.length)
		console.log(JSON.stringify({
			diff01: relDiff(a, b),
			diff12: relDiff(b, c),
			diff02: relDiff(a, c),
			diff03: relDiff(a, d),
			rmsRatio01: rms(b) / rms(a),
		}))
	`)
	// Consecutive plucks differ subtly (not bit-identical clones), wrap cleanly on slot 3, and stay level-matched
	expect(out.diff01).toBeGreaterThan(0.02)
	expect(out.diff12).toBeGreaterThan(0.02)
	expect(out.diff02).toBeGreaterThan(0.02)
	expect(out.diff03).toBeLessThan(0.015)
	expect(out.rmsRatio01).toBeGreaterThan(0.88)
	expect(out.rmsRatio01).toBeLessThan(1.12)
})

test('The Fourth Tumbler bass part compiles cleanly with expressive pull contrast on 0:06 pickup and 0:08 groove', () => {
	const text = readFileSync(new URL('../music/the-fourth-tumbler.song', import.meta.url), 'utf8')
	const s = compile(text)
	expect(s.errors).toEqual([])
	const bassIdx = s.voices.findIndex((v) => v.name === 'bass')
	const introBass = s.intro.events.filter((e) => e.v === bassIdx)
	const loopBass = s.loop.events.filter((e) => e.v === bassIdx)
	expect(introBass).toHaveLength(6)
	expect(introBass.length + loopBass.length).toBe(161)
	// Exposed 0:06 pickup contrasts hard pull (!), slide (~), and soft pull (?)
	expect(introBass[0].vel).toBeGreaterThan(0.95)
	expect(introBass[1].g).toBe(31)
	expect(introBass[2].vel).toBeLessThan(0.55)
	// 0:08 groove bar 1 digs in (G1!) while bar 2 contrasts with an unmarked medium G1
	const aBar1 = loopBass.find((e) => Math.abs(e.t) < 0.01)
	const aBar2 = loopBass.find((e) => Math.abs(e.t - 2.0) < 0.01)
	expect(aBar1.vel).toBeGreaterThan(0.95)
	expect(aBar2.vel).toBeCloseTo(0.8, 2)
})
