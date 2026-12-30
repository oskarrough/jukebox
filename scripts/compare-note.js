// The two single-note checks in compare-sound. No song, room, compressor or master EQ.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { OfflineAudioContext } from 'node-web-audio-api'
import { fromMidi } from '../src/key.js'
import { noteToMidi } from '../src/score.js'
import { INST, mtof, playSound } from '../src/synth.js'
import { measure } from './render.js'

const rate = 44100
const frame = (ms) => Math.round((ms * rate) / 1000)
const rms = (x, start, end) => measure([x], frame(start), frame(end)).rms
const db = (ratio) => 20 * Math.log10(ratio)
const fixed = (x) => (Math.abs(x) < 0.05 ? '0.0' : x.toFixed(1))
const signed = (x) => (x >= 0.05 ? '+' : '') + fixed(x)
const column = (x, delta = false) => (Number.isFinite(x) ? (delta ? signed(x) : fixed(x)) : '—').padStart(delta ? 12 : 9)

async function strike(sound, midi, vel) {
	const ctx = new OfflineAudioContext(1, frame(1100), rate)
	playSound(ctx, ctx.destination, sound, { midi, vel, t: 0, d: 1.1 })
	return (await ctx.startRendering()).getChannelData(0).slice()
}

// A rush of air can be as loud as a note that never starts. Look for repetition
// near the expected period (stiff strings run sharp), or twice it for octave stops.
export function speakTime(x, hz) {
	const period = rate / hz
	const lags = [1, 0.98, 1.02, 2].map((n) => Math.round(n * period))
	const width = Math.round(Math.max(frame(20) + period, 3 * period))
	const threshold = measure([x]).rms / 2
	function repeats(start, lag) {
		let energy = 0,
			match = 0
		for (let i = start; i < start + width - lag; i++) {
			const a = x[i],
				b = x[i + lag]
			energy += a * a + b * b
			match += a * b
		}
		return 2 * match > 0.55 * energy
	}
	let first = null
	for (let ms = 0; frame(ms) + width <= x.length; ms += 2) {
		const start = frame(ms)
		if (measure([x], start, start + width).rms >= threshold && lags.some((lag) => repeats(start, lag))) {
			first ??= ms
			if (ms - first >= 10) return first + Math.round((500 * width) / rate)
		} else first = null
	}
	return null
}

export function keySteps(low, levels) {
	const steps = []
	let biggest = 0
	for (const [i, level] of levels.entries()) {
		const key = fromMidi(low + i)
		if (level === -Infinity) steps.push(`${key}: silent`)
		const step = level - levels[i - 1]
		if (!Number.isFinite(step)) continue
		biggest = Math.max(biggest, Math.abs(step))
		if (Math.abs(step) >= 4) steps.push(`${fromMidi(low + i - 1)} → ${key}: ${signed(step)} dB`)
	}
	return steps.length ? steps.join('\n') : `No steps of 4 dB or more (largest ${biggest.toFixed(2)} dB)`
}

// A Hann window and Goertzel at the frequencies we need. For the short attack,
// sum power across a band; for harmonics, find peaks between the nominal bins.
function spectrum(x, start, end) {
	const samples = x.slice(frame(start), frame(end))
	const n = samples.length
	for (let i = 0; i < n; i++) samples[i] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)
	function power(hz) {
		const c = 2 * Math.cos((2 * Math.PI * hz) / rate)
		let a = 0,
			b = 0
		for (let i = 0; i < n; i++) {
			const next = samples[i] + c * a - b
			b = a
			a = next
		}
		return a * a + b * b - c * a * b
	}
	return {
		band(low, high) {
			let sum = 0
			for (let i = Math.ceil((low * n) / rate); (i * rate) / n < high; i++) sum += power((i * rate) / n)
			return Math.sqrt(sum)
		},
		peak(center, width, step) {
			let hz = center,
				best = power(hz)
			for (let f = center - width; f <= center + width; f += step) {
				const p = power(f)
				if (p > best) {
					best = p
					hz = f
				}
			}
			return { hz, amplitude: (4 * Math.sqrt(best)) / n }
		},
	}
}

