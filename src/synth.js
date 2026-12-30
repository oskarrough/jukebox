// The Web Audio synth, started from Simon Willison's Scrimshaw Jukebox
// (https://tools.simonwillison.net/scrimshaw-jukebox, Apache License 2.0, see LICENSE here).
// Ours now: change it to whatever the game needs.

import { cleanguitar } from './cleanguitar.js'
import { clavinet } from './clavinet.js'
import { trumpet } from './trumpet.js'
import { upcoming } from './sequence.js'
import { crush, push } from './crush.js'
import { wah } from './wah.js'
import { amp, cleanAmp } from './amp.js'
import { handNotes } from './guitar-hand.js'
import {
	isPhysical,
	leans,
	notesOf,
	physicalDrum,
	physicalVoice,
	playGolpe,
	playHowl,
	prepareAhead,
	prepareBatch,
	stopPrepare,
	strikeConga,
	strikeCrash,
	strikeHat,
	strikeRide,
	strikeRoof,
	warmDsp,
} from './dsp.js'

const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)

/* --------------------------------------------------------------- helpers */
function G(S, v = 0) {
	const g = S.ctx.createGain()
	g.gain.value = v
	return g
}
function F(S, type, f, q = 0.7, gainDb) {
	const b = S.ctx.createBiquadFilter()
	b.type = type
	b.frequency.value = clamp(f, 10, S.nyq * 0.95)
	b.Q.value = q
	if (gainDb != null) b.gain.value = gainDb
	return b
}
function O(S, type, f, t, stop, p, ratio = 1, detune = 0) {
	const o = S.ctx.createOscillator()
	if (typeof type === 'string') o.type = type
	else o.setPeriodicWave(type)
	const ff = clamp(f * ratio, 1, S.nyq * 0.98)
	if (p && p.from) {
		o.frequency.setValueAtTime(clamp(p.from * ratio, 1, S.nyq * 0.98), t)
		o.frequency.exponentialRampToValueAtTime(ff, t + p.glide)
	} else o.frequency.setValueAtTime(ff, t)
	if (detune) o.detune.value = detune
	o.start(t)
	if (stop < Infinity) o.stop(stop)
	return o
}
// sustained envelope; returns time when the voice is silent, never for a held note (d Infinity)
function adsr(param, t, d, { a = 0.01, dc = 0.1, s = 1, r = 0.1, peak = 1 }) {
	const tOn = t + a,
		tOff = Math.max(t + d, tOn + 0.003)
	param.setValueAtTime(0, t)
	param.linearRampToValueAtTime(peak, tOn)
	if (tOff === Infinity) {
		if (s < 1) param.setTargetAtTime(peak * s, tOn, Math.max(0.002, dc / 3))
		return Infinity
	}
	// Pin the level where the release starts: node-web-audio-api otherwise
	// extrapolates the previous event into the release target and can produce
	// invalid samples (a flat sustain, or a decay that has long since settled).
	if (s < 1) {
		const tau = Math.max(0.002, dc / 3)
		param.setTargetAtTime(peak * s, tOn, tau)
		param.setValueAtTime(peak * s + peak * (1 - s) * Math.exp(-(tOff - tOn) / tau), tOff)
	} else param.setValueAtTime(peak, tOff)
	param.setTargetAtTime(0, tOff, Math.max(0.002, r / 4))
	return tOff + r * 1.8 + 0.03
}
// struck envelope; optional damping time
function perc(param, t, { a = 0.002, tau = 0.3, peak = 1, damp = null, dampTau = 0.06 }) {
	param.setValueAtTime(0, t)
	param.linearRampToValueAtTime(peak, t + a)
	param.setTargetAtTime(0, t + a, Math.max(0.002, tau))
	let end = t + a + tau * 7
	if (damp != null && damp + dampTau * 7 < end) {
		const td = Math.max(damp, t + a + 0.002)
		param.setTargetAtTime(0, td, dampTau)
		end = td + dampTau * 7
	}
	return end
}
function partial(S, out, t, f, opt) {
	if (f >= S.nyq * 0.9) return
	const g = G(S)
	g.connect(out)
	const end = perc(g.gain, t, opt)
	const o = O(S, opt.type || 'sine', f, t, end)
	if (opt.bend) {
		o.frequency.setValueAtTime(f * opt.bend, t)
		o.frequency.setTargetAtTime(f, t, opt.bendTau || 0.02)
	}
	o.connect(g)
	return end
}
function noise(S, out, t, { type = 'bandpass', f = 2000, q = 1, a = 0.001, tau = 0.01, peak = 0.1 }) {
	const src = S.ctx.createBufferSource()
	src.buffer = S.noise
	src.loop = true
	const fl = F(S, type, f, q)
	const g = G(S)
	g.gain.setValueAtTime(0, t)
	g.gain.linearRampToValueAtTime(peak, t + a)
	g.gain.setTargetAtTime(0, t + a, Math.max(0.001, tau))
	src.connect(fl).connect(g).connect(out)
	src.start(t, Math.random() * (S.noise.duration - 0.5))
	src.stop(t + a + tau * 7 + 0.01)
	return { src, fl, g }
}
function noiseSrc(S, t, stop) {
	const src = S.ctx.createBufferSource()
	src.buffer = S.noise
	src.loop = true
	src.start(t, Math.random() * (S.noise.duration - 0.5))
	if (stop < Infinity) src.stop(stop)
	return src
}
function vibrato(S, t, stop, targets, { rate = 5, depth = 10, delay = 0.2, rise = 0.3 }) {
	const lfo = S.ctx.createOscillator()
	lfo.frequency.value = rate * (0.94 + Math.random() * 0.12)
	const g = G(S)
	g.gain.setValueAtTime(0, t)
	g.gain.setValueAtTime(0, t + delay)
	g.gain.linearRampToValueAtTime(depth, t + delay + rise)
	lfo.connect(g)
	targets.forEach((o) => g.connect(o.detune))
	lfo.start(t)
	if (stop < Infinity) lfo.stop(stop)
	return lfo
}
/* -------------------------------------------------------------- waveforms */
const WAVES = {
	organ: [1, 0.8, 0.5, 0.42, 0, 0.25, 0, 0.2],
	pipe: [1, 0.55, 0.32, 0.4, 0.08, 0.18, 0, 0.2, 0, 0.07, 0, 0.06],
	clarinet: [1, 0.05, 0.72, 0.04, 0.45, 0.02, 0.26, 0, 0.12, 0, 0.06],
	oboe: [0.5, 1, 0.85, 0.5, 0.36, 0.22, 0.15, 0.1, 0.06],
	bassoon: [0.45, 1, 0.78, 0.56, 0.42, 0.3, 0.22, 0.14, 0.1, 0.06],
	reed: [1, 0.55, 0.45, 0.32, 0.3, 0.22, 0.18, 0.13, 0.11, 0.08, 0.06, 0.05],
	horn: [1, 0.5, 0.3, 0.18, 0.1, 0.05],
}
function wave(S, name) {
	if (!S.waves[name]) {
		const h = WAVES[name],
			n = h.length + 1
		const re = new Float32Array(n),
			im = new Float32Array(n)
		h.forEach((a, i) => {
			im[i + 1] = a
		})
		S.waves[name] = S.ctx.createPeriodicWave(re, im)
	}
	return S.waves[name]
}

/* -------------------------------------------- plucked strings (Karplus-Strong) */
const STRINGS = 160 // how many to keep
function ks(S, f, cfg) {
	const sr = S.ctx.sampleRate
	const N = Math.max(2, Math.floor(sr / f - cfg.b))
	const key = cfg.id + ':' + N
	let e = S.ks.get(key)
	if (!e) {
		const len = Math.floor(sr * cfg.dur)
		const buf = S.ctx.createBuffer(1, len, sr)
		const y = buf.getChannelData(0)
		let lp = 0,
			mean = 0
		for (let i = 0; i < N; i++) {
			lp += (1 - cfg.color) * (Math.random() * 2 - 1 - lp)
			y[i] = lp
			mean += lp
		}
		mean /= N
		let pk = 1e-6
		for (let i = 0; i < N; i++) {
			y[i] -= mean
			pk = Math.max(pk, Math.abs(y[i]))
		}
		for (let i = 0; i < N; i++) y[i] /= pk
		const b = cfg.b,
			dk = cfg.decay
		let before = 0
		for (let i = N; i < len; i++) {
			const x = y[i - N]
			y[i] = dk * ((1 - b) * x + b * before)
			before = x
		}
		const fade = Math.floor(len * 0.25)
		for (let i = 0; i < fade; i++) {
			const k = i / fade
			y[len - fade + i] *= (1 - k) * (1 - k)
		}
		e = { buf, f0: sr / (N + b) }
	}
	// Last used goes to the back, so a full cache drops the string unheard longest.
	S.ks.delete(key)
	S.ks.set(key, e)
	if (S.ks.size > STRINGS) S.ks.delete(S.ks.keys().next().value)
	return e
}
function pluck(S, out, t, d, f, v, cfg, chain) {
	const e = ks(S, f, cfg)
	const src = S.ctx.createBufferSource()
	src.buffer = e.buf
	const rate = f / e.f0
	src.playbackRate.value = rate
	const g = G(S)
	const end = perc(g.gain, t, { a: 0.001, tau: 50, peak: v, damp: t + d + cfg.hang, dampTau: cfg.dampTau })
	let node = src
	for (const n of chain) {
		node.connect(n)
		node = n
	}
	node.connect(g).connect(out)
	src.start(t)
	src.stop(Math.min(end, t + e.buf.duration / rate))
}

const PLUCK = {
	harp: { id: 'harp', b: 0.45, decay: 0.9985, color: 0.55, dur: 2.8, hang: 1.4, dampTau: 0.25 },
	banjo: { id: 'banjo', b: 0.18, decay: 0.988, color: 0.05, dur: 1.1, hang: 0.1, dampTau: 0.05 },
	harpsichord: { id: 'hpsi', b: 0.14, decay: 0.994, color: 0, dur: 1.6, hang: 0.12, dampTau: 0.05 },
	pizz: { id: 'pizz', b: 0.5, decay: 0.982, color: 0.6, dur: 0.8, hang: 0.15, dampTau: 0.05 },
	oud: { id: 'oud', b: 0.42, decay: 0.993, color: 0.5, dur: 1.4, hang: 0.12, dampTau: 0.07 },
	qanun: { id: 'qanun', b: 0.22, decay: 0.9965, color: 0.2, dur: 2.2, hang: 0.5, dampTau: 0.15 },
	ebass: { id: 'ebass', b: 0.3, decay: 0.998, color: 0.35, dur: 2.2, hang: 0.03, dampTau: 0.05 },
	saz: { id: 'saz', b: 0.16, decay: 0.991, color: 0.08, dur: 1.1, hang: 0.08, dampTau: 0.05 },
	wah: { id: 'gtr', b: 0.38, decay: 0.997, color: 0.4, dur: 1.9, hang: 0.05, dampTau: 0.06 },
}
// The strings one note plucks, as ratios of its pitch, where it's more than one.
const COURSES = { harpsichord: [1, 2], oud: [1, 1.0025], saz: [1, 1.0021, 2], qanun: [1, 1.0018, 0.9983] }
// a soft clip, for the 808
function saturate(S) {
	if (!S.curve) {
		S.curve = new Float32Array(1024)
		for (let i = 0; i < 1024; i++) S.curve[i] = Math.tanh(((i / 1023) * 2 - 1) * 2.2)
	}
	const w = S.ctx.createWaveShaper()
	w.curve = S.curve
	return w
}

