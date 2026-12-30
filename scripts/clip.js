// A short clip from one sound idea, in a private copy of the models. See docs/sounds.md, “A clip from one idea”.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { weigh } from './compare.js'
import { measure, wav } from './render.js'

const RATE = 44100
const QUIET = 0.01
// The middle of our physical instruments, each playing two bars at vol=1: the loudest 0.4 s, K-weighted, in dB.
const NORMAL = -12
const root = fileURLToPath(new URL('..', import.meta.url))

const START = `// Each part runs on its own core with its own copy of the models, and sees the whole clip's clock.
export const seconds = 10
// What the listener hears change, and when. These become the timestamps.
export const marks = [[0, 'start']]
// Each part's own samples start as loud as one of our instruments, so a gain of 0.5 in add means what vol=0.5 does.
// Parts that are versions of one thing to compare (slack, tight) must share that lift, or their difference is lost:
// export const together = [['slack', 'tight']]

const score = \`tempo 100
voice lead marimba
pattern A
lead | C4--- E4--- G4--- C5--- |
loop A\` // "loop A" repeats until the clip ends, "play A" plays it once

export const parts = {
	// song(score, voice?) plays a score through the jukebox: every instrument, with its room, uncompressed.
	async band({ song, add }) {
		add(await song(score))
	},
	// notes(score, voice?) is the same score as [{ t, d, f, vel, vol, voice }], to play on a model of your own.
	// call(name, ...args) runs any @export in dsp/. An array goes in as a slice and comes back filled.
	// add(samples, at, gain = 1, pan = 0, piece) places mono samples or [left, right]. Name the piece ('lid', 'keys')
	// and its level is listed on its own inside the part.
	// lead({ notes, call, add, rate }) {
	// 	for (const { t, f, vel, vol } of notes(score, 'lead')) {
	// 		const out = new Float32Array(rate * 2)
	// 		call('dsp_marimba_note', out, rate, f, vel, 1)
	// 		add(out, t, vol)
	// 	}
	// },
}
`

// Closed input and a time limit: a tool that waits for something should say so, not hang.
function run(command, args, seconds, options) {
	try {
		return execFileSync(command, args, { stdio: ['ignore', 'pipe', 'inherit'], timeout: seconds * 1000, ...options })
	} catch (error) {
		throw new Error(
			`${command} ${args[0]} ${error.code === 'ETIMEDOUT' ? `was still running after ${seconds} s, so it was stopped` : 'failed'}`,
		)
	}
}

const NOTE = /^[A-G](##|bb|#|b|q)?[0-8]$/

// Every mistake in a score, each with where it is in clip.js and what to write instead.
// The checks and most of the fixes are the score editor's own.
export function explain(score, source, { compile, chordToMidis, mistakes }) {
	const list = []
	const lines = source.split('\n')
	function say(text, ln, start, end, msg, fix) {
		const line = text.split('\n')[ln - 1]
		const written = score.split('\n')[ln - 1].trim()
		const found = lines.flatMap((l, i) => (written && l.includes(written) ? [i + 1] : []))
		const track = line.match(/^\s*([\w@]+)\s*\|/)?.[1]
		const bar = track && line.slice(0, start).split('|').length - 1
		const at = [found.length === 1 ? `clip.js:${found[0]}` : `score line ${ln}`, track, bar && `bar ${bar}`].filter(Boolean).join(', ')
		const entry = `${at}: ${msg}\n    ${line.slice(start, end).trim()}${fix ? `\n    ${fix}` : ''}`
		if (!list.includes(entry)) list.push(entry)
	}
	// Notes in brackets first, put right in passing: read as words they'd also miscount the whole bar.
	const text = score
		.split('\n')
		.map((line, i) =>
			!line.includes('|')
				? line
				: line.replace(/\[([^\]|]*)\]/g, (all, inner, at) => {
						const notes = inner.split(/[\s,+]+/).filter(Boolean)
						if (!notes.length || !notes.every((n) => NOTE.test(n)) || (notes.length === 1 && chordToMidis(inner, 60))) return all
						const to = notes.join('+')
						say(score, i + 1, at, at + all.length, 'brackets take the name of a chord, like [Dm7]', `Write the notes as: ${to}`)
						return to
					}),
		)
		.join('\n')
	const { errors } = compile(text)
	const starts = [0]
	for (const line of text.split('\n')) starts.push(starts.at(-1) + line.length + 1)
	const found = mistakes(text, errors)
	for (const [ln, each] of found)
		for (const { start, end, msg, fix } of each) {
			// The fix as the word or bar to end up with, or as a line to add.
			const to = fix && (fix.label.startsWith('+ ') ? `add the line: ${fix.label.slice(2)}` : fix.label.trim())
			say(text, ln, start, end, msg, to && `${fix.tip?.startsWith('Replace') ? 'Write' : (fix.tip ?? 'Write')}: ${to}`)
		}
	if (!found.size) for (const { line, msg } of errors) say(text, line, 0, undefined, msg)
	return list
}

