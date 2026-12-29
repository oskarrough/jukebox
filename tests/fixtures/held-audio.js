import { OfflineAudioContext } from 'node-web-audio-api'
import { createSynth, mtof } from '../../src/synth.js'
import { compile } from '../../src/score.js'

const SR = 44100
export const STEP_DUR = 0.125

// Only the synchronous graph changes need deterministic noise. Never leave a global patched across an await.
function neutral(fn) {
	const { random } = Math
	const { warn, error } = console
	try {
		Math.random = () => 0.5
		console.warn = console.error = (...args) => {
			throw new Error(args.join(' '))
		}
		return fn()
	} finally {
		Math.random = random
		console.warn = warn
		console.error = error
	}
}

function graph(ctx, setup) {
	let oscs = 0
	const oscillator = ctx.createOscillator.bind(ctx)
	ctx.createOscillator = () => {
		oscs++
		return oscillator()
	}
	const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
	const openSession = (...sounds) => {
		const voices = sounds.map((inst, i) => `voice v${i} ${inst} rev=0`).join('\n')
		return synth.session(compile(`reverb 0\n${voices}\npattern A\nv0 | C4 |\nloop A`))
	}
	let moment
	const at = (time, fn) => {
		if (moment) throw new Error('Only one mid-render intervention per performance')
		moment = { time, fn }
	}
	const oscCount = () => oscs
	const extra = setup({ ctx, synth, openSession, oscCount, at })
	return { oscCount, extra, moment }
}

export async function renderMono(seconds, setup) {
	for (let attempt = 0; attempt < 10; attempt++) {
		const ctx = new OfflineAudioContext(1, SR * seconds, SR)
		const { oscCount, extra, moment } = neutral(() => graph(ctx, setup))
		// The native renderer can start before its background thread registers suspend().
		// Retry only an explicit missed suspension, never a failed action or a bad waveform.
		const event =
			moment &&
			ctx.suspend(moment.time).then(
				async () => {
					try {
						neutral(moment.fn)
					} finally {
						await ctx.resume()
					}
					return true
				},
				(err) => {
					if (err.name !== 'InvalidStateError') throw err
					return false
				},
			)
		const [buffer, applied] = await Promise.all([ctx.startRendering(), event])
		if (applied === false) continue
		const samples = buffer.getChannelData(0).slice()
		if (!samples.every(Number.isFinite)) throw new Error('Non-finite audio')
		return { samples, oscs: oscCount(), extra }
	}
	throw new Error('Renderer missed every suspension')
}

export const renderAll = (seconds, tracks) => Promise.all(tracks.map((track) => renderMono(seconds, track)))

export function rms(samples, t0, t1) {
	let sum = 0
	for (let i = Math.floor(t0 * SR); i < Math.floor(t1 * SR); i++) sum += samples[i] ** 2
	return Math.sqrt(sum / ((t1 - t0) * SR))
}

export function maxAbsDiff(a, b, t0, t1) {
	let max = 0
	for (let i = Math.round(t0 * SR); i < Math.round(t1 * SR); i++) max = Math.max(max, Math.abs(a[i] - b[i]))
	return max
}

export function maxAbsSumDiff(pair, a, b, t0, t1) {
	let max = 0
	for (let i = Math.round(t0 * SR); i < Math.round(t1 * SR); i++) max = Math.max(max, Math.abs(pair[i] - a[i] - b[i]))
	return max
}

export function brightness(samples, t0, t1) {
	let sum = 0
	for (let i = Math.round(t0 * SR) + 1; i < t1 * SR; i++) sum += (samples[i] - samples[i - 1]) ** 2
	return Math.sqrt(sum / ((t1 - t0) * SR)) / rms(samples, t0, t1)
}

// Goertzel evaluates exactly the requested frequencies, without rounding to FFT bins or reweighting the attack.
function power(samples, t0, t1, hz) {
	const coeff = 2 * Math.cos((2 * Math.PI * hz) / SR)
	let a = 0,
		b = 0
	for (let i = Math.round(t0 * SR); i < t1 * SR; i++) {
		const next = samples[i] + coeff * a - b
		b = a
		a = next
	}
	return (a * a + b * b - coeff * a * b) / ((t1 - t0) * SR) ** 2
}

export function pitchRatio(samples, t0, t1, midiA, midiB, cents) {
	function strength(midi) {
		let peak = 0
		for (let c = -cents; c <= cents; c += 5) peak = Math.max(peak, power(samples, t0, t1, mtof(midi + c / 100)))
		return Math.sqrt(peak)
	}
	return strength(midiA) / strength(midiB)
}

export function vowelBandsDb(samples, t0, t1, centers) {
	return centers.map((center) => {
		let sum = 0
		for (let hz = center * 0.85; hz <= center * 1.15; hz += 3) sum += power(samples, t0, t1, hz)
		return 10 * Math.log10(sum)
	})
}

export function highpass2Pole(samples, fc = 2000) {
	const k = 1 - Math.exp((-2 * Math.PI * fc) / SR)
	let low = 0,
		second = 0
	const out = new Float64Array(samples.length)
	for (let i = 0; i < out.length; i++) {
		low += k * (samples[i] - low)
		const high = samples[i] - low
		second += k * (high - second)
		out[i] = high - second
	}
	return out
}

export const topRms = (samples, t0, t1) => rms(highpass2Pole(samples), t0, t1)