/* ------------------------------------------------------------ instruments */
// play(S, out, t, dur, freq, vel, p) ; p = {from, glide, bright, att, rel, drive}
// A sound with a cutoff(f, bright) can also be held, by session.hold: its play takes an endless dur and gives back
// what a held note moves: { oscs, filter, sources, rel }, sources being all there is to stop. harmonics is how many
// a held note's tone can open it to, 64 unless it says; past what its wave has, the hand would move nothing.
// open(f, tone) replaces that for a sound that doesn't open by harmonics.
const INST = {
	drip: {
		rev: 0.35,
		level: 0.4,
		play: physicalVoice('drip'),
	},
	steeldrum: {
		rev: 0.22,
		level: 0.66,
		play(S, out, t, d, f, v, p) {
			const tau = clamp(0.5 * Math.pow(440 / f, 0.45), 0.15, 1.1)
			const lp = F(S, 'lowpass', 5200 * p.bright, 0.5)
			lp.connect(out)
			const damp = t + d + 0.9
			;[
				[1, 1, 1, 0.002],
				[1.0035, 0.32, 1.1, 0.002],
				[2, 0.52, 0.55, 0.016],
				[3, 0.17, 0.32, 0.004],
				[4.07, 0.06, 0.18, 0.002],
			].forEach(([r, a, tm, at]) => partial(S, lp, t, f * r, { a: at, tau: tau * tm, peak: v * a * 0.5, damp }))
			noise(S, lp, t, { f: 2600, q: 0.8, tau: 0.006, peak: v * 0.05 })
		},
	},
	marimba: {
		rev: 0.18,
		level: 0.71,
		play: physicalVoice('marimba'),
	},
	piano: {
		rev: 0.32,
		level: 3.2,
		play: physicalVoice('piano'),
	},
	rhodes: {
		rev: 0.25,
		level: 0.9,
		play: physicalVoice('rhodes'),
	},
	clavinet: { ...clavinet.mix, play: physicalVoice('clavinet') },
	vibes: {
		rev: 0.35,
		level: 0.62,
		play: physicalVoice('vibes'),
	},
	celesta: {
		rev: 0.35,
		level: 0.63,
		play(S, out, t, d, f, v, p) {
			const tau = clamp(0.55 * Math.pow(440 / f, 0.3), 0.2, 0.9)
			partial(S, out, t, f, { a: 0.002, tau, peak: v * 0.7 })
			partial(S, out, t, f * 2, { a: 0.001, tau: tau * 0.4, peak: v * 0.14 })
			partial(S, out, t, f * 4.02, { a: 0.001, tau: tau * 0.12, peak: v * 0.1 * p.bright })
			noise(S, out, t, { f: 5000, q: 1, tau: 0.003, peak: v * 0.04 })
		},
	},
	glock: {
		rev: 0.35,
		level: 0.53,
		play(S, out, t, d, f, v, p) {
			partial(S, out, t, f, { a: 0.001, tau: 0.7, peak: v * 0.6 })
			partial(S, out, t, f * 2.76, { a: 0.001, tau: 0.22, peak: v * 0.25 * p.bright })
			partial(S, out, t, f * 5.4, { a: 0.001, tau: 0.07, peak: v * 0.14 * p.bright })
			partial(S, out, t, f * 8.93, { a: 0.001, tau: 0.03, peak: v * 0.06 * p.bright })
		},
	},
	xylophone: {
		rev: 0.2,
		level: 0.72,
		play(S, out, t, d, f, v, p) {
			const tau = clamp(0.13 * Math.sqrt(440 / f), 0.05, 0.25)
			partial(S, out, t, f, { a: 0.001, tau, peak: v * 0.75 })
			partial(S, out, t, f * 3, { a: 0.001, tau: tau * 0.4, peak: v * 0.35 * p.bright })
			partial(S, out, t, f * 6, { a: 0.001, tau: tau * 0.15, peak: v * 0.1 * p.bright })
			noise(S, out, t, { f: 4000, q: 1, tau: 0.004, peak: v * 0.1 })
		},
	},
	musicbox: {
		rev: 0.4,
		level: 0.64,
		play(S, out, t, d, f, v, p) {
			partial(S, out, t, f, { a: 0.001, tau: 0.5, peak: v * 0.7 })
			partial(S, out, t, f * 3, { a: 0.001, tau: 0.12, peak: v * 0.12 })
			partial(S, out, t, f * 5.2, { a: 0.001, tau: 0.05, peak: v * 0.06 * p.bright })
			noise(S, out, t, { f: 7000, q: 2, tau: 0.002, peak: v * 0.05 })
		},
	},
	bell: {
		rev: 0.45,
		level: 0.71,
		play(S, out, t, d, f, v, p) {
			const damp = t + d + 3
			;[
				[0.5, 0.35, 3.5],
				[1, 1, 2.4],
				[1.19, 0.55, 1.7],
				[1.5, 0.38, 1.4],
				[2, 0.45, 1.1],
				[2.52, 0.22, 0.8],
				[3.01, 0.16, 0.55],
				[4.1, 0.08, 0.35],
			].forEach(([r, a, tau]) => partial(S, out, t, f * r, { a: 0.002, tau, peak: v * a * 0.35, damp, dampTau: 0.4 }))
			noise(S, out, t, { f: f * 4, q: 1, tau: 0.01, peak: v * 0.05 })
		},
	},
	organ: {
		rev: 0.15,
		level: 0.98,
		harmonics: 10, // its wave has 8
		cutoff: (f, bright) => 5500 * bright,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', this.cutoff(f, p.bright), 0.5)
			lp.connect(g).connect(out)
			const rel = p.rel || 0.06
			const end = adsr(g.gain, t, d, { a: p.att || 0.005, r: rel, peak: v * 0.5 })
			const o = O(S, wave(S, 'organ'), f, t, end, p)
			o.connect(lp)
			const lfo = vibrato(S, t, end, [o], { rate: 6.3, depth: 5, delay: 0, rise: 0.05 })
			noise(S, out, t, { type: 'lowpass', f: 2500, q: 0.5, tau: 0.002, peak: v * 0.1 })
			return { oscs: [o], filter: lp, sources: [o, lfo], rel }
		},
	},
	pipe: {
		rev: 0.55,
		level: 1.01,
		harmonics: 16, // its wave has 12
		cutoff: (f, bright) => 4200 * bright,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', this.cutoff(f, p.bright), 0.5)
			lp.connect(g).connect(out)
			const rel = p.rel || 0.28
			const end = adsr(g.gain, t, d, { a: p.att || 0.06, r: rel, peak: v * 0.38 })
			const o = O(S, wave(S, 'pipe'), f, t, end, p)
			o.connect(lp)
			const sub = G(S, 0.45)
			sub.connect(lp)
			const low = O(S, 'sine', f, t, end, p, 0.5)
			low.connect(sub)
			noise(S, out, t, { f: f * 3, q: 2, a: 0.01, tau: 0.02, peak: v * 0.04 })
			return { oscs: [o, low], filter: lp, sources: [o, low], rel }
		},
	},
	strings: {
		rev: 0.4,
		level: 3.18,
		cutoff: (f, bright) => Math.min(9000, (1300 + f * 2.6) * bright),
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', this.cutoff(f, p.bright), 0.6)
			lp.connect(g).connect(out)
			const rel = p.rel || 0.38
			const end = adsr(g.gain, t, d, { a: p.att || 0.16, dc: 0.3, s: 0.9, r: rel, peak: v * 0.5 })
			const os = [-8, 0, 8].map((c) => {
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				const og = G(S, 0.22)
				o.connect(og).connect(lp)
				return o
			})
			const lfo = vibrato(S, t, end, os, { rate: 5.3, depth: 7, delay: 0.15, rise: 0.4 })
			return { oscs: os, filter: lp, sources: [...os, lfo], rel }
		},
	},
	pad: {
		rev: 0.5,
		level: 2.18,
		harmonics: 32, // soft even when open
		cutoff: (f, bright) => (600 + f * 1.4) * bright,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', this.cutoff(f, p.bright), 0.9)
			lp.connect(g).connect(out)
			const rel = p.rel || 1.0
			const end = adsr(g.gain, t, d, { a: p.att || 0.5, r: rel, peak: v * 0.45 })
			const os = [-12, 0, 11].map((c) => {
				const og = G(S, 0.24)
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				o.connect(og).connect(lp)
				return o
			})
			return { oscs: os, filter: lp, sources: os, rel }
		},
	},
	choir: {
		rev: 0.5,
		level: 2.02,
		cutoff: () => 12000,
		open: (f, tone) => mouth(1090, f, tone),
		play(S, out, t, d, f, v, p) {
			return choirVoice(S, out, t, d, f, v, p, [
				[730, 7, 1],
				[1090, 8, 0.55],
				[2440, 10, 0.25],
			])
		},
	},
	voices: {
		rev: 0.5,
		level: 2.01,
		cutoff: () => 12000,
		open: (f, tone) => mouth(820, f, tone),
		play(S, out, t, d, f, v, p) {
			return choirVoice(S, out, t, d, f, v, p, [
				[380, 6, 1],
				[820, 8, 0.35],
				[2500, 10, 0.1],
			])
		},
	},
	brass: {
		rev: 0.25,
		level: 0.83,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', f, 1.3)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.03, dc: 0.2, s: 0.85, r: p.rel || 0.12, peak: v * 0.42 })
			const pk = Math.min(11000, (f * 5 + 700) * p.bright * (0.55 + 0.45 * v))
			lp.frequency.setValueAtTime(f * 1.1, t)
			lp.frequency.linearRampToValueAtTime(pk, t + 0.06)
			lp.frequency.setTargetAtTime(f * 1.2 + (pk - f) * 0.5, t + 0.06, 0.2)
			const os = [-5, 5].map((c) => {
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				o.connect(lp)
				return o
			})
			vibrato(S, t, end, os, { rate: 5.2, depth: 6, delay: 0.35, rise: 0.3 })
		},
	},
	trumpet: { ...trumpet.mix, play: physicalVoice('trumpet') },
	bassclarinet: {
		rev: 0.21,
		level: 1.65,
		play: physicalVoice('bassclarinet'),
	},
	sax: {
		rev: 0.28,
		level: 0.85,
		play: physicalVoice('sax'),
	},
	horn: {
		rev: 0.4,
		level: 0.7,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', f * 2, 0.8)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.06, dc: 0.3, s: 0.9, r: p.rel || 0.2, peak: v * 0.5 })
			lp.frequency.setValueAtTime(f * 1.2, t)
			lp.frequency.linearRampToValueAtTime(Math.min(6000, (f * 3 + 300) * p.bright), t + 0.08)
			const o1 = O(S, 'sawtooth', f, t, end, p)
			const g1 = G(S, 0.5)
			o1.connect(g1).connect(lp)
			const o2 = O(S, wave(S, 'horn'), f, t, end, p, 1, 4)
			o2.connect(lp)
			vibrato(S, t, end, [o1, o2], { rate: 4.8, depth: 5, delay: 0.4, rise: 0.4 })
		},
	},
	tuba: {
		rev: 0.2,
		level: 0.7,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', (f * 3 + 150) * p.bright, 1.0)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.035, dc: 0.2, s: 0.8, r: p.rel || 0.1, peak: v * 0.55 })
			O(S, 'sawtooth', f, t, end, p).connect(lp)
			const sg = G(S, 0.5)
			O(S, 'sine', f, t, end, p).connect(sg).connect(lp)
		},
	},
	flute: {
		rev: 0.38,
		level: 1.0,
		play(S, out, t, d, f, v, p) {
			const hasExpr = Boolean(p.breath || p.slur?.some((n) => n.breath))
			const g = G(S)
			// a slurred or breath-shaped phrase goes out through one more gain, for loudness and swells
			const mix = p.slur || hasExpr ? G(S, 1) : out
			const end = adsr(g.gain, t, d, { a: p.att || 0.055, dc: 0.15, s: 0.85, r: p.rel || 0.09, peak: v * 0.48 })
			const o1 = O(S, 'sine', f, t, end, p)
			const g1 = G(S, 0.75)
			o1.connect(g1).connect(g)
			const o2 = O(S, 'triangle', f, t, end, p)
			const g2 = G(S, 0.22 * p.bright)
			const o3 = O(S, 'sine', f, t, end, p, 2)
			const g3 = G(S, 0.07)
			// breath
			const n = noiseSrc(S, t, end)
			const hp = F(S, 'bandpass', Math.min(f * 2.2, 9000), 0.7)
			const ng = G(S)
			ng.gain.setValueAtTime(0, t)
			ng.gain.linearRampToValueAtTime(v * 0.05, t + 0.03)
			ng.gain.setTargetAtTime(v * 0.012, t + 0.03, 0.06)
			// pin the level where the breath stops (see adsr)
			const tb = Math.max(t + d, t + 0.04)
			ng.gain.setValueAtTime(v * 0.012 + v * 0.038 * Math.exp(-(tb - t - 0.03) / 0.06), tb)
			ng.gain.setTargetAtTime(0, tb, 0.03)
			// Slurred notes: the same breath moves to each new pitch.
			let last = f
			for (const next of p.slur ?? []) {
				const at = t + next.at
				for (const [o, r] of [
					[o1, 1],
					[o2, 1],
					[o3, 2],
				]) {
					o.frequency.setValueAtTime(last * r, at)
					o.frequency.exponentialRampToValueAtTime(next.f * r, at + Math.min(p.glide, next.d))
				}
				if (!hasExpr) {
					hp.frequency.setTargetAtTime(Math.min(next.f * 2.2, 9000), at, 0.01)
					mix.gain.setTargetAtTime(next.vel, at, 0.01)
				}
				last = next.f
			}
			if (!hasExpr) {
				if (p.slur) mix.connect(out)
				g.connect(mix)
				o2.connect(g2).connect(g)
				o3.connect(g3).connect(g)
				vibrato(S, t, end, [o1, o2, o3], { rate: 5, depth: 13, delay: 0.22, rise: 0.35 })
				n.connect(hp).connect(ng).connect(mix)
				return
			}
			// Flatten the phrase into contiguous breath segments across the first note and any slurred notes.
			const segs = []
			const pushNote = (off, dur, freq, vel, breath) => {
				if (breath?.length) {
					for (let i = 0; i < breath.length; i++) {
						const s = breath[i]
						if (s.at >= dur) break
						const sd = Math.min(s.d, dur - s.at)
						if (sd > 0.001)
							segs.push({
								at: off + s.at,
								d: sd,
								f: freq,
								vel: vel * s.vel,
								shape: s.shape,
								vib: s.vib,
								flutter: s.flutter,
								start: i === 0,
							})
					}
				} else if (dur > 0.001) segs.push({ at: off, d: dur, f: freq, vel, shape: '', vib: null, flutter: false, start: true })
			}
			pushNote(0, p.slur ? p.slur[0].at : d, f, 1, p.breath)
			for (let i = 0; i < (p.slur?.length ?? 0); i++) {
				const cur = p.slur[i]
				const dur = i + 1 < p.slur.length ? p.slur[i + 1].at - cur.at : cur.d
				pushNote(cur.at, dur, cur.f, cur.vel, cur.breath)
			}
			const hasVib = segs.some((s) => s.vib != null)
			const hasFlutter = segs.some((s) => s.flutter)
			const airMod = G(S, 1)
			let tail = mix
			let vibAmp = null
			if (hasVib) {
				vibAmp = G(S, 1)
				tail.connect(vibAmp)
				tail = vibAmp
			}
			let flutterGain = null,
				harms = null,
				airFlutter = null
			if (hasFlutter) {
				flutterGain = G(S, 1)
				tail.connect(flutterGain)
				tail = flutterGain
				harms = G(S, 1)
				o2.connect(g2).connect(harms)
				o3.connect(g3).connect(harms)
				harms.connect(g)
				airFlutter = G(S, 1)
				n.connect(hp).connect(ng).connect(airMod).connect(airFlutter).connect(mix)
			} else {
				o2.connect(g2).connect(g)
				o3.connect(g3).connect(g)
				n.connect(hp).connect(ng).connect(airMod).connect(mix)
			}
			g.connect(mix)
			tail.connect(out)
			// Breath pressure shapes loudness, upper harmonics (o2, o3) and embouchure air together.
			const g2At = (b) => 0.22 * p.bright * clamp(0.1 + 0.9 * b * b, 0.22, 2.2)
			const g3At = (b) => 0.07 * clamp(0.05 + 0.95 * b * b * b, 0.1, 3.0)
			const hpAt = (freq, b) => Math.min(freq * clamp(1.4 + 0.8 * b, 1.65, 2.8), 9000)
			const airAt = (b) => clamp(0.45 + 0.55 * b, 0.55, 1.55)
			const setB = (at, b, vel, freq, ramp) => {
				const fn = ramp ? 'exponentialRampToValueAtTime' : 'setValueAtTime'
				mix.gain[fn](Math.max(0.01, vel * b), at)
				g2.gain[fn](Math.max(0.001, g2At(b)), at)
				g3.gain[fn](Math.max(0.001, g3At(b)), at)
				hp.frequency[fn](Math.max(40, hpAt(freq, b)), at)
				airMod.gain[fn](airAt(b), at)
			}
			let curB = 1,
				curVel = 1,
				curF = f,
				lastBAt = -1
			for (let i = 0; i < segs.length; i++) {
				const s = segs[i]
				const t0 = t + s.at,
					t1 = t0 + s.d
				let b0 = s.start ? 1 : curB,
					bMid = null,
					b1 = b0
				if (s.shape === '<') {
					b0 = s.start ? 0.42 : curB
					b1 = Math.min(1.5, Math.max(b0 * 1.45, 1.35))
				} else if (s.shape === '>') {
					b0 = s.start ? 1.2 : curB
					b1 = 0.32
				} else if (s.shape === '<>') {
					b0 = s.start ? 0.42 : curB
					bMid = Math.min(1.5, Math.max(b0 * 1.45, 1.35))
					b1 = 0.36
				} else if (s.shape === '><') {
					b0 = s.start ? 1.2 : curB
					bMid = 0.44
					b1 = 1.3
				}
				let rampFrom = t0
				if (i === 0) {
					setB(t0, b0, s.vel, s.f, false)
					lastBAt = t0
				} else {
					if (t0 > lastBAt + 1e-6) {
						setB(t0, curB, curVel, curF, false)
						lastBAt = t0
					}
					if (Math.abs(b0 * s.vel - curB * curVel) > 0.005 || Math.abs(b0 - curB) > 0.005 || s.f !== curF) {
						const join = Math.min(0.025, s.d * 0.25)
						if (join > 0.002) {
							rampFrom = t0 + join
							setB(rampFrom, b0, s.vel, s.f, true)
							lastBAt = rampFrom
						} else {
							setB(t0, b0, s.vel, s.f, false)
							lastBAt = t0
						}
					}
				}
				if (bMid != null && t1 - rampFrom > 0.006) {
					const tm = rampFrom + (t1 - rampFrom) * 0.5
					setB(tm, bMid, s.vel, s.f, true)
					setB(t1, b1, s.vel, s.f, true)
					lastBAt = t1
				} else if (b1 !== b0 && t1 - rampFrom > 0.003) {
					setB(t1, b1, s.vel, s.f, true)
					lastBAt = t1
				}
				curB = b1
				curVel = s.vel
				curF = s.f
			}
			// Vibrato: default, straight (:novib), or warm/expressive (:vib) shifting within one breath.
			if (!hasVib) {
				vibrato(S, t, end, [o1, o2, o3], { rate: 5, depth: 13, delay: 0.22, rise: 0.35 })
			} else {
				const VIB = {
					novib: { rate: 5, depth: 0, amp: 0 },
					default: { rate: 5, depth: 13, amp: 0 },
					vib: { rate: 5.8, depth: 26, amp: 0.09 },
				}
				const jitter = 0.94 + Math.random() * 0.12
				const lfo = S.ctx.createOscillator()
				const vp = G(S, 0)
				const va = G(S, 0)
				lfo.connect(vp)
				for (const o of [o1, o2, o3]) vp.connect(o.detune)
				lfo.connect(va).connect(vibAmp.gain)
				lfo.start(t)
				lfo.stop(end)
				let curRate = 5,
					curDepth = 0,
					curAmp = 0,
					lastV = t
				const pinV = (at) => {
					if (at > lastV + 1e-6) {
						lfo.frequency.setValueAtTime(curRate * jitter, at)
						vp.gain.setValueAtTime(curDepth, at)
						va.gain.setValueAtTime(curAmp, at)
					}
				}
				const rampV = (at, rate, depth, amp) => {
					lfo.frequency.linearRampToValueAtTime(rate * jitter, at)
					vp.gain.linearRampToValueAtTime(depth, at)
					va.gain.linearRampToValueAtTime(amp, at)
					curRate = rate
					curDepth = depth
					curAmp = amp
					lastV = at
				}
				for (let i = 0; i < segs.length; i++) {
					const s = segs[i]
					const t0 = t + s.at,
						t1 = t0 + s.d
					const cfg = VIB[s.vib ?? 'default']
					if (i === 0) {
						curRate = cfg.rate
						lfo.frequency.setValueAtTime(curRate * jitter, t0)
						vp.gain.setValueAtTime(0, t0)
						va.gain.setValueAtTime(0, t0)
						lastV = t0
						if (cfg.depth > 0) {
							const delay = s.vib === 'vib' ? 0.06 : 0.22
							const rise = s.vib === 'vib' ? 0.22 : 0.35
							if (t0 + delay < t1) {
								pinV(t0 + delay)
								const endR = Math.min(t1, t0 + delay + rise)
								const frac = (endR - (t0 + delay)) / rise
								rampV(endR, cfg.rate, cfg.depth * frac, cfg.amp * frac)
							}
						}
					} else if (cfg.depth !== curDepth || cfg.rate !== curRate || cfg.amp !== curAmp) {
						pinV(t0)
						const dur = Math.min(s.d * 0.65, cfg.depth === 0 ? 0.12 : s.vib === 'vib' ? 0.26 : 0.2)
						if (dur > 0.002) rampV(t0 + dur, cfg.rate, cfg.depth, cfg.amp)
						else {
							curRate = cfg.rate
							curDepth = cfg.depth
							curAmp = cfg.amp
							lfo.frequency.setValueAtTime(curRate * jitter, t0)
							vp.gain.setValueAtTime(curDepth, t0)
							va.gain.setValueAtTime(curAmp, t0)
							lastV = t0
						}
					}
				}
			}
			// Flutter-tongue: rolled-tongue modulation (~27.5 Hz) of airstream, harmonics and air—one unbroken breath.
			if (hasFlutter) {
				const fl = S.ctx.createOscillator()
				fl.frequency.value = 27.5 * (0.95 + Math.random() * 0.1)
				const flAmp = G(S, 0),
					flHarm = G(S, 0),
					flAir = G(S, 0)
				fl.connect(flAmp).connect(flutterGain.gain)
				fl.connect(flHarm).connect(harms.gain)
				fl.connect(flAir).connect(airFlutter.gain)
				fl.start(t)
				fl.stop(end)
				let on = false,
					lastF = t
				const setFl = (at, active, ramp) => {
					const fn = ramp ? 'linearRampToValueAtTime' : 'setValueAtTime'
					flutterGain.gain[fn](active ? 0.94 : 1, at)
					flAmp.gain[fn](active ? 0.34 : 0, at)
					harms.gain[fn](active ? 1.08 : 1, at)
					flHarm.gain[fn](active ? 0.42 : 0, at)
					airFlutter.gain[fn](active ? 1.75 : 1, at)
					flAir.gain[fn](active ? 0.7 : 0, at)
				}
				setFl(t, false, false)
				for (let i = 0; i < segs.length; i++) {
					const s = segs[i]
					const t0 = t + s.at
					if (s.flutter === on) continue
					if (t0 > lastF + 1e-6) setFl(t0, on, false)
					const dur = Math.min(s.d * 0.35, s.flutter ? 0.025 : 0.045)
					if (dur > 0.002) {
						setFl(t0 + dur, s.flutter, true)
						lastF = t0 + dur
					} else {
						setFl(t0, s.flutter, false)
						lastF = t0
					}
					on = s.flutter
				}
			}
		},
	},
	clarinet: {
		rev: 0.3,
		level: 1.16,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', Math.min(9000, 3000 * p.bright), 0.6)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.035, dc: 0.2, s: 0.9, r: p.rel || 0.08, peak: v * 0.42 })
			const o = O(S, wave(S, 'clarinet'), f, t, end, p)
			o.connect(lp)
			vibrato(S, t, end, [o], { rate: 4.6, depth: 5, delay: 0.4, rise: 0.4 })
			noise(S, out, t, { f: f * 3, q: 1, a: 0.01, tau: 0.02, peak: v * 0.02 })
		},
	},
	oboe: {
		rev: 0.3,
		level: 1.98,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', Math.min(9000, 3800 * p.bright), 0.6)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.03, dc: 0.2, s: 0.9, r: p.rel || 0.08, peak: v * 0.36 })
			const o = O(S, wave(S, 'oboe'), f, t, end, p)
			o.connect(lp)
			vibrato(S, t, end, [o], { rate: 5.5, depth: 8, delay: 0.25, rise: 0.3 })
		},
	},
	bassoon: {
		rev: 0.25,
		level: 1.72,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', Math.min(6000, 1700 * p.bright), 0.7)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.04, dc: 0.2, s: 0.85, r: p.rel || 0.08, peak: v * 0.45 })
			const o = O(S, wave(S, 'bassoon'), f, t, end, p)
			o.connect(lp)
			vibrato(S, t, end, [o], { rate: 5, depth: 5, delay: 0.35, rise: 0.3 })
		},
	},
	accordion: {
		rev: 0.22,
		level: 2.06,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', Math.min(9000, (2600 + f) * p.bright), 0.7)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.025, dc: 0.2, s: 0.92, r: p.rel || 0.07, peak: v * 0.4 })
			;[0, 15, -13].forEach((c, i) => {
				const og = G(S, i ? 0.28 : 0.36)
				O(S, wave(S, 'reed'), f, t, end, p, 1, c).connect(og).connect(lp)
			})
		},
	},
	fiddle: {
		rev: 0.3,
		level: 0.93,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const body = F(S, 'peaking', 2800, 1.2, 6)
			const body2 = F(S, 'peaking', 480, 1.5, 4)
			const lp = F(S, 'lowpass', 6500 * p.bright, 0.6)
			body.connect(body2).connect(lp).connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.06, dc: 0.2, s: 0.9, r: p.rel || 0.14, peak: v * 0.3 })
			const os = [-4, 4].map((c) => {
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				o.connect(body)
				return o
			})
			vibrato(S, t, end, os, { rate: 5.8, depth: 14, delay: 0.18, rise: 0.25 })
			noise(S, out, t, { type: 'highpass', f: 3000, q: 0.5, a: 0.01, tau: 0.03, peak: v * 0.03 })
		},
	},
	cello: {
		rev: 0.36,
		level: 0.95,
		play: physicalVoice('cello'),
	},
	harp: {
		rev: 0.45,
		level: 1.07,
		play(S, out, t, d, f, v, p) {
			pluck(S, out, t, d, f, v * 0.55, PLUCK.harp, [F(S, 'lowpass', 3500 * p.bright, 0.5)])
			partial(S, out, t, f, { a: 0.003, tau: 0.9, peak: v * 0.12 })
		},
	},
	guitar: {
		rev: 0.25,
		level: 4.2,
		play: physicalVoice('guitar'),
	},
	// Physical strings into one amp per track (amp.js): `drive` is its gain, `bright` the pick and the pickup.
	eguitar: {
		rev: 0.06,
		level: 1,
		amp,
		play: physicalVoice('eguitar'),
	},
	// The same idea, clean: single coils into an amp that hardly bends until `drive` asks.
	cleanguitar: { ...cleanguitar.mix, amp: cleanAmp, play: physicalVoice('cleanguitar') },
	// Electric guitar through a cranked amp: two saws a few cents apart and a
	// square an octave down, clipped hard, then a speaker cabinet that scoops
	// the mud at 400 Hz, pushes the bite at 1.8 kHz and cuts the fizz above.
	// Held notes sing with vibrato; short ones chug.
	drive: {
		rev: 0.2,
		level: 1.3,
		play(S, out, t, d, f, v, p) {
			if (!S.drive) {
				S.drive = new Float32Array(2048)
				for (let i = 0; i < 2048; i++) S.drive[i] = Math.tanh(((i / 2047) * 2 - 1) * 6)
			}
			const clip = S.ctx.createWaveShaper()
			clip.curve = S.drive
			clip.oversample = '4x'
			const pre = G(S, 1.2 * (1 + (p.drive || 0)))
			const g = G(S)
			pre
				.connect(F(S, 'highpass', 90, 0.7))
				.connect(clip)
				.connect(F(S, 'peaking', 400, 1, -6))
				.connect(F(S, 'peaking', 1800, 0.9, 4))
				.connect(F(S, 'lowpass', 4200 * p.bright, 0.8))
				.connect(g)
				.connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.004, dc: 0.4, s: 0.7, r: p.rel || 0.09, peak: v * 0.3 })
			const o1 = O(S, 'sawtooth', f, t, end, p, 1, -7)
			const o2 = O(S, 'sawtooth', f, t, end, p, 1, 7)
			const o3 = O(S, 'square', f, t, end, p, 0.5)
			o1.connect(pre)
			o2.connect(pre)
			o3.connect(G(S, 0.4)).connect(pre)
			noise(S, pre, t, { type: 'highpass', f: 2500, q: 0.7, tau: 0.008, peak: v * 0.3 })
			if (d > 0.3) vibrato(S, t, end, [o1, o2, o3], { rate: 5.5, depth: 14, delay: 0.25, rise: 0.25 })
		},
	},
	banjo: {
		rev: 0.18,
		level: 1.18,
		play(S, out, t, d, f, v, p) {
			pluck(S, out, t, d, f, v * 0.5, PLUCK.banjo, [F(S, 'highpass', 250, 0.5), F(S, 'peaking', 2500, 1.5, 5)])
		},
	},
	harpsichord: {
		rev: 0.3,
		level: 1.74,
		play(S, out, t, d, f, v, p) {
			const hp = F(S, 'highpass', 180, 0.5)
			pluck(S, out, t, d, f, v * 0.42, PLUCK.harpsichord, [hp])
			pluck(S, out, t, d, f * 2, v * 0.16 * p.bright, PLUCK.harpsichord, [F(S, 'highpass', 400, 0.5)])
		},
	},
	pizz: {
		rev: 0.35,
		level: 1.21,
		play(S, out, t, d, f, v, p) {
			pluck(S, out, t, d, f, v * 0.6, PLUCK.pizz, [F(S, 'lowpass', 2400 * p.bright, 0.6)])
			partial(S, out, t, f, { a: 0.002, tau: 0.12, peak: v * 0.18 })
		},
	},
	upright: {
		rev: 0.15,
		level: 0.85,
		play: physicalVoice('upright'),
	},
	// Electric bass played with a pick: a bright string, a round sine under it
	// for the weight, and the click of the plectrum.
	ebass: {
		rev: 0.06,
		level: 0.9,
		play(S, out, t, d, f, v, p) {
			pluck(S, out, t, d, f, v * 0.5, PLUCK.ebass, [F(S, 'lowpass', 2400 * p.bright, 0.6), F(S, 'peaking', 800, 1, 4)])
			partial(S, out, t, f, { a: 0.004, tau: 0.8, peak: v * 0.45, damp: t + d + 0.03, dampTau: 0.05 })
			noise(S, out, t, { type: 'highpass', f: 1500, q: 0.7, tau: 0.006, peak: v * 0.1 })
		},
	},
	// Fretless lute with paired strings and a round bowl: two plucks a hair
	// apart, the body around 250 Hz, a dark plectrum tick.
	oud: {
		rev: 0.22,
		level: 1.5,
		play(S, out, t, d, f, v, p) {
			const chain = () => [F(S, 'lowpass', 2600 * p.bright, 0.6), F(S, 'peaking', 250, 1.2, 5), F(S, 'peaking', 1300, 1.5, 2)]
			pluck(S, out, t, d, f, v * 0.45, PLUCK.oud, chain())
			pluck(S, out, t + 0.006, d, f * 1.0025, v * 0.3, PLUCK.oud, chain())
			noise(S, out, t, { f: 1800, q: 1.2, tau: 0.006, peak: v * 0.1 })
		},
	},
	// Bağlama (saz): thin steel strings on a long fretted neck, struck with a
	// bark plectrum. Bright and quick to die, a course of two strings with a
	// third an octave up, a small body and the tick of the tezene.
	saz: {
		rev: 0.2,
		level: 1.4,
		play(S, out, t, d, f, v, p) {
			const chain = () => [F(S, 'highpass', 160, 0.5), F(S, 'peaking', 2900, 1.1, 5 * p.bright), F(S, 'lowpass', 7500 * p.bright, 0.5)]
			pluck(S, out, t, d, f, v * 0.4, PLUCK.saz, chain())
			pluck(S, out, t + 0.003, d, f * 1.0021, v * 0.3, PLUCK.saz, chain())
			if (f < 700) pluck(S, out, t + 0.005, d, f * 2, v * 0.14, PLUCK.saz, chain())
			noise(S, out, t, { f: 3800, q: 1.2, tau: 0.004, peak: v * 0.14 })
		},
	},
	// Funk guitar through a wah: a clean pluck, slightly crunched, into a
	// resonant bandpass that kicks open on every pick and falls back shut,
	// the wacka of a chucked chord. Held notes keep rocking the pedal.
	wah: {
		rev: 0.15,
		level: 1.1,
		play(S, out, t, d, f, v, p) {
			const bp = F(S, 'bandpass', 450, 3.5)
			const top = clamp((900 + 1600 * v) * p.bright, 500, 4000)
			bp.frequency.setValueAtTime(420, t)
			bp.frequency.linearRampToValueAtTime(top, t + 0.035)
			bp.frequency.setTargetAtTime(480, t + 0.035, 0.11)
			if (d > 0.35) {
				const lfo = S.ctx.createOscillator()
				lfo.frequency.value = 2.6
				lfo.connect(G(S, top * 0.35)).connect(bp.frequency)
				lfo.start(t + 0.2)
				lfo.stop(t + d + 0.3)
			}
			pluck(S, out, t, d, f, v * 0.9, PLUCK.wah, [G(S, 1.8), saturate(S), bp, F(S, 'peaking', 700, 1, 3)])
		},
	},
	// Plucked zither: three strings to a course, bright and ringing.
	qanun: {
		rev: 0.35,
		level: 1.3,
		play(S, out, t, d, f, v, p) {
			for (const [r, dt, a] of [
				[1, 0, 0.3],
				[1.0018, 0.004, 0.2],
				[0.9983, 0.009, 0.2],
			])
				pluck(S, out, t + dt, d, f * r, v * a, PLUCK.qanun, [F(S, 'highpass', 220, 0.5), F(S, 'peaking', 3200, 1.2, 4 * p.bright)])
		},
	},
	// End-blown reed flute: more breath than tone, each note scooped up into pitch.
	ney: {
		rev: 0.45,
		level: 1.15,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			g.connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.09, dc: 0.2, s: 0.85, r: p.rel || 0.16, peak: v * 0.42 })
			const o1 = O(S, 'sine', f, t, end, p)
			const o2 = O(S, 'triangle', f, t, end, p)
			const g2 = G(S, 0.18 * p.bright)
			o1.connect(g)
			o2.connect(g2).connect(g)
			if (!p.from)
				for (const o of [o1, o2]) {
					o.detune.setValueAtTime(-45, t)
					o.detune.setTargetAtTime(0, t, 0.035)
				}
			vibrato(S, t, end, [o1, o2], { rate: 4.4, depth: 16, delay: 0.3, rise: 0.5 })
			const n = noiseSrc(S, t, end)
			const bp = F(S, 'bandpass', Math.min(f * 1.8, 9000), 1.3)
			const ng = G(S)
			ng.gain.setValueAtTime(0, t)
			ng.gain.linearRampToValueAtTime(v * 0.16, t + 0.04)
			ng.gain.setTargetAtTime(v * 0.06, t + 0.04, 0.1)
			// pin the level where the breath stops (see adsr)
			const tb = Math.max(t + d, t + 0.05)
			ng.gain.setValueAtTime(v * 0.06 + v * 0.1 * Math.exp(-(tb - t - 0.04) / 0.1), tb)
			ng.gain.setTargetAtTime(0, tb, 0.05)
			n.connect(bp).connect(ng).connect(out)
		},
	},
	// Sine bass with a long tail, a thump at the front and a little grit.
	// drive= pushes it into the clipper until it's nearly a square: phonk.
	808: {
		rev: 0.04,
		level: 1.1,
		play(S, out, t, d, f, v, p) {
			const k = p.drive || 0
			const g = G(S)
			const pre = G(S, 1 + 1.2 * k)
			pre
				.connect(saturate(S))
				.connect(F(S, 'lowpass', 1800 * p.bright * (1 + k), 0.5))
				.connect(g)
				.connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.003, dc: 1.2, s: 0.55, r: p.rel || 0.12, peak: (v * 0.55) / (1 + 0.1 * k) })
			const o = O(S, 'sine', f, t, end, p)
			if (!p.from) {
				o.frequency.setValueAtTime(f * 2.2, t)
				o.frequency.exponentialRampToValueAtTime(f, t + 0.04)
			}
			o.connect(pre)
		},
	},
	// Amapiano log drum: a hollow, woody bass hit that falls into its pitch.
	// A triangle (odd harmonics, the hollow) over a sine, a knock in the mids
	// from the stick, a short tail damped at the end of the note.
	logdrum: {
		rev: 0.06,
		level: 1.15,
		play(S, out, t, d, f, v, p) {
			const k = p.drive || 0
			const g = G(S)
			const pre = G(S, 1.4 + 1.2 * k)
			pre
				.connect(saturate(S))
				.connect(F(S, 'peaking', clamp(f * 3, 200, 1200), 1.4, 5))
				.connect(F(S, 'lowpass', 2600 * p.bright * (1 + k), 0.6))
				.connect(g)
				.connect(out)
			const tau = clamp(0.3 * Math.pow(110 / f, 0.3), 0.12, 0.45)
			const end = perc(g.gain, t, { a: 0.002, tau, peak: (v * 0.5) / (1 + 0.1 * k), damp: t + d + (p.rel || 0.04), dampTau: 0.03 })
			const os = [
				[O(S, 'triangle', f, t, end, p), 0.7],
				[O(S, 'sine', f, t, end, p), 0.6],
			]
			for (const [o, a] of os) {
				if (!p.from) {
					o.frequency.setValueAtTime(f * 1.9, t)
					o.frequency.exponentialRampToValueAtTime(f, t + 0.055)
				}
				o.connect(G(S, a)).connect(pre)
			}
			noise(S, out, t, { f: clamp(f * 6, 600, 2400), q: 1.5, tau: 0.006, peak: v * 0.12 })
		},
	},
	// The TR-808 cowbell, played as notes: two squares 540 and 800 Hz apart
	// in the stock bell, so C#5 is where Memphis tapes have it. A clack that
	// falls into a short ring, through the 808's bandpass. The drift-phonk riff.
	cowbell808: {
		rev: 0.12,
		level: 1.4,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const bp = F(S, 'bandpass', f * 1.5, 1.1)
			const hp = F(S, 'highpass', f * 2.5, 0.7)
			const hg = G(S, 0.12 * p.bright)
			bp.connect(g)
			hp.connect(hg).connect(g)
			g.connect(out)
			const pk = v * 0.5
			const off = t + Math.max(d, 0.03)
			g.gain.setValueAtTime(0, t)
			g.gain.linearRampToValueAtTime(pk, t + 0.001)
			g.gain.setTargetAtTime(pk * 0.35, t + 0.001, 0.008)
			g.gain.setTargetAtTime(0, t + 0.03, 0.15)
			g.gain.setTargetAtTime(0, off, (p.rel || 0.05) / 3)
			const end = Math.min(t + 1.1, off + (p.rel || 0.05) * 2.5 + 0.02)
			for (const r of [1, 800 / 540]) {
				const o = O(S, 'square', f, t, end, p, r)
				o.connect(bp)
				o.connect(hp)
			}
		},
	},
	// A vocal chop: one clipped syllable, "yah", cut off at the end of the note.
	// A breath at the front, formants sliding from ee to ah, and the formants
	// follow the pitch like a sample played up or down the keys.
	chop: {
		rev: 0.3,
		level: 1.8,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			g.connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.006, dc: 0.08, s: 0.75, r: p.rel || 0.025, peak: v * 1.6 })
			const src = G(S, 1)
			const os = [-6, 6].map((c) => {
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				if (!p.from) {
					o.frequency.setValueAtTime(f * 0.96, t)
					o.frequency.exponentialRampToValueAtTime(f, t + 0.04)
				}
				o.connect(G(S, 0.5)).connect(src)
				return o
			})
			if (d > 0.35) vibrato(S, t, end, os, { rate: 5.5, depth: 10, delay: 0.2, rise: 0.3 })
			const fk = clamp(Math.sqrt(f / 260), 0.75, 1.6) * p.bright
			for (const [f0, f1, q, a] of [
				[300, 760, 6, 1],
				[2250, 1150, 8, 0.6],
				[2950, 2500, 10, 0.3],
			]) {
				const bp = F(S, 'bandpass', f0 * fk, q)
				bp.frequency.setTargetAtTime(clamp(f1 * fk, 10, S.nyq * 0.9), t + 0.01, 0.025)
				src.connect(bp).connect(G(S, a)).connect(g)
			}
			noise(S, g, t, { type: 'highpass', f: 2500, q: 0.7, a: 0.002, tau: 0.012, peak: v * 0.06 })
		},
	},
	// Monophonic analog lead: two detuned saws and a square an octave down
	// through a resonant lowpass that opens on each note. Made for ~glides.
	moog: {
		rev: 0.28,
		level: 0.9,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', f * 2, 6)
			const lp2 = F(S, 'lowpass', f * 2, 0.7)
			lp.connect(lp2).connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.008, dc: 0.25, s: 0.85, r: p.rel || 0.09, peak: v * 0.34 })
			const top = Math.min(9000, (f * 6 + 700) * p.bright * (0.6 + 0.4 * v))
			for (const fl of [lp, lp2]) {
				fl.frequency.setValueAtTime(f * 1.5, t)
				fl.frequency.linearRampToValueAtTime(top, t + 0.025)
				fl.frequency.setTargetAtTime(Math.min(top, f * 3 + 400), t + 0.025, 0.18)
			}
			const os = [-6, 6].map((c) => {
				const o = O(S, 'sawtooth', f, t, end, p, 1, c)
				o.connect(lp)
				return o
			})
			const sg = G(S, 0.3)
			const sub = O(S, 'square', f, t, end, p, 0.5)
			sub.connect(sg).connect(lp)
			vibrato(S, t, end, [...os, sub], { rate: 5.4, depth: 9, delay: 0.35, rise: 0.4 })
		},
	},
	fretless: {
		rev: 0.12,
		level: 0.69,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', 300, 3.2)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.012, dc: 0.6, s: 0.72, r: p.rel || 0.08, peak: v * 0.6 })
			const top = Math.min(4000, (f * 4.5 + 250) * p.bright)
			lp.frequency.setValueAtTime(f * 1.2 + 80, t)
			lp.frequency.linearRampToValueAtTime(top, t + 0.07)
			lp.frequency.setTargetAtTime(f * 2.2 + 150, t + 0.07, 0.25)
			const o1 = O(S, 'sawtooth', f, t, end, p)
			const g1 = G(S, 0.38)
			o1.connect(g1).connect(lp)
			const o2 = O(S, 'sine', f, t, end, p)
			const g2 = G(S, 0.75)
			o2.connect(g2).connect(lp)
			vibrato(S, t, end, [o1, o2], { rate: 4.5, depth: 6, delay: 0.3, rise: 0.4 })
		},
	},
	synbass: {
		rev: 0.08,
		level: 0.76,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', 300, 5)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.003, dc: 0.35, s: 0.55, r: p.rel || 0.06, peak: v * 0.5 })
			lp.frequency.setValueAtTime(Math.min(5000, 2600 * p.bright * v), t)
			lp.frequency.setTargetAtTime(f * 2 + 80, t, 0.07)
			O(S, 'sawtooth', f, t, end, p).connect(lp)
			const sq = G(S, 0.5)
			O(S, 'square', f, t, end, p, 1, -6).connect(sq).connect(lp)
		},
	},
	timpani: {
		rev: 0.45,
		level: 0.53,
		play(S, out, t, d, f, v, p) {
			const damp = t + Math.max(d, 0.15) + 0.5
			partial(S, out, t, f, { a: 0.004, tau: 0.55, peak: v * 0.85, bend: 1.035, bendTau: 0.05, damp, dampTau: 0.15 })
			partial(S, out, t, f * 1.505, { a: 0.003, tau: 0.35, peak: v * 0.32, damp, dampTau: 0.15 })
			partial(S, out, t, f * 1.99, { a: 0.003, tau: 0.25, peak: v * 0.2, damp, dampTau: 0.15 })
			partial(S, out, t, f * 2.44, { a: 0.002, tau: 0.15, peak: v * 0.1 })
			noise(S, out, t, { type: 'lowpass', f: 500, q: 0.7, tau: 0.03, peak: v * 0.5 })
		},
	},
	chip: {
		rev: 0.15,
		level: 1.17,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', 6000 * p.bright, 0.5)
			lp.connect(g).connect(out)
			const end = adsr(g.gain, t, d, { a: p.att || 0.003, dc: 0.1, s: 0.8, r: p.rel || 0.04, peak: v * 0.3 })
			const o = O(S, 'square', f, t, end, p)
			o.connect(lp)
			vibrato(S, t, end, [o], { rate: 6, depth: 12, delay: 0.25, rise: 0.1 })
		},
	},
}
;['sine', 'square', 'saw', 'triangle'].forEach((w) => {
	INST[w] = {
		rev: 0.2,
		level: { sine: 0.94, triangle: 1.15, square: 0.78, saw: 1.35 }[w],
		cutoff: (f, bright) => 8000 * bright,
		play(S, out, t, d, f, v, p) {
			const g = G(S)
			const lp = F(S, 'lowpass', this.cutoff(f, p.bright), 0.5)
			lp.connect(g).connect(out)
			const rel = p.rel || 0.08
			const end = adsr(g.gain, t, d, { a: p.att || 0.008, dc: 0.2, s: 0.85, r: rel, peak: v * 0.4 })
			const o = O(S, w === 'saw' ? 'sawtooth' : w, f, t, end, p)
			o.connect(lp)
			return { oscs: [o], filter: lp, sources: [o], rel }
		},
	}
})