// The clip as it stands, read before anything is built: a copy that also hands over what it keeps to itself.
export async function open(folder) {
	const source = readFileSync(join(folder, 'clip.js'), 'utf8')
	const names = [...source.matchAll(/^(?:export )?(?:const|let|var) (\w+)/gm)].map(
		([, name]) => `typeof ${name} === 'undefined' ? null : ${name}`,
	)
	const copy = join(folder, `clip-check-${randomUUID()}.js`)
	writeFileSync(copy, `${source}\nexport const clipValues = [${names.join(', ')}]\n`)
	try {
		const [clip, score, lint] = await Promise.all(
			[copy, join(folder, 'src/score.js'), join(folder, 'src/ui/lint.js')].map((f) => import(pathToFileURL(f))),
		)
		const texts = clip.clipValues.flatMap((value) =>
			value && typeof value === 'object' && !ArrayBuffer.isView(value) ? Object.values(value) : [value],
		)
		const scores = new Set(texts.filter((text) => typeof text === 'string' && /^\s*voice\s/m.test(text)))
		const wrong = [...new Set([...scores].flatMap((text) => explain(text, source, { ...score, ...lint })))]
		if (wrong.length) throw new Error(`${wrong.length} to fix in the score; nothing was built.\n${wrong.join('\n')}`)
		return clip
	} finally {
		rmSync(copy, { force: true })
	}
}

function sum(parts, frames) {
	const all = [new Float32Array(frames), new Float32Array(frames)]
	for (const part of parts) for (const c of [0, 1]) for (let i = 0; i < frames; i++) all[c][i] += part[c][i]
	return all
}

// How loud the loudest 0.4 s is, in dB.
export function loudness(channels) {
	const heard = channels.map(weigh)
	const span = 0.4 * RATE
	let most = 0
	for (let from = 0; from === 0 || from + span <= heard[0].length; from += span / 4) {
		let energy = 0
		for (const channel of heard) for (let i = from; i < from + span && i < channel.length; i++) energy += channel[i] ** 2
		most = Math.max(most, energy / span)
	}
	return 10 * Math.log10(most)
}

// A new model's samples are in units of its own. Lift each part, or the parts that belong together, until the
// highest gain it was added with sounds as loud as that vol= on one of our instruments.
export function lifts(parts, together, frames) {
	const groups = [
		...together,
		...Object.keys(parts)
			.filter((name) => !together.flat().includes(name))
			.map((name) => [name]),
	]
	const result = {}
	for (const group of groups) {
		for (const name of group) if (!parts[name]) throw new Error(`No part called ${name} to keep together`)
		const own = group.flatMap((name) => [...parts[name].own.values()])
		const loudest = Math.max(...group.map((name) => parts[name].loudest))
		const level = own.length && loudest ? loudness(sum(own, frames)) : -Infinity
		if (level > -Infinity) for (const name of group) result[name] = NORMAL + 20 * Math.log10(loudest) - level
	}
	return result
}

// One gain for the whole clip, so a part or a section is never quietly levelled against another.
export function mixdown(parts, frames) {
	const mix = sum(parts, frames)
	const { peak } = measure(mix)
	if (!peak) throw new Error('The clip is silent')
	const gain = 10 ** (-1 / 20) / peak
	const fade = Math.min(frames, 0.03 * RATE)
	for (const channel of mix) for (let i = 0; i < frames; i++) channel[i] *= gain * Math.min(1, (frames - 1 - i) / fade)
	return { mix, gain }
}

class ScoreError extends Error {}

