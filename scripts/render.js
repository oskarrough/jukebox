import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { OfflineAudioContext } from 'node-web-audio-api'
import { sequence } from '../src/sequence.js'
import { compile } from '../src/score.js'
import { fromMidi, prefersFlats } from '../src/key.js'
import { barTime } from '../src/tempo.js'
import { isHat, shareOfflineHat } from '../src/dsp.js'
import { createSynth } from '../src/synth.js'

const SAMPLE_RATE = 44100

// Schedule directly: the live player's lookahead guard deliberately limits work
// per frame, whereas an offline context needs every note before rendering.
export async function render(song, seconds, voice = null, from = 0, progress = null, hatTake = null, onsets = null) {
	const context = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE)
	const synth = createSynth(context, context.destination, { raw: voice != null, strict: true })
	synth.out.gain.value = 0.6 // same output level as the jukebox player
	const session = synth.session(song)
	if (hatTake) {
		const hat = song.voices.findIndex((v) => isHat(v.inst))
		if (hat >= 0 && (voice == null || voice === hat)) shareOfflineHat(session.ch[hat].input, hatTake)
	}
	function schedule(list, offset) {
		for (const { ev: event, t, timeline = song[list] } of sequence(song, list, offset)) {
			const time = offset + t - from
			if (time >= seconds) break
			if (voice != null && event.v !== voice) continue
			if (time >= 0) {
				session.play(event, time)
				onsets?.push({ event, time, start: Math.round(time * SAMPLE_RATE), pattern: timeline.sections[event.s].name })
			} else if (event.carried && time + event.d > 0) {
				// Still ringing from an earlier pattern, not a new onset.
				session.ring(event, time, 0)
			}
		}
	}
	// A pattern start is a fresh start, without earlier notes or reverb tails, except a note held into it.
	schedule('intro', 0)
	if (song.loop.dur > 0) for (let offset = song.intro.dur; offset < from + seconds; offset += song.loop.dur) schedule('loop', offset)
	const timer = progress && setInterval(() => progress(Math.min(100, (100 * context.currentTime) / seconds)), 2000)
	try {
		const buffer = await context.startRendering()
		return Array.from({ length: 2 }, (_, channel) => {
			const samples = new Float32Array(buffer.length)
			buffer.copyFromChannel(samples, channel)
			return samples
		})
	} finally {
		if (timer) clearInterval(timer)
	}
}

export function measure(channels, start = 0, end = channels[0].length) {
	let peak = 0,
		energy = 0,
		clipped = 0
	start = Math.max(0, Math.round(start))
	end = Math.min(channels[0].length, Math.round(end))
	for (const channel of channels)
		for (let i = start; i < end; i++) {
			const sample = channel[i]
			if (!Number.isFinite(sample)) throw new Error('Synth produced a non-finite sample')
			peak = Math.max(peak, Math.abs(sample))
			energy += sample * sample
			if (Math.abs(sample) >= 1) clipped++
		}
	const count = Math.max(0, end - start) * channels.length
	return { peak, energy, rms: count ? Math.sqrt(energy / count) : 0, clipped }
}

const decibels = (value) => (value > 0 ? (20 * Math.log10(value)).toFixed(1) : 'silent')
const db = (value) => (value > 0 ? `${decibels(value)} dBFS` : 'silent')
const levels = (stats) =>
	`peak ${db(stats.peak)}, RMS ${db(stats.rms)}, ${stats.clipped ? `CLIPS (${stats.clipped} samples)` : 'no clipping'}`