// A held voice opens without changing its vowel: the formants stay where they are at every pitch, and tone is how much
// of the voice gets past the second one, up to where the third is as loud as it gets.
const mouth = (second, f, tone) => Math.max(f, second * (3500 / second) ** tone)
function choirVoice(S, out, t, d, f, v, p, formants) {
	const g = G(S)
	g.connect(out)
	const rel = p.rel || 0.6
	const end = adsr(g.gain, t, d, { a: p.att || 0.28, dc: 0.3, s: 0.95, r: rel, peak: v * 1.6 })
	const src = G(S, 1)
	const os = [-7, 6].map((c) => {
		const o = O(S, 'sawtooth', f, t, end, p, 1, c)
		const og = G(S, 0.5)
		o.connect(og).connect(src)
		return o
	})
	const lfo = vibrato(S, t, end, os, { rate: 5.1, depth: 12, delay: 0.2, rise: 0.5 })
	const filter = d === Infinity ? F(S, 'lowpass', 12000, 0.5) : null
	const voiced = filter ? src.connect(filter) : src
	for (const [ff, q, a] of formants) {
		const bp = F(S, 'bandpass', ff * (p.bright > 1 ? 1.1 : 1), q)
		const fg = G(S, a)
		voiced.connect(bp).connect(fg).connect(g)
	}
	const n = noiseSrc(S, t, end)
	const nb = F(S, 'bandpass', formants[1][0], 2)
	const ng = G(S, v * 0.04)
	n.connect(nb).connect(ng).connect(g)
	return { oscs: os, filter, sources: [...os, lfo, n], rel }
}