async function renderPart({ folder, part, seconds }) {
	const load = (file) => import(pathToFileURL(join(folder, file)))
	const [{ parts }, { DSP_WASM_B64 }, score, { render }, lint] = await Promise.all(
		['clip.js', 'src/dsp-wasm.js', 'src/score.js', 'scripts/render.js', 'src/ui/lint.js'].map(load),
	)
	const { exports: e } = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')))
	e.__wasm_call_ctors?.()
	const frames = Math.round(seconds * RATE)
	// What song() played is already at the score's levels. Everything else is the part's own.
	const played = new Map()
	const own = new Map()
	const scored = new WeakSet()
	let loudest = 0

	function call(name, ...args) {
		if (!e[name]) throw new Error(`No export called ${name}`)
		const slices = []
		const flat = args.flatMap((arg) => {
			if (!Array.isArray(arg) && !ArrayBuffer.isView(arg)) return [arg]
			const data = Array.isArray(arg) ? Float32Array.from(arg) : arg
			const bytes = Math.max(16, data.byteLength)
			const ptr = e.blood_alloc(bytes, 16) >>> 0
			if (!ptr) throw new Error(`${name}: out of memory`)
			slices.push({ data, ptr, bytes })
			return [ptr, data.length]
		})
		// Only now: allocating can move the memory.
		for (const { data, ptr } of slices) new data.constructor(e.memory.buffer, ptr, data.length).set(data)
		const result = e[name](...flat)
		for (const { data, ptr, bytes } of slices) {
			data.set(new data.constructor(e.memory.buffer, ptr, data.length))
			e.blood_free(ptr, bytes)
		}
		return result
	}
	function read(text, voice) {
		const song = score.compile(text)
		if (song.errors.length)
			throw new ScoreError(explain(text, readFileSync(join(folder, 'clip.js'), 'utf8'), { ...score, ...lint }).join('\n'))
		const index = voice == null ? null : song.voices.findIndex(({ name }) => name === voice)
		if (index === -1) throw new ScoreError(`No voice called ${voice}: the score has ${song.voices.map(({ name }) => name).join(', ')}`)
		return { song, index }
	}
	function notes(score, voice) {
		const { song, index } = read(score, voice)
		const list = []
		const take = ({ events }, from) => {
			for (const { t, d, m, vel, v } of events)
				if (from + t < seconds && (index == null || v === index))
					for (const pitch of m?.length ? m : [null])
						list.push({
							t: from + t,
							d,
							f: pitch == null ? null : 440 * 2 ** ((pitch - 69) / 12),
							vel,
							vol: song.voices[v].vol,
							voice: song.voices[v].name,
						})
		}
		take(song.intro, 0)
		if (song.loop.dur) for (let from = song.intro.dur; from < seconds; from += song.loop.dur) take(song.loop, from)
		return list
	}
	// The player's compressor would shrink the differences a clip is about, so the score goes through it
	// too quietly to touch it and comes back up. render()'s own solo is a measuring filter, not a sound.
	async function song(score, voice) {
		const { song, index } = read(score, voice)
		const only = (part) => ({ ...part, events: part.events.filter(({ v }) => index == null || v === index) })
		const voices = song.voices.map((v) => ({ ...v, vol: v.vol * QUIET }))
		const channels = await render({ ...song, voices, intro: only(song.intro), loop: only(song.loop) }, seconds)
		const loud = channels.map((channel) => channel.map((x) => x / QUIET))
		scored.add(loud)
		return loud
	}
	function add(samples, at = 0, gain = 1, pan = 0, piece = '') {
		const pieces = scored.has(samples) ? played : own
		if (pieces === own) loudest = Math.max(loudest, Math.abs(gain))
		if (!pieces.has(piece)) pieces.set(piece, [new Float32Array(frames), new Float32Array(frames)])
		const out = pieces.get(piece)
		const stereo = Array.isArray(samples) && samples.length === 2 && ArrayBuffer.isView(samples[0])
		const angle = ((pan + 1) * Math.PI) / 4
		const start = Math.round(at * RATE)
		for (const c of [0, 1]) {
			const from = stereo ? samples[c] : samples
			const level = stereo ? gain : gain * (c ? Math.sin(angle) : Math.cos(angle))
			for (let i = Math.max(0, -start); i < from.length && start + i < frames; i++) out[c][start + i] += level * from[i]
		}
	}
	await parts[part]({ call, notes, song, add, rate: RATE, seconds })
	return { played, own, loudest }
}

export function create(folder) {
	mkdirSync(join(folder, 'tmp'), { recursive: true })
	// A commit, not the checkout: others may be halfway through changing it.
	const copy = join(folder, 'tmp', 'copy.tar')
	run('git', ['archive', '-o', copy, 'HEAD', 'dsp', 'src', 'scripts', 'package.json'], 30, { cwd: root })
	run('tar', ['xf', copy, '-C', folder], 30)
	rmSync(copy)
	symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
	writeFileSync(join(folder, 'clip.js'), START)
	writeFileSync(
		join(folder, 'balanced'),
		'Own models start as loud as our instruments. Without this file, their samples are added as they are.\n',
	)
}

export function build(folder) {
	const dsp = join(folder, 'dsp')
	const built = statSync(join(folder, 'src', 'dsp-wasm.js')).mtimeMs
	if (readdirSync(dsp).every((name) => statSync(join(dsp, name)).mtimeMs <= built)) return
	const env = { ...process.env, TMPDIR: join(folder, 'tmp'), BLOOD_DB: join(folder, 'tmp', 'blood') }
	run('node', [join(folder, 'scripts', 'build-dsp.js')], 150, { env, stdio: ['ignore', 'inherit', 'inherit'] })
}