function analyse(samples, target, source) {
	const { peak } = measure([samples])
	if (!peak) throw new Error(`${source}: no sound`)
	const onset = samples.findIndex((s) => Math.abs(s) >= peak * 0.03)
	const x = samples.subarray(onset)
	if (x.length < frame(250)) throw new Error(`${source}: need at least 250 ms from the attack`)
	const body = rms(x, 50, 250)
	const { peak: find } = spectrum(x, 50, 250)
	const coarse = find(target, target * 0.08, 1)
	const { hz, amplitude } = find(coarse.hz, 1, 0.05)
	if (!body || amplitude < 0.01 * body || Math.abs(hz - target) > 0.07 * target)
		throw new Error(`${source}: no clear fundamental near ${target.toFixed(1)} Hz; check the note and onset`)
	const rows = new Map([
		['Pitch (Hz)', hz],
		['Pitch (cents)', 1200 * Math.log2(hz / target)],
	])
	const times = [0, 10, 40, 100, 200, 400, 800, 1000]
	for (const [i, start] of times.slice(0, -1).entries()) {
		const end = times[i + 1]
		if (frame(end) <= x.length) rows.set(`RMS ${start}–${end} ms`, db(rms(x, start, end) / body))
	}
	for (const start of [0, 40, 100]) {
		const { band } = spectrum(x, start, start + 40)
		rows.set(`Edge ${start}–${start + 40} ms`, db(band(2000, 8000) / band(20, 2000)))
		// Below 200 Hz a 40 ms window can't separate the knock from the note.
		if (target >= 200) rows.set(`Knock ${start}–${start + 40} ms`, db(band(40, 0.7 * hz) / band(0.8 * hz, 1.2 * hz)))
	}
	const harmonics = [amplitude]
	for (let h = 2; h <= 12 && (h + 0.25) * hz < rate / 2; h++) harmonics.push(find(h * hz, 0.25 * hz, 1).amplitude)
	const loudest = Math.max(...harmonics)
	for (const [i, value] of harmonics.entries()) rows.set(`H${i + 1}`, db(value / loudest))
	return { onset, rows }
}

export async function compareNote(sound, mode, args, usage) {
	if (!Object.hasOwn(INST, sound)) throw new Error(`Expected a pitched instrument, got ${sound}`)
	const [note, other, ...flags] = args
	const midi = noteToMidi(note)
	if (midi == null || !other) throw new Error(usage)
	const { velocity = '0.8', from } = parseArgs({ args: flags, options: { velocity: { type: 'string' }, from: { type: 'string' } } }).values
	const vel = Number(velocity)
	if (!(vel > 0 && vel <= 1.5)) throw new Error('Use a velocity above 0 and up to 1.5')
	if (mode === '--keys') {
		const high = noteToMidi(other)
		if (from != null || !Number.isInteger(midi) || !Number.isInteger(high) || high <= midi) throw new Error(usage)
		const attack = [],
			held = [],
			times = []
		for (let key = midi; key <= high; key++) {
			const x = await strike(sound, key, vel)
			const ms = speakTime(x, mtof(key))
			times.push(`${fromMidi(key)}: ${ms == null ? 'never' : ms + ' ms' + (ms > 120 ? ' (late)' : '')}`)
			attack.push(db(rms(x, 0, 120)))
			held.push(db(rms(x, 200, 350)))
		}
		console.log(`${sound} ${note}–${other}, ${attack.length} keys at velocity ${vel}`)
		console.log(`Time to speak (1.1 s note):\n${times.join('\n')}`)
		console.log(`RMS 0–120 ms:\n${keySteps(midi, attack)}\nRMS 200–350 ms:\n${keySteps(midi, held)}`)
		return
	}
	const offset = Math.round(Number(from ?? 0) * rate)
	if (!Number.isFinite(offset) || offset < 0) throw new Error('Use a starting time in seconds, 0 or later')
	const ctx = new OfflineAudioContext(1, 1, rate)
	const buffer = await ctx.decodeAudioData((await readFile(other)).buffer)
	if (offset >= buffer.length) throw new Error(`Start before the recording ends (${buffer.duration.toFixed(3)} s)`)
	const samples = new Float32Array(Math.min(buffer.length - offset, 2 * rate))
	buffer.copyFromChannel(samples, 0, offset)
	const target = mtof(midi)
	const ref = analyse(samples, target, 'Recording')
	const synth = analyse(await strike(sound, midi, vel), target, sound)
	console.log(`${sound} ${note}, velocity ${vel}, recording onset ${((offset + ref.onset) / rate).toFixed(4)} s`)
	console.log('RMS relative to 50–250 ms; harmonics relative to the strongest in that window.')
	console.log('dB unless marked       recorded    synth    synth − recorded')
	for (const [label, a] of ref.rows) {
		const b = synth.rows.get(label)
		if (b == null) continue
		console.log(`${label.padEnd(22)}${column(a)}${column(b)}${column(b - a, true)}`)
	}
}