/* ----------------------------------------------------------------- drums */
const DRUM = {
	roof: {
		rev: 0.2,
		level: 0.8,
		hit: strikeRoof,
	},
	kick: {
		rev: 0.05,
		level: 0.95,
		hit(S, out, t, v) {
			const g = G(S)
			g.connect(out)
			const end = perc(g.gain, t, { a: 0.003, tau: 0.13, peak: v * 1.0 })
			const o = O(S, 'sine', 150, t, end)
			o.frequency.setValueAtTime(150, t)
			o.frequency.exponentialRampToValueAtTime(46, t + 0.11)
			o.connect(g)
			noise(S, out, t, { type: 'lowpass', f: 3000, q: 0.5, tau: 0.003, peak: v * 0.28 })
		},
	},
	akick: {
		rev: 0.1,
		level: 3.16,
		hit: physicalDrum('akick'),
	},
	brush: {
		rev: 0.16,
		level: 2.45,
		hit: physicalDrum('brush'),
	},
	golpe: {
		rev: 0.25,
		level: 0.9,
		hit: (S, out, t, v, p, event) => playGolpe(S, out, t, v, p, event, mtof),
	},
	asnare: {
		rev: 0.26,
		level: 2.12,
		hit: physicalDrum('asnare'),
	},
	atom: {
		rev: 0.24,
		level: 3.01,
		hit: physicalDrum('atom'),
	},
	snare: {
		rev: 0.25,
		level: 1.12,
		hit(S, out, t, v) {
			noise(S, out, t, { type: 'highpass', f: 1100, q: 0.5, tau: 0.055, peak: v * 0.6 })
			noise(S, out, t, { type: 'bandpass', f: 4500, q: 0.8, tau: 0.03, peak: v * 0.25 })
			partial(S, out, t, 185, { type: 'triangle', a: 0.001, tau: 0.035, peak: v * 0.5, bend: 1.25, bendTau: 0.02 })
		},
	},
	rim: {
		rev: 0.2,
		level: 1.66,
		hit(S, out, t, v) {
			partial(S, out, t, 1650, { a: 0.001, tau: 0.007, peak: v * 0.5 })
			partial(S, out, t, 520, { a: 0.001, tau: 0.016, peak: v * 0.4 })
			noise(S, out, t, { f: 3200, q: 2, tau: 0.008, peak: v * 0.55 })
		},
	},
	hat: {
		rev: 0.1,
		level: 2.875,
		hit(S, out, t, v, _p, event) {
			strikeHat(S.ctx, out, t, v, event?.hat)
		},
	},
	ohat: {
		rev: 0.15,
		level: 2.875,
		hit(S, out, t, v, _p, event) {
			strikeHat(S.ctx, out, t, v, event?.hat ?? 'open')
		},
	},
	ride: {
		rev: 0.25,
		level: 4.7334,
		hit(S, out, t, v, _p, event) {
			strikeRide(S.ctx, out, t, v, event?.ride)
		},
	},
	crash: {
		rev: 0.3,
		level: 0.61,
		hit(S, out, t, v) {
			strikeCrash(S.ctx, out, t, v)
		},
	},
	shaker: {
		rev: 0.1,
		level: 1.21,
		hit(S, out, t, v) {
			noise(S, out, t, { f: 6500, q: 1.4, a: 0.012, tau: 0.025, peak: v * 0.55 })
		},
	},
	tamb: {
		rev: 0.15,
		level: 0.76,
		hit(S, out, t, v) {
			noise(S, out, t, { type: 'highpass', f: 6500, q: 0.7, a: 0.002, tau: 0.05, peak: v * 0.45 })
			noise(S, out, t + 0.013, { f: 9000, q: 2, a: 0.001, tau: 0.06, peak: v * 0.25 })
		},
	},
	conga: {
		rev: 0.18,
		level: 1.24,
		hit(S, out, t, v) {
			strikeConga(S.ctx, out, t, v)
		},
	},
	tumba: {
		rev: 0.18,
		level: 0.76,
		hit(S, out, t, v) {
			hand(S, out, t, v, 235, 0.15)
		},
	},
	bongo: {
		rev: 0.15,
		level: 0.91,
		hit(S, out, t, v) {
			hand(S, out, t, v, 520, 0.055)
		},
	},
	bongolo: {
		rev: 0.15,
		level: 0.82,
		hit(S, out, t, v) {
			hand(S, out, t, v, 395, 0.07)
		},
	},
	clave: {
		rev: 0.25,
		level: 0.83,
		hit(S, out, t, v) {
			partial(S, out, t, 2450, { a: 0.001, tau: 0.022, peak: v * 0.6 })
			noise(S, out, t, { f: 2450, q: 8, tau: 0.01, peak: v * 0.2 })
		},
	},
	block: {
		rev: 0.25,
		level: 0.98,
		hit(S, out, t, v) {
			partial(S, out, t, 880, { a: 0.001, tau: 0.028, peak: v * 0.6 })
			partial(S, out, t, 1460, { a: 0.001, tau: 0.014, peak: v * 0.25 })
			noise(S, out, t, { f: 900, q: 6, tau: 0.015, peak: v * 0.25 })
		},
	},
	cowbell: {
		rev: 0.2,
		level: 0.54,
		hit(S, out, t, v) {
			const g = G(S)
			const bp = F(S, 'bandpass', 820, 1.6)
			bp.connect(g).connect(out)
			const end = perc(g.gain, t, { a: 0.001, tau: 0.085, peak: v * 0.7 })
			O(S, 'square', 545, t, end).connect(bp)
			O(S, 'square', 815, t, end).connect(bp)
		},
	},
	// Friction drum of the samba school: a squeak that rises and falls. X sings high, o low.
	cuica: {
		rev: 0.2,
		level: 0.85,
		hit(S, out, t, v) {
			const base = 260 + 420 * v
			const g = G(S)
			const bp = F(S, 'bandpass', base * 2, 1.5)
			g.connect(out)
			bp.connect(g)
			const end = perc(g.gain, t, { a: 0.012, tau: 0.07, peak: v * 0.7 })
			const o = O(S, 'triangle', base, t, end)
			o.frequency.setValueAtTime(base * 0.75, t)
			o.frequency.exponentialRampToValueAtTime(base * 1.5, t + 0.06)
			o.frequency.exponentialRampToValueAtTime(base, t + 0.2)
			o.connect(bp)
			const s2 = O(S, 'sine', base, t, end)
			s2.frequency.setValueAtTime(base * 0.75, t)
			s2.frequency.exponentialRampToValueAtTime(base * 1.5, t + 0.06)
			s2.frequency.exponentialRampToValueAtTime(base, t + 0.2)
			s2.connect(g)
		},
	},
	guiro: {
		rev: 0.15,
		level: 3.85,
		hit(S, out, t, v) {
			for (let i = 0; i < 10; i++) noise(S, out, t + i * 0.016, { f: 2900, q: 2, tau: 0.004, peak: v * 0.32 * (0.55 + (0.45 * i) / 9) })
		},
	},
	tomlo: {
		rev: 0.25,
		level: 0.74,
		hit(S, out, t, v) {
			tom(S, out, t, v, 92)
		},
	},
	tommid: {
		rev: 0.25,
		level: 0.79,
		hit(S, out, t, v) {
			tom(S, out, t, v, 132)
		},
	},
	tomhi: {
		rev: 0.25,
		level: 0.83,
		hit(S, out, t, v) {
			tom(S, out, t, v, 182)
		},
	},
	bodhran: {
		rev: 0.2,
		level: 0.76,
		hit(S, out, t, v) {
			partial(S, out, t, 78, { a: 0.003, tau: 0.13, peak: v * 0.9, bend: 1.5, bendTau: 0.02 })
			partial(S, out, t, 128, { a: 0.002, tau: 0.05, peak: v * 0.25 })
			noise(S, out, t, { f: 420, q: 1, tau: 0.025, peak: v * 0.4 })
		},
	},
	timbale: {
		rev: 0.25,
		level: 0.74,
		hit(S, out, t, v) {
			partial(S, out, t, 430, { a: 0.001, tau: 0.2, peak: v * 0.5, bend: 1.08 })
			partial(S, out, t, 655, { a: 0.001, tau: 0.12, peak: v * 0.25 })
			noise(S, out, t, { type: 'highpass', f: 2000, q: 0.5, tau: 0.03, peak: v * 0.35 })
		},
	},
	tri: {
		rev: 0.4,
		level: 0.44,
		hit(S, out, t, v) {
			partial(S, out, t, 2650, { a: 0.001, tau: 0.7, peak: v * 0.22 })
			partial(S, out, t, 4140, { a: 0.001, tau: 0.4, peak: v * 0.1 })
			partial(S, out, t, 6320, { a: 0.001, tau: 0.22, peak: v * 0.07 })
		},
	},
	clap: {
		rev: 0.3,
		level: 3.57,
		hit(S, out, t, v) {
			;[0, 0.011, 0.022].forEach((o) => noise(S, out, t + o, { f: 1300, q: 1, tau: 0.006, peak: v * 0.5 }))
			noise(S, out, t + 0.03, { f: 1200, q: 0.8, tau: 0.07, peak: v * 0.4 })
		},
	},
	// darbuka: dum is the deep centre stroke, tek the sharp rim, o-strokes a soft ka
	dum: {
		rev: 0.18,
		level: 0.95,
		hit(S, out, t, v) {
			partial(S, out, t, 92, { a: 0.002, tau: 0.2, peak: v * 0.9, bend: 1.35, bendTau: 0.018 })
			partial(S, out, t, 184, { a: 0.002, tau: 0.07, peak: v * 0.25 })
			noise(S, out, t, { type: 'lowpass', f: 700, q: 0.6, tau: 0.012, peak: v * 0.35 })
		},
	},
	tek: {
		rev: 0.2,
		level: 1.2,
		hit(S, out, t, v) {
			partial(S, out, t, 2150, { a: 0.001, tau: 0.035, peak: v * 0.4 })
			partial(S, out, t, 1240, { a: 0.001, tau: 0.05, peak: v * 0.3 })
			noise(S, out, t, { f: 3600, q: 1.4, tau: 0.012, peak: v * 0.45 })
		},
	},
	// riq: a small frame drum with jingles
	riq: {
		rev: 0.2,
		level: 1.0,
		hit(S, out, t, v) {
			partial(S, out, t, 360, { a: 0.001, tau: 0.03, peak: v * 0.3 })
			for (const [f, tau] of [
				[5300, 0.06],
				[6900, 0.05],
				[8400, 0.04],
			])
				partial(S, out, t + Math.random() * 0.004, f, { a: 0.001, tau, peak: v * 0.06 })
			noise(S, out, t, { type: 'highpass', f: 6500, q: 0.7, a: 0.002, tau: 0.07, peak: v * 0.35 })
			noise(S, out, t + 0.012, { f: 9000, q: 2, a: 0.001, tau: 0.05, peak: v * 0.15 })
		},
	},
	gong: {
		rev: 0.6,
		level: 0.46,
		hit(S, out, t, v) {
			;[
				[1, 1, 4],
				[1.48, 0.7, 3.2],
				[1.97, 0.6, 2.6],
				[2.34, 0.5, 2.2],
				[2.9, 0.35, 1.6],
				[3.6, 0.3, 1.3],
				[4.4, 0.2, 1],
			].forEach(([r, a, tau], i) => partial(S, out, t, 72 * r, { a: i ? 0.25 : 0.02, tau, peak: v * a * 0.4 }))
			noise(S, out, t, { type: 'lowpass', f: 2000, q: 0.5, tau: 0.4, peak: v * 0.12 })
		},
	},
	thunder: {
		rev: 0.5,
		level: 2.38,
		hit(S, out, t, v) {
			const n = noiseSrc(S, t, t + 9)
			const lp = F(S, 'lowpass', 220, 0.5)
			const g = G(S)
			g.gain.setValueAtTime(0, t)
			g.gain.linearRampToValueAtTime(v * 1.2, t + 0.35)
			g.gain.setTargetAtTime(v * 0.5, t + 0.35, 0.4)
			g.gain.setTargetAtTime(0, t + 1.6, 1.2)
			lp.frequency.setValueAtTime(600, t)
			lp.frequency.setTargetAtTime(160, t + 0.2, 0.8)
			n.connect(lp).connect(g).connect(out)
			noise(S, out, t + 0.05, { type: 'lowpass', f: 1400, q: 0.5, a: 0.01, tau: 0.2, peak: v * 0.35 })
		},
	},
	surf: {
		rev: 0.5,
		level: 1.42,
		hit(S, out, t, v) {
			const n = noiseSrc(S, t, t + 7)
			const lp = F(S, 'lowpass', 300, 0.4)
			const g = G(S)
			lp.frequency.setValueAtTime(300, t)
			lp.frequency.linearRampToValueAtTime(1500, t + 1.5)
			lp.frequency.linearRampToValueAtTime(450, t + 4.5)
			g.gain.setValueAtTime(0, t)
			g.gain.linearRampToValueAtTime(v * 0.55, t + 1.5)
			g.gain.setTargetAtTime(0, t + 1.6, 0.9)
			n.connect(lp).connect(g).connect(out)
		},
	},
}
function hand(S, out, t, v, f, tau) {
	const slap = v > 0.95
	partial(S, out, t, f, { a: 0.002, tau: slap ? tau * 0.6 : tau, peak: v * 0.8, bend: 1.12, bendTau: 0.012 })
	partial(S, out, t, f * 1.52, { a: 0.001, tau: tau * 0.3, peak: v * 0.15 })
	noise(S, out, t, { f: slap ? 2600 : 1600, q: 1, tau: slap ? 0.02 : 0.008, peak: v * (slap ? 0.5 : 0.18) })
}
function tom(S, out, t, v, f) {
	partial(S, out, t, f, { a: 0.002, tau: 0.2, peak: v * 0.85, bend: 1.55, bendTau: 0.025 })
	partial(S, out, t, f * 1.6, { a: 0.001, tau: 0.06, peak: v * 0.15 })
	noise(S, out, t, { type: 'lowpass', f: 1600, q: 0.5, tau: 0.02, peak: v * 0.2 })
}

