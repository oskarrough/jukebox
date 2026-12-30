// A short clip from one sound idea, in a private copy of the models. See docs/sounds.md, “A clip from one idea”.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { measure, wav } from './render.js'

const RATE = 44100
const QUIET = 0.01
const root = fileURLToPath(new URL('..', import.meta.url))

const START = `// Each part runs on its own core with its own copy of the models, and sees the whole clip's clock.
export const seconds = 10
// What the listener hears change, and when. These become the timestamps.
export const marks = [[0, 'start']]

const score = \`tempo 100
voice lead marimba
pattern A
lead | C4--- E4--- G4--- C5--- |
loop A\`

export const parts = {
	// song(score, voice?) plays a score through the jukebox: every instrument, with its room, uncompressed.
	async band({ song, add }) {
		add(await song(score), 0, 0.5)
	},
	// notes(score, voice?) is the same score as [{ t, d, f, vel, voice }], to play on a model of your own.
	// call(name, ...args) runs any @export in dsp/. An array goes in as a slice and comes back filled.
	// add(samples, at, gain = 1, pan = 0) places mono samples or [left, right].
	// lead({ notes, call, add, rate }) {
	// 	for (const { t, f, vel } of notes(score, 'lead')) {
	// 		const out = new Float32Array(rate * 2)
	// 		call('dsp_marimba_note', out, rate, f, vel, 1)
	// 		add(out, t)
	// 	}
	// },
}
`

// Blood drops an export nothing calls. Write a function that calls every one dsp_root misses.
export function keepExports(sources) {
	const lines = []
	const kept = sources.join('\n').match(/@export\("dsp_root"\)[\s\S]*/)?.[0] ?? ''
	for (const source of sources)
		for (const [, , name, params] of source.matchAll(/@export\("(\w+)"\)\s*pub fn (\w+)\(([^)]*)\)/g)) {
			if (name === 'root' || kept.includes(`${name}(`)) continue
			const args = params
				.split(',')
				.map((param) => param.trim())
				.filter(Boolean)
				.map((param) => {
					const [, mut, type] = param.match(/^(mut )?\w+:\s*(.+)$/) ?? []
					const slice = type?.match(/^\[(f32|f64)\]$/)?.[1]
					if (slice) {
						const id = `s${lines.length}`
						lines.push(`    let ${id}: [${slice}; 4] = [0.0${slice}; 4]`)
						return `${mut ? 'mut ' : ''}${id}`
					}
					if (/^f(32|64)$/.test(type)) return `0.0${type}`
					if (/^[ui](32|64)$/.test(type)) return `0${type}`
					throw new Error(`${name}: an export takes numbers and [f32] or [f64] slices, not “${param}”`)
				})
			lines.push(`    ${source.includes(`fn ${name}(${params}) ->`) ? 'let _ = ' : ''}${name}(${args.join(', ')})`)
		}
	return `/// Written by scripts/clip.js.\nnamespace jukebox.dsp\n\npub fn keep_clip_exports() {\n${lines.join('\n')}\n}\n`
}

// One gain for the whole clip, so a part or a section is never quietly levelled against another.
export function mixdown(parts, frames) {
	const mix = [new Float32Array(frames), new Float32Array(frames)]
	for (const part of parts) for (const c of [0, 1]) for (let i = 0; i < frames; i++) mix[c][i] += part[c][i]
	const { peak } = measure(mix)
	if (!peak) throw new Error('The clip is silent')
	const gain = 10 ** (-1 / 20) / peak
	const fade = Math.min(frames, 0.03 * RATE)
	for (const channel of mix) for (let i = 0; i < frames; i++) channel[i] *= gain * Math.min(1, (frames - 1 - i) / fade)
	return { mix, gain }
}