// PCM16, with no normalization: reported clipping remains audible in the file.
export function wav(channels) {
	const frames = channels[0].length
	const bytes = frames * channels.length * 2
	const buffer = Buffer.alloc(44 + bytes)
	buffer.write('RIFF', 0)
	buffer.writeUInt32LE(36 + bytes, 4)
	buffer.write('WAVEfmt ', 8)
	buffer.writeUInt32LE(16, 16)
	buffer.writeUInt16LE(1, 20)
	buffer.writeUInt16LE(channels.length, 22)
	buffer.writeUInt32LE(SAMPLE_RATE, 24)
	buffer.writeUInt32LE(SAMPLE_RATE * channels.length * 2, 28)
	buffer.writeUInt16LE(channels.length * 2, 32)
	buffer.writeUInt16LE(16, 34)
	buffer.write('data', 36)
	buffer.writeUInt32LE(bytes, 40)
	for (let i = 0; i < frames; i++)
		for (let channel = 0; channel < channels.length; channel++) {
			const value = Math.max(-1, Math.min(1, channels[channel][i]))
			buffer.writeInt16LE(Math.round(value * (value < 0 ? 32768 : 32767)), 44 + (i * channels.length + channel) * 2)
		}
	return buffer
}

export function sections(song, seconds, from = 0) {
	const result = []
	const frames = Math.round(seconds * SAMPLE_RATE)
	function append(timeline, offset) {
		for (const section of timeline.sections) {
			const start = offset + section.start - from
			const end = start + section.dur
			const first = Math.round(start * SAMPLE_RATE)
			const last = Math.round(end * SAMPLE_RATE)
			// Adjacent sections can disagree by a fraction of a sample after subtraction.
			if (first >= frames) break
			if (last > 0)
				result.push({
					...section,
					offset: start,
					start: Math.max(0, start),
					end: Math.min(seconds, end),
					partial: first < 0 || last > frames,
				})
		}
	}
	append(song.intro, 0)
	if (song.loop.dur > 0) for (let offset = song.intro.dur; offset < from + seconds; offset += song.loop.dur) append(song.loop, offset)
	return result
}

export function bars(song, seconds, from = 0) {
	const windows = []
	for (const s of sections(song, seconds, from)) {
		for (let b = 0; b < s.bars; b++) {
			const start = Math.max(s.start, s.offset + barTime(s, b))
			const end = Math.min(s.end, s.offset + barTime(s, b + 1))
			if (Math.round(start * SAMPLE_RATE) < Math.round(end * SAMPLE_RATE)) windows.push([start, end])
		}
	}
	return windows
}

function table(header, rows) {
	const widths = header.map((label, i) => rows.reduce((width, row) => Math.max(width, row[i].length), label.length))
	for (const row of [header, ...rows]) console.log(row.map((cell, i) => (i ? cell.padStart(widths[i]) : cell.padEnd(widths[i]))).join('  '))
}

// Measure the played solo, not a fresh strike: a pedal close or a slur depends on what came before.
function eventRows(song, audio, onsets) {
	const flats = prefersFlats(song.key)
	const rows = []
	let next = 0
	for (const { event, time, start, pattern } of onsets) {
		if (start >= audio[0].length) break
		// Simultaneous hits share one window. Never include a later attack.
		while (next < onsets.length && onsets[next].start <= start) next++
		const end = Math.min(onsets[next]?.start ?? audio[0].length, start + 0.12 * SAMPLE_RATE)
		const { peak, rms } = measure(audio, start, end)
		const before = measure(audio, start - 0.04 * SAMPLE_RATE, start).rms
		const voice = song.voices[event.v]
		const note = event.m?.map((m) => fromMidi(m, flats)).join('+') ?? voice.inst
		const marks = [event.hat, event.ride, event.stroke, event.mute && 'mute', event.palm && 'palm', event.scoop && 'scoop']
		rows.push([
			time.toFixed(3),
			pattern,
			String(event.b + 1),
			String(event.st + 1),
			voice.name,
			[note, ...marks].filter(Boolean).join(':'),
			event.vel.toFixed(2),
			(((end - start) * 1000) / SAMPLE_RATE).toFixed(1),
			decibels(peak),
			decibels(rms),
			start ? decibels(before) : '-',
		])
	}
	return rows
}