/* ----------------------------------------------------------------- engine */
// White noise here is xorshift, written out in each loop: these run once, before
// the browser has optimised anything, and there a flat loop is twice as fast.
function makeNoise(ctx, seconds) {
	const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
	const y = buf.getChannelData(0)
	let s = 0x2545f491
	for (let i = 0; i < y.length; i++) {
		s ^= s << 13
		s ^= s >>> 17
		s ^= s << 5
		y[i] = s / 0x80000000
	}
	return buf
}

// The room the reverb plays in: noise that decays and darkens. The decay is
// exact every 64 samples, with straight lines in between.
function makeIR(ctx, seconds, decayPow) {
	const sr = ctx.sampleRate,
		len = Math.floor(sr * seconds)
	const buf = ctx.createBuffer(2, len, sr)
	const pre = Math.floor(sr * 0.012)
	const n = len - pre
	let s = 0x1b873593
	for (let ch = 0; ch < 2; ch++) {
		const y = buf.getChannelData(ch)
		let lp = 0,
			level = 1,
			slope = 0,
			a = 0
		for (let i = 0; i < n; i++) {
			if (i % 64 === 0) {
				const x = i / n
				level = Math.pow(1 - x, decayPow)
				slope = (Math.pow(Math.max(0, 1 - (i + 64) / n), decayPow) - level) / 64
				a = 0.9 - 0.75 * x // darker as it decays
			}
			s ^= s << 13
			s ^= s >>> 17
			s ^= s << 5
			lp += a * (s / 0x80000000 - lp)
			y[pre + i] = lp * level
			level += slope
		}
		// a few early reflections
		for (const [ms, amp] of [
			[11, 0.6],
			[19, 0.4],
			[27, 0.32],
			[37, 0.22],
			[53, 0.15],
		]) {
			const k = Math.floor((sr * (ms + ch * 2.3)) / 1000)
			if (k < len) y[k] += amp * (Math.random() < 0.5 ? -1 : 1)
		}
	}
	return buf
}