function address() {
	if (process.env.JUKEBOX_URL) return process.env.JUKEBOX_URL
	try {
		const { Self } = JSON.parse(run('tailscale', ['status', '--json'], 5, { stdio: ['ignore', 'pipe', 'ignore'] }))
		if (Self.DNSName) return `http://${Self.DNSName.replace(/\.$/, '')}:5173`
	} catch {}
	return 'http://localhost:5173'
}

async function main([name, ...rest]) {
	if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '') || rest.length) throw new Error('Usage: bun run clip <lowercase-name>')
	const started = performance.now()
	const folder = join(homedir(), '.cache', 'jukebox-clips', name)
	if (!existsSync(join(folder, 'clip.js'))) {
		create(folder)
		console.log(`Made ${folder}: write clip.js, change or add models in dsp/, then run this again.`)
		return
	}
	const { seconds, marks = [[0, name]], parts, together = [] } = await open(folder)
	build(folder)
	const names = Object.keys(parts)
	const rendered = await Promise.all(
		names.map(
			(part) =>
				new Promise((done) => {
					const worker = new Worker(new URL(import.meta.url), { workerData: { clip: { folder, part, seconds } } })
					worker.once('message', done)
					worker.once('error', (error) => done({ failed: `${part}: ${error.stack}` }))
				}),
		),
	)
	const failed = new Set(rendered.flatMap(({ failed }) => failed ?? []))
	if (failed.size) throw new Error([...failed].join('\n'))
	const frames = Math.round(seconds * RATE)
	// Clips from before this was here were balanced by hand, and stay that way.
	const lift = existsSync(join(folder, 'balanced'))
		? lifts(Object.fromEntries(names.map((part, p) => [part, rendered[p]])), together, frames)
		: {}
	const pieces = rendered.map(({ played, own }, p) => {
		const by = 10 ** ((lift[names[p]] ?? 0) / 20)
		for (const channels of own.values()) for (const channel of channels) for (let i = 0; i < frames; i++) channel[i] *= by
		return [...own, ...played]
	})
	const stems = pieces.map((list) =>
		sum(
			list.map(([, channels]) => channels),
			frames,
		),
	)
	const { mix, gain } = mixdown(stems, frames)
	const file = `${name}.wav`
	const bytes = wav(mix)
	mkdirSync(join(root, 'music', 'renders'), { recursive: true })
	writeFileSync(join(root, 'music', 'renders', file), bytes)

	const db = (value) => (value ? (20 * Math.log10(value)).toFixed(1) : '.')
	const lifted = Object.entries(lift).map(([part, by]) => `${part} ${by > 0 ? '+' : ''}${by.toFixed(1)} dB`)
	if (lifted.length)
		console.log(`Own models set as loud as our instruments: ${lifted.join(', ')}. Versions of one thing to compare? List them in together.`)
	console.log(`One gain of ${db(gain)} dB puts the peak at -1 dBFS. Peak / RMS of the clip, then each part's RMS in it, in dBFS:`)
	marks.forEach(([at, label], i) => {
		const span = [at * RATE, (marks[i + 1]?.[0] ?? seconds) * RATE]
		const whole = measure(mix, ...span)
		const level = (channels) => db(gain * measure(channels, ...span).rms)
		const each = names.map((part, p) => {
			const inside = pieces[p].filter(([piece]) => piece).map(([piece, channels]) => `${piece} ${level(channels)}`)
			return `${part} ${level(stems[p])}${inside.length ? ` (${inside.join(', ')})` : ''}`
		})
		console.log(`  0:${at.toFixed(1).padStart(4, '0')} ${label}: ${db(whole.peak)} / ${db(whole.rms)}; ${each.join(', ')}`)
	})
	const link = `${address()}/music/renders/${file}`
	const served = await fetch(link, { signal: AbortSignal.timeout(8000) })
		.then(async (response) => response.ok && bytes.equals(Buffer.from(await response.arrayBuffer())))
		.catch(() => false)
	console.log(
		served ? `Link plays this take: ${link}` : `Not served at ${link}: is the dev server running? Set JUKEBOX_URL if it's elsewhere.`,
	)
	console.log(`WAV: ${join(root, 'music', 'renders', file)}`)
	console.log(`${seconds} s clip in ${((performance.now() - started) / 1000).toFixed(1)} s`)
}

if (!isMainThread && workerData?.clip) {
	try {
		const part = await renderPart(workerData.clip)
		parentPort.postMessage(
			part,
			[...part.own.values(), ...part.played.values()].flat().map((channel) => channel.buffer),
		)
	} catch (error) {
		parentPort.postMessage({ failed: error instanceof ScoreError ? error.message : `${workerData.clip.part}: ${error.stack}` })
	}
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	// Piped into head, it still finishes the clip.
	process.stdout.on('error', () => {})
	main(process.argv.slice(2)).catch((error) => {
		console.error(error.message)
		process.exitCode = 1
	})
}