async function main(args) {
	const [name, ...flags] = args
	const usage = 'Usage: bun run render <song or path.song> [--from pattern] [--seconds 20] [--voices] [--events [voice]] [--no-wav]'
	if (!name || name.startsWith('--')) throw new Error(usage)
	let duration,
		pattern,
		solos = false,
		events = false,
		writeWav = true
	const seen = new Set()
	for (let i = 0; i < flags.length; i++) {
		const flag = flags[i]
		if (seen.has(flag)) throw new Error(usage)
		seen.add(flag)
		if (flag === '--voices') solos = true
		else if (flag === '--events') events = flags[i + 1] && !flags[i + 1].startsWith('--') ? flags[++i] : true
		else if (flag === '--no-wav') writeWav = false
		else if ((flag === '--seconds' || flag === '--from') && flags[i + 1] && !flags[i + 1].startsWith('--')) {
			if (flag === '--seconds') duration = flags[++i]
			else pattern = flags[++i]
		} else throw new Error(usage)
	}
	const file = resolve(name.endsWith('.song') || name.includes('/') ? name : join('music', `${name}.song`))
	const song = compile(await readFile(file, 'utf8'))
	if (song.errors.length) throw new Error(song.errors.map((error) => `Line ${error.line}: ${error.msg}`).join('\n'))
	let from = 0
	if (pattern !== undefined) {
		const section = sections(song, song.intro.dur + song.loop.dur).find((section) => section.name === pattern)
		if (!section) throw new Error(`No played pattern called ${pattern}`)
		from = section.start
	}
	const seconds = duration === undefined ? song.intro.dur + song.loop.dur - from : Number(duration)
	if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 600)
		throw new Error('Render length must be more than 0 and at most 600 seconds')
	const eventVoice = song.voices.findIndex((v) => v.name === events)
	if (typeof events === 'string' && eventVoice < 0) throw new Error(`No voice called ${events}`)
	const hatTake = solos || events ? new Map() : null
	const attacks = []
	async function renderPart(label, voice = null, log = console.log) {
		const started = performance.now()
		log(`Rendering ${label}: ${seconds.toFixed(2)}s${pattern === undefined ? '' : ` from ${pattern}`}…`)
		const progress = (percent) => {
			log(`Rendering ${label}: ${percent.toFixed(0)}% (${((performance.now() - started) / 1000).toFixed(1)}s elapsed)`)
		}
		const onsets = voice != null && (events === true || eventVoice === voice) ? [] : null
		const audio = await render(song, seconds, voice, from, progress, hatTake, onsets)
		if (onsets) attacks[voice] = eventRows(song, audio, onsets)
		log(`Rendered ${label} in ${((performance.now() - started) / 1000).toFixed(2)}s`)
		return audio
	}
	const mix = await renderPart('mix')
	console.log(`Overall (finished mix): ${levels(measure(mix))}`)
	if (writeWav) {
		const folder = join(dirname(file), 'renders')
		const output = join(folder, `${basename(file, extname(file))}.wav`)
		await mkdir(folder, { recursive: true })
		await writeFile(output, wav(mix))
		console.log(`WAV: ${output} (${seconds.toFixed(2)}s, stereo 44.1 kHz, no normalization)`)
	}
	const boundary = song.intro.dur - from
	if (from > 0) console.log('Intro vs loop: skipped; render from the start to compare')
	else if (!boundary) console.log('Intro vs loop: no intro')
	else if (seconds <= boundary) console.log('Intro vs loop: loop not reached; render longer to compare')
	else if (!song.loop.dur) console.log('Intro vs loop: no loop')
	else {
		const intro = measure(mix, 0, boundary * SAMPLE_RATE)
		const loop = measure(mix, boundary * SAMPLE_RATE)
		const difference =
			intro.rms && loop.rms ? `${(20 * Math.log10(intro.rms / loop.rms)).toFixed(1)} dB (intro minus loop)` : 'one or both are silent'
		console.log(
			`Intro vs loop RMS: ${db(intro.rms)} / ${db(loop.rms)}; ${difference}${seconds < boundary + song.loop.dur ? '; partial loop' : ''}`,
		)
	}
	const patterns = sections(song, seconds, from)
	console.log('RMS by pattern (finished mix, in play order):')
	for (const section of patterns) {
		const rms = measure(mix, section.start * SAMPLE_RATE, section.end * SAMPLE_RATE).rms
		console.log(
			`  ${section.name}: RMS ${db(rms)} (${section.start.toFixed(2)}–${section.end.toFixed(2)}s${section.partial ? '; partial' : ''})`,
		)
	}
	const strip = bars(song, seconds, from)
		.map(([start, end]) => {
			const rms = measure(mix, start * SAMPLE_RATE, end * SAMPLE_RATE).rms
			if (!rms) return '_'
			return '123456789'[Math.max(0, Math.min(8, Math.floor((20 * Math.log10(rms) + 48) / 6)))]
		})
		.join('')
	console.log(`RMS by bar: ${strip} (_ silent; 1 < -42, 2 -42…-36, …, 9 >= 0 dBFS; last bar may be partial)`)
	const voices = []
	if (solos || events === true) {
		// Schedule in score order (including random draws), but let two native renders
		// overlap. Keep longer songs serial to bound the extra audio buffers.
		const logs = song.voices.map(() => [])
		let next = 0,
			printing = 0
		async function lane() {
			while (next < song.voices.length) {
				const voice = next++
				const log = (line) => (voice === printing ? console.log(line) : logs[voice].push(line))
				const audio = await renderPart(`voice ${voice + 1}/${song.voices.length} (${song.voices[voice].name})`, voice, log)
				const stats = measure(audio)
				const byPattern = solos && patterns.map(({ start, end }) => measure(audio, start * SAMPLE_RATE, end * SAMPLE_RATE).rms)
				voices[voice] = { ...stats, byPattern }
				log(`  ${song.voices[voice].name}: ${levels(stats)}`)
				while (voices[printing]) logs[++printing]?.forEach((line) => console.log(line))
			}
		}
		if (seconds <= 120) await Promise.all([lane(), lane()])
		else await lane()
	} else if (eventVoice >= 0) await renderPart(`voice ${events}`, eventVoice)
	if (solos) {
		const totalEnergy = voices.reduce((sum, voice) => sum + voice.energy, 0)
		console.log('Voices (solo, weighted, before shared compression; share = solo energy / total solo energy):')
		voices.forEach((stats, index) => {
			console.log(
				`  ${song.voices[index].name}: ${levels(stats)}, share ${totalEnergy ? ((100 * stats.energy) / totalEnergy).toFixed(1) : '0.0'}%`,
			)
		})
		console.log('Solo RMS by pattern (weighted dBFS, including tails; . = silent or below -120 dBFS; * = partial):')
		const rows = patterns.map(({ name, start, partial }, i) => [
			`${name}${partial ? '*' : ''}`,
			start.toFixed(2),
			...voices.map(({ byPattern }) => (byPattern[i] < 1e-6 ? '.' : decibels(byPattern[i]))),
		])
		const header = ['Pattern', 'Start(s)', ...song.voices.map((voice) => voice.name)]
		table(header, rows)
	}
	if (events) {
		const rows = attacks.flat().sort((a, b) => a[0] - b[0])
		console.log('Solo events (weighted dBFS, including tails; first 120 ms or until next onset in voice; Before = preceding 40 ms RMS):')
		if (rows.length) table(['Start(s)', 'Pattern', 'Bar', 'Step', 'Voice', 'Note/hit', 'Vel', 'ms', 'Peak', 'RMS', 'Before'], rows)
		else console.log('No new notes or hits in this excerpt.')
	}
	console.log('Adjust voice vol= for balance; reduce levels if clipping. RMS is a level guide, not a listening judgment.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		console.error(error.message)
		process.exitCode = 1
	})
}