// An echo for one voice: repeats `steps` steps apart, each `tail` as loud as
// the one before and a little darker, bouncing between left and right around
// `pan`. Feeds `out` (the mix) and `send` (the reverb send). Only built for a
// voice that has an echo.
function echo(S, input, out, send, { tail, pan }) {
	const lead = G(S, tail)
	const dark = F(S, 'lowpass', 3200, 0.5)
	const left = S.ctx.createDelay(4)
	const right = S.ctx.createDelay(4)
	const back = (a, b) =>
		a
			.connect(F(S, 'lowpass', 3200, 0.5))
			.connect(G(S, tail))
			.connect(b)
	const side = (delay, x) => {
		const p = S.ctx.createStereoPanner()
		p.pan.value = clamp(pan + x, -1, 1)
		delay.connect(p).connect(out)
		delay.connect(send)
	}
	const first = pan < 0 ? 0.55 : -0.55
	input.connect(lead).connect(dark).connect(left)
	back(left, right)
	back(right, left)
	side(left, first)
	side(right, -first)
	let sd = 0
	return {
		// The step length at `t`: a tempo change moves the repeats.
		at(steps, stepDur, t) {
			if (stepDur === sd) return
			sd = stepDur
			for (const d of [left, right]) d.delayTime.setValueAtTime(clamp(steps * stepDur, 0.001, 4), t)
		},
		// Lets go of everything, tails included.
		end() {
			for (const n of [lead, dark, left, right]) n.disconnect()
		},
	}
}