async function renderPart({ folder, part, seconds }) {
	const load = (file) => import(pathToFileURL(join(folder, file)))
	const [{ parts }, { DSP_WASM_B64 }, { compile }, { render }] = await Promise.all(
		['clip.js', 'src/dsp-wasm.js', 'src/score.js', 'scripts/render.js'].map(load),
	)
	const { exports: e } = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')))
	e.__wasm_call_ctors?.()
	const frames = Math.round(seconds * RATE)
	const out = [new Float32Array(frames), new Float32Array(frames)]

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
	function read(score, voice) {
		const song = compile(score)
		if (song.errors.length) throw new Error(song.errors.map(({ line, msg }) => `Score line ${line}: ${msg}`).join('\n'))
		const index = voice == null ? null : song.voices.findIndex(({ name }) => name === voice)
		if (index === -1) throw new Error(`No voice called ${voice}`)
		return { song, index }
	}
	function notes(score, voice) {
		const { song, index } = read(score, voice)
		const list = []
		const take = ({ events }, from) => {
			for (const { t, d, m, vel, v } of events)
				if (from + t < seconds && (index == null || v === index))
					for (const pitch of m?.length ? m : [null])
						list.push({ t: from + t, d, f: pitch == null ? null : 440 * 2 ** ((pitch - 69) / 12), vel, voice: song.voices[v].name })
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
		return channels.map((channel) => channel.map((x) => x / QUIET))
	}
	function add(samples, at = 0, gain = 1, pan = 0) {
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
	return out
}

function create(folder) {
	mkdirSync(join(folder, 'tmp'), { recursive: true })
	// A commit, not the checkout: others may be halfway through changing it.
	const copy = execFileSync('git', ['archive', 'HEAD', 'dsp', 'src', 'scripts', 'package.json'], { cwd: root, maxBuffer: 2 ** 28 })
	execFileSync('tar', ['x', '-C', folder], { input: copy })
	symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
	const file = join(folder, 'dsp', 'exports.blood')
	const guard = 'if flag == 0x4a42_4453u32 {\n'
	const source = readFileSync(file, 'utf8')
	if (!source.includes(guard)) throw new Error('dsp_root has changed: scripts/clip.js can’t find where to keep new exports')
	writeFileSync(file, source.replace(guard, `${guard}        keep_clip_exports()\n`))
	writeFileSync(join(folder, 'clip.js'), START)
}

function build(folder) {
	const dsp = join(folder, 'dsp')
	const files = readdirSync(dsp).filter((name) => name.endsWith('.blood') && name !== 'clip-exports.blood')
	const built = statSync(join(folder, 'src', 'dsp-wasm.js')).mtimeMs
	const keep = join(dsp, 'clip-exports.blood')
	if (existsSync(keep) && files.every((name) => statSync(join(dsp, name)).mtimeMs < built)) return
	writeFileSync(keep, keepExports(files.map((name) => readFileSync(join(dsp, name), 'utf8'))))
	const env = { ...process.env, TMPDIR: join(folder, 'tmp'), BLOOD_DB: join(folder, 'tmp', 'blood') }
	execFileSync('node', [join(folder, 'scripts', 'build-dsp.js')], { env, stdio: 'inherit' })
}

function address() {
	if (process.env.JUKEBOX_URL) return process.env.JUKEBOX_URL
	try {
		const { Self } = JSON.parse(execFileSync('tailscale', ['status', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] }))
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
	build(folder)
	const { seconds, marks = [[0, name]], parts } = await import(pathToFileURL(join(folder, 'clip.js')))
	const names = Object.keys(parts)
	const stems = await Promise.all(
		names.map(
			(part) =>
				new Promise((done, fail) => {
					const worker = new Worker(new URL(import.meta.url), { workerData: { clip: { folder, part, seconds } } })
					worker.once('message', done)
					worker.once('error', (error) => fail(new Error(`${part}: ${error.stack}`)))
				}),
		),
	)
	const { mix, gain } = mixdown(stems, Math.round(seconds * RATE))
	const file = `${name}.wav`
	const bytes = wav(mix)
	mkdirSync(join(root, 'music', 'renders'), { recursive: true })
	writeFileSync(join(root, 'music', 'renders', file), bytes)

	const db = (value) => (value ? (20 * Math.log10(value)).toFixed(1) : '.')
	console.log(`One gain of ${db(gain)} dB puts the peak at -1 dBFS. Peak / RMS of the clip, then each part's RMS in it, in dBFS:`)
	marks.forEach(([at, label], i) => {
		const span = [at * RATE, (marks[i + 1]?.[0] ?? seconds) * RATE]
		const whole = measure(mix, ...span)
		const each = names.map((part, p) => `${part} ${db(gain * measure(stems[p], ...span).rms)}`)
		console.log(`  0:${at.toFixed(1).padStart(4, '0')} ${label}: ${db(whole.peak)} / ${db(whole.rms)}; ${each.join(', ')}`)
	})
	const link = `${address()}/music/renders/${file}`
	const served = await fetch(link, { signal: AbortSignal.timeout(8000) })
		.then(async (response) => response.ok && bytes.equals(Buffer.from(await response.arrayBuffer())))
		.catch(() => false)
	console.log(
		served ? `Link plays this take: ${link}` : `Not served at ${link}: is the dev server running? Set JUKEBOX_URL if it's elsewhere.`,
	)
	console.log(`${seconds} s clip in ${((performance.now() - started) / 1000).toFixed(1)} s`)
}

if (!isMainThread && workerData?.clip) {
	const out = await renderPart(workerData.clip)
	parentPort.postMessage(
		out,
		out.map((channel) => channel.buffer),
	)
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		console.error(error.message)
		process.exitCode = 1
	})
}