// A kick at `t` pulls every pumping voice down at once, by `pump` (softer for
// a soft hit), and lets it swell back over about a beat, `ev.bt` long.
function pump(voices, ev, t) {
	for (const c of voices) {
		// hits closer than this are one duck: the swell can't start before the next dip
		if (t - c.last < 0.05) continue
		c.last = t
		const g = c.duck.gain
		g.setTargetAtTime(1 - c.v.pump * Math.min(1, ev.vel / 0.8), t, 0.004)
		g.setTargetAtTime(1, t + 0.03, (ev.bt ?? 0.5) / 4)
	}
}

// What the sounds keep per audio context: noise, waveforms and plucked strings.
// The sounds session.hold can hold.
const HELD = Object.keys(INST).filter((name) => INST[name].cutoff)

// Where a voice's note goes: straight into its channel, or first through a surface's own { input, output } filter.
// The filter's output is only ever joined to the channel last played through it, so volume, pan and reverb come after.
function into(S, c, through) {
	if (!through) return c.input
	const { input, output } = through
	if (S.joined.get(output) !== c.input) {
		output.disconnect()
		output.connect(c.input)
		S.joined.set(output, c.input)
	}
	return input
}

// One note with no end yet, for a hand that's still on it. A change of pitch bends the oscillators already sounding.
// tone, 0..1, is how many of the note's harmonics get through, 1 to all the sound has to open; without one the sound keeps its own colour.
function holdSound(S, c, { time, midi, velocity = 0.6, glide = 0.25, tone = null, pan = null, level = 1, through }, gone) {
	const { ctx } = S
	const { def, v } = c
	const open = def.open ?? ((f, tone) => f * (def.harmonics ?? 64) ** tone)
	const cutoff = (now) => {
		const f = mtof(now.midi)
		return clamp(now.tone == null ? def.cutoff(f, v.bright) : open(f, now.tone), 10, Math.min(12000, S.nyq * 0.95))
	}
	const now = { midi, tone, glide } // as last asked for
	const out = G(S, level)
	const place = pan != null && ctx.createStereoPanner ? ctx.createStereoPanner() : null
	if (place) place.pan.value = pan
	const last = place ? out.connect(place) : out
	last.connect(into(S, c, through))
	const voice = def.play(S, out, time, Infinity, mtof(midi), velocity, { bright: v.bright, att: v.att, rel: v.rel, glide, from: null })
	voice.filter.frequency.value = cutoff(now)
	// in cents, over whatever detune and vibrato the sound has of its own
	const bend = ctx.createConstantSource()
	bend.offset.value = 0
	for (const o of voice.oscs) bend.connect(o.detune)
	bend.start(time)
	const sources = [...voice.sources, bend]
	bend.onended = () => {
		last.disconnect()
		gone()
	}
	const moving = [out.gain, bend.offset, voice.filter.frequency, place?.pan].filter(Boolean)
	let ended = Infinity
	return {
		// Any of midi, glide, tone, pan and level, from `at` on.
		set(changes, at = ctx.currentTime) {
			if (at >= ended) return
			at = Math.max(at, time)
			Object.assign(now, changes)
			if ('midi' in changes) bend.offset.setTargetAtTime((now.midi - midi) * 100, at, now.glide / 3)
			if ('midi' in changes || 'tone' in changes) voice.filter.frequency.setTargetAtTime(cutoff(now), at, 0.1)
			if ('pan' in changes) place?.pan.setTargetAtTime(changes.pan, at, 0.1)
			if ('level' in changes) out.gain.setTargetAtTime(changes.level, at, 0.12)
		},
		// Lets go at `at` and drops every change waiting after it. Before its start, it never sounds.
		// Ending it again can only bring the end forward.
		end(at = ctx.currentTime) {
			if (at >= ended) return
			ended = at
			for (const param of moving) param.cancelScheduledValues(at)
			if (at <= time) bend.onended()
			else out.gain.setTargetAtTime(0, at, voice.rel / 4)
			for (const s of sources) s.stop(at <= time ? at : at + voice.rel * 1.8 + 0.03)
		},
	}
}

const soundState = (ctx) => ({ ctx, nyq: ctx.sampleRate / 2, waves: {}, ks: new Map(), noise: makeNoise(ctx, 3), joined: new WeakMap() })

// The amp a seat's notes meet in: one for each trim and setting, kept as long as the seat.
const ampSeats = new WeakMap()
function ampSeat(S, out, name, gain, { drive = 0, bright = 1 } = {}) {
	if (!ampSeats.has(out)) ampSeats.set(out, new Map())
	const seat = ampSeats.get(out)
	const key = [name, gain, drive, bright].join()
	if (!seat.has(key)) {
		const box = INST[name].amp(S.ctx, { drive, bright })
		box.output.connect(G(S, gain)).connect(out)
		seat.set(key, box.input)
	}
	return seat.get(key)
}

// One note of one sound into `out`, without a song, a mix or a room.
// `db` trims it; `p` takes what a voice line would: bright, att, rel, glide, drive.
const states = new WeakMap()
const seats = { conga: new WeakMap(), crash: new WeakMap() }
function playSound(ctx, out, name, { midi, t, d, vel = 0.7, db = 0, p }) {
	// Keep one head or plate per seat and trim, not a fresh output on each strike.
	if (Object.hasOwn(seats, name)) {
		const outputs = seats[name]
		if (!outputs.has(out)) outputs.set(out, new Map())
		const seat = outputs.get(out)
		if (!seat.has(db)) {
			const level = ctx.createGain()
			level.gain.value = DRUM[name].level * 10 ** (db / 20)
			level.connect(out)
			seat.set(db, level)
		}
		return DRUM[name].hit({ ctx }, seat.get(db), t, vel)
	}
	const def = INST[name]
	if (!states.has(ctx)) states.set(ctx, soundState(ctx))
	const S = states.get(ctx)
	const gain = def.level * 10 ** (db / 20)
	const level = def.amp ? ampSeat(S, out, name, gain, p) : G(S, gain)
	if (!def.amp) level.connect(out)
	def.play(S, level, t, d, mtof(midi), vel, { bright: 1, att: null, rel: null, glide: null, drive: 0, from: null, ...p })
}

function createSynth(ctx, dest, opts = {}) {
	const S = soundState(ctx)

	const master = G(S, 0.72)
	const lowShelf = F(S, 'lowshelf', 180, 0.7, 2)
	const highShelf = F(S, 'highshelf', 7500, 0.7, -2.5)
	const comp = ctx.createDynamicsCompressor()
	comp.threshold.value = -15
	comp.knee.value = 10
	comp.ratio.value = 3.2
	comp.attack.value = 0.006
	comp.release.value = 0.22
	const out = G(S, 1)
	const limiter = ctx.createDynamicsCompressor()
	limiter.threshold.value = -3
	limiter.knee.value = 0
	limiter.ratio.value = 20
	limiter.attack.value = 0.001
	limiter.release.value = 0.1
	if (opts.raw) {
		// measurement chain: rough K-weighting, no compression
		master
			.connect(F(S, 'highpass', 60, 0.7))
			.connect(F(S, 'highshelf', 1500, 0.7, 4))
			.connect(out)
			.connect(dest)
	} else master.connect(lowShelf).connect(highShelf).connect(comp).connect(limiter).connect(out).connect(dest)

	const verbIn = F(S, 'highpass', 220, 0.6)
	const verbRet = G(S, 0.9)
	verbRet.connect(master)
	let verb = null
	let wetness = 0.9 // what verbRet is at when nothing ducks it
	function openRoom(ir) {
		const room = ctx.createConvolver()
		room.buffer = ir
		verb?.disconnect()
		verbIn.disconnect()
		verbIn.connect(room).connect(verbRet)
		verb = room
	}
	// The reverb is the slow part of starting up. Live, the first notes play dry
	// and it joins a moment later, in two tasks so neither holds up a frame for
	// long; an offline render needs it from the first sample.
	if (typeof ctx.startRendering === 'function') openRoom(makeIR(ctx, 2.8, 3.4))
	else
		setTimeout(() => {
			const ir = makeIR(ctx, 2.8, 3.4)
			setTimeout(() => openRoom(ir), 30)
		}, 60)

	return {
		S,
		master,
		out,
		verbIn,
		verbRet,
		// Drops the reverb's tail at once, for a hard stop: duck the return,
		// then swap in a fresh, empty room.
		cut() {
			if (!verb) return
			verbRet.gain.setTargetAtTime(0, ctx.currentTime, 0.005)
			setTimeout(() => {
				openRoom(verb.buffer)
				verbRet.gain.cancelScheduledValues(ctx.currentTime)
				verbRet.gain.setValueAtTime(wetness, ctx.currentTime)
			}, 40)
		},
		// Builds plucked-string buffers ahead of time, a few at a time, in the
		// order they'll be heard from `cue`.
		warm(song, cue = { list: 'intro', i: 0 }, budgetMs = 12, start = null) {
			warmDsp(S, song, cue, mtof, budgetMs, start)
			const todo = []
			const seen = new Set()
			for (const e of upcoming(song, cue)) {
				const { inst } = song.voices[e.v]
				const cfg = PLUCK[inst]
				if (!cfg) continue
				for (const m of e.m) {
					const key = inst + m
					if (seen.has(key)) continue
					seen.add(key)
					for (const ratio of COURSES[inst] ?? [1]) todo.push([mtof(m) * ratio, cfg])
				}
			}
			let i = 0
			const step = () => {
				const t0 = performance.now()
				while (i < todo.length && performance.now() - t0 < budgetMs) {
					ks(S, todo[i][0], todo[i][1])
					i++
				}
				if (i < todo.length) setTimeout(step, 15)
			}
			step()
		},
		// A session's bus lets "stop" silence everything already scheduled.
		session(song, dry = master, wet = verbIn) {
			const bus = G(S, 1)
			bus.connect(dry)
			const sendBus = G(S, 1)
			sendBus.connect(wet)
			wetness = 0.25 + 1.6 * (song.reverb != null ? song.reverb : 0.3)
			verbRet.gain.setValueAtTime(wetness, ctx.currentTime)
			// The one channel every voice with crush= is driven through.
			const dirt = song.voices.some((v) => v.crush > 0) ? crush(ctx) : null
			dirt?.output.connect(bus)
			const ch = song.voices.map((v) => {
				const def = v.drum ? DRUM[v.inst] : INST[v.inst]
				const input = G(S, v.vol * def.level)
				// A pumping voice goes out through a gain the kick pulls down.
				const duck = v.pump > 0 ? G(S, 1) : null
				const to = v.crush > 0 ? G(S, push(v.crush)) : bus
				if (to !== bus) to.connect(dirt.input)
				duck?.connect(to)
				const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null
				if (pan) {
					pan.pan.value = v.pan
					input.connect(pan).connect(duck ?? to)
				} else input.connect(duck ?? to)
				const send = G(S, v.rev != null ? v.rev : def.rev)
				input.connect(send).connect(sendBus)
				return {
					v,
					def,
					input,
					amp: null,
					pedal: null,
					duck,
					last: -1,
					slur: null,
					echo: v.echo > 0 ? echo(S, input, duck ?? to, send, v) : null,
				}
			})
			// Its amp and pedal are switched on by the first note: a palette of silent sounds shouldn't run any.
			// vol, pan, echo and reverb come after both.
			function plugIn(c) {
				if (c.def.amp && !c.amp) {
					c.amp = c.def.amp(ctx, c.v)
					c.amp.output.connect(c.input)
					c.input = c.amp.input
				}
				if (c.v.wah != null && !c.pedal) {
					c.pedal = wah(ctx, c.v)
					c.pedal.output.connect(c.input)
					c.input = c.pedal.input
				}
			}
			const pumping = ch.filter((c) => c.duck)
			const holding = new Set()
			const prep = { song: null, start: null, lastScan: -Infinity, pins: null }
			let stopped = false
			return {
				bus,
				sendBus,
				ch,
				prepare(s, start, cue, now) {
					if (!stopped) prepareAhead(S, s, start, cue, now, mtof, prep)
				},
				// `through` is a surface's own filter for the note, see into().
				play(ev, t, through) {
					const c = ch[ev.v]
					if (!c || (through && stopped)) return
					try {
						plugIn(c)
						c.pedal?.play(t, ev.vel, ev.foot, ev.gone)
						const to = into(S, c, through)
						if (c.echo && ev.sd) c.echo.at(c.v.echo, ev.sd, t)
						if (pumping.length && c.v.inst === 'kick') pump(pumping, ev, t)
						// A slurred note already sounds if the phrase was started before it.
						const s = ev.slur
						if (s && c.slur?.run === s.run && Math.abs(c.slur.t + ev.t - t) < 0.05) return
						if (c.v.drum) {
							c.def.hit(S, to, t, ev.vel, c.v, ev)
							return
						}
						if (leans(c.v, ev)) return playHowl(S, to, t, c.v, ev, mtof)
						// A synth picked up in the middle starts the note afresh, for what is left of it.
						if (ev.gone && !isPhysical(c.v.inst)) ev = remains(ev)
						if (ev.hand) {
							// The notes of a ligado are one string ringing on.
							if (s) c.slur = { run: s.run, t: t - ev.t }
							for (const { m, at, d, vel, hand } of handNotes(ev)) {
								const p = { bright: c.v.bright, rel: c.v.rel, hand }
								// Picked up in the middle, every string is as far along as its finger left it.
								if (ev.gone) c.def.play(S, to, t, d, mtof(m), vel, { ...p, gone: Math.max(0, ev.gone - at) })
								else c.def.play(S, to, t + at, d, mtof(m), vel, p)
							}
							return
						}
						let d = ev.d
						const n = ev.m.length,
							vs = ev.vel / (c.def.amp ? 1 : Math.sqrt(n))
						const p = {
							bright: c.v.bright,
							att: c.v.att,
							rel: c.v.rel,
							glide: c.v.glide,
							drive: c.v.drive,
							motor: c.v.motor,
							spot: c.v.spot,
							low: c.v.action === 'low',
							from: null,
						}
						p.slur = null
						p.breath = ev.breath || null
						p.palm = ev.palm
						p.scoop = ev.scoop
						p.gone = ev.gone
						// Played from any note of a slur, the rest of the phrase follows on one breath.
						if (s && s.i < s.run.length - 1) {
							c.slur = { run: s.run, t: t - ev.t }
							const rest = s.run.slice(s.i + 1)
							p.slur = rest.map((e) => ({ at: e.t - ev.t, d: e.d, f: mtof(e.m[0]), vel: e.vel / ev.vel, breath: e.breath || null }))
							const last = rest.at(-1)
							d = last.t - ev.t + last.d
							p.glide = Math.min(p.glide, ev.d)
						}
						ev.m.forEach((m, i) => {
							p.from = ev.g != null && i === n - 1 ? mtof(ev.g) : null
							// A pick crosses the strings; it doesn't land on them all at once.
							c.def.play(S, to, c.def.amp ? t + i * 0.004 : t, d, mtof(m), vs, p)
						})
					} catch (e) {
						if (opts.strict) throw e
						/* keep the music going if one note fails */
					}
				},
				// Plays `ev`, which began at `start`, from where it has got to by `now`. Live, a physical note is rendered off
				// the main thread first, however little that takes, and joins as far along as it is by then.
				ring(ev, start, now) {
					const from = (t) => !stopped && t < start + ev.d && this.play({ ...ev, gone: t - start }, t)
					const batch = typeof ctx.startRendering === 'function' ? null : prepareBatch(S, notesOf(S, song, ev, start, mtof), 1000 * ev.d)
					if (batch) batch.ready.then((ok) => ok && from(Math.max(now, ctx.currentTime + 0.005)))
					else from(now)
				},
				// A note on voice i for as long as a hand is on it: { time, midi, velocity, glide, tone, pan, level, through } gives
				// { set(changes, time), end(time) }, or null for a sound that isn't in HELD.
				hold(note, i = 0) {
					const c = ch[i]
					if (stopped || !c || c.v.drum || !HELD.includes(c.v.inst)) return null
					plugIn(c)
					c.pedal?.play(note.time, note.velocity ?? 0.6)
					const held = holdSound(S, c, note, () => holding.delete(held))
					holding.add(held)
					return held
				},
				stop(fade = 0.06) {
					const now = ctx.currentTime
					stopped = true
					stopPrepare(S, prep)
					for (const held of holding) held.end(now)
					holding.clear()
					bus.gain.cancelScheduledValues(now)
					bus.gain.setTargetAtTime(0, now, fade)
					sendBus.gain.cancelScheduledValues(now)
					sendBus.gain.setTargetAtTime(0, now, fade)
					setTimeout(() => {
						try {
							bus.disconnect()
							sendBus.disconnect()
							for (const c of ch) {
								c.echo?.end()
								c.amp?.end()
								c.pedal?.end()
							}
							dirt?.end()
						} catch (e) {}
					}, 1500)
				},
			}
		},
	}
}

// What is left of a note `gone` seconds after it began.
function remains({ gone, ...ev }) {
	const breath = ev.breath
		?.filter((s) => s.at + s.d > gone)
		.map((s) => ({ ...s, at: Math.max(0, s.at - gone), d: s.d - Math.max(0, gone - s.at) }))
	return { ...ev, d: Math.max(0.02, ev.d - gone), g: undefined, breath }
}

export { strikeHat, createSynth, playSound, INST, DRUM, HELD, mtof }
