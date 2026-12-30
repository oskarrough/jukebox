// Unified host bridge for Blood-compiled physical instruments (src/dsp.wasm).
// Adding a new physical instrument: add its WASM export in dsp/exports.blood,
// register it in PHYSICAL (melodic) or PHYSICAL_DRUMS below, and wire it into
// src/synth.js and src/instruments.js.
import { RingingDrum } from './hat.js'
import { addUp, dropKey, dropsOf, hitKey, hitOf } from './roof.js'
import { shapes } from './amp.js'
import { STROKES, handNotes } from './guitar-hand.js'

export const DSP_WASM_URL = new URL('./dsp.wasm', import.meta.url)

// Byte cap for cached physical AudioBuffers so long songs don't exhaust memory on phones.
const MAX_CACHE_BYTES = 48 * 1024 * 1024
// Seconds of upcoming notes kept warm in the background worker ahead of the playhead.
const LOOKAHEAD_SEC = 12
const SCAN_INTERVAL = 0.25
const WORKER_IDLE_MS = 5000
// Landings of one snare stroke. They share its wire collisions, and a hand takes the next each time.
const SNARE_TAKES = 7
const MAX_NOTE_SEC = 18
const MOTOR_STEPS = 12

let wasmBytes = null
let drumModule = null
let modulePromise = null
let wasmExports = null
let wasmReady = null
let seedCounter = 1

function readLocalWasm() {
	const fs = typeof process !== 'undefined' ? process.getBuiltinModule?.('node:fs') : null
	if (!fs) return null
	return new Uint8Array(fs.readFileSync(DSP_WASM_URL))
}

function getBytes() {
	if (wasmBytes) return wasmBytes
	const local = readLocalWasm()
	if (local) return (wasmBytes = local)
	// Synchronous fallback for workers that call renderPhysical() without awaiting ensureDspReady(),
	// or a cold synchronous note played before ensureReady() settles.
	const xhr = new XMLHttpRequest()
	xhr.open('GET', DSP_WASM_URL, false)
	if (typeof document === 'undefined') {
		xhr.responseType = 'arraybuffer'
		xhr.send()
		if (xhr.status && (xhr.status < 200 || xhr.status >= 300)) throw new Error(`Failed to load DSP WASM (${xhr.status})`)
		return (wasmBytes = new Uint8Array(xhr.response))
	}
	xhr.overrideMimeType('text/plain; charset=x-user-defined')
	xhr.send()
	if (xhr.status && (xhr.status < 200 || xhr.status >= 300)) throw new Error(`Failed to load DSP WASM (${xhr.status})`)
	const text = xhr.responseText
	const out = new Uint8Array(text.length)
	for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff
	return (wasmBytes = out)
}

function initExports(instance) {
	if (wasmExports) return wasmExports
	const e = instance.exports
	if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors()
	wasmExports = e
	return e
}

async function compileWasm() {
	if (drumModule) return drumModule
	if (wasmBytes) return (drumModule = await WebAssembly.compile(wasmBytes))
	const local = readLocalWasm()
	if (local) {
		wasmBytes = local
		return (drumModule = await WebAssembly.compile(local))
	}
	const res = await fetch(DSP_WASM_URL)
	if (!res.ok) throw new Error(`Failed to load DSP WASM (${res.status})`)
	if (WebAssembly.compileStreaming && res.headers.get('content-type')?.includes('wasm')) {
		try {
			return (drumModule = await WebAssembly.compileStreaming(res.clone()))
		} catch {
			// Fall back to arrayBuffer compilation when streaming fails (e.g. proxy headers).
		}
	}
	const bytes = new Uint8Array(await res.arrayBuffer())
	return (drumModule = await WebAssembly.compile(bytes))
}

export function ensureModule() {
	if (drumModule) return Promise.resolve(drumModule)
	if (!modulePromise) {
		modulePromise = compileWasm().catch((err) => {
			modulePromise = null
			throw err
		})
	}
	return modulePromise
}

// Lazily start async compilation when a physical instrument is first warmed or used,
// avoiding any startup cost for songs that only use native Web Audio voices.
function ensureReady() {
	if (wasmExports) return Promise.resolve(wasmExports)
	if (!wasmReady) {
		wasmReady = ensureModule()
			.then((mod) => WebAssembly.instantiate(mod, {}))
			.then((instance) => initExports(instance))
			.catch(() => {
				wasmReady = null
				return null
			})
	}
	return wasmReady
}

export const ensureDspReady = ensureReady

function getWasm() {
	if (wasmExports) return wasmExports
	const mod = (drumModule ??= new WebAssembly.Module(getBytes()))
	return initExports(new WebAssembly.Instance(mod, {}))
}

const quant = (x, step) => Math.round(x / step)

// A breath on trumpet, sax or bass clarinet (or a bow stroke on cello), as one rise
// and one fall in seconds into the sounding note: [riseFrom, riseTo, fallFrom, fallTo],
// or null for a note with no < or >. The first < is the rise and the first > after
// it the fall; <> peaks halfway through its span.
function trumpetBreath(breath, d) {
	let rise = null
	let fall = null
	for (const s of breath || []) {
		if (s.at >= d || fall) break
		const end = Math.min(s.at + s.d, d)
		const mid = s.shape === '<>' ? (s.at + end) / 2 : null
		if (s.shape?.startsWith('<') && !rise) rise = [s.at, mid ?? end]
		if (s.shape?.endsWith('>')) fall = [mid ?? s.at, end]
	}
	return rise || fall ? [...(rise || [0, 0]), ...(fall || [0, 0])] : null
}

// When a trumpet's vibrato changes: [seconds into the note, 0 its usual faint one, 1 none, 2 singing], end to end.
// Empty for a note with no :vib or :novib.
function trumpetVibrato(breath, d) {
	const turns = []
	let now = 0
	for (const s of breath || []) {
		const next = s.vib === 'vib' ? 2 : s.vib === 'novib' ? 1 : 0
		if (s.at >= d || next === now) continue
		turns.push(s.at, next)
		now = next
	}
	return turns
}

function singleReed(name) {
	return {
		key(sr, f, d, v, p) {
			const from = p.from || 0
			return [
				name,
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.02),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.att || 0.042, 0.01),
				quant(p.rel || 0.11, 0.02),
				...(trumpetBreath(p.breath, d) || []).map((x) => quant(x, 0.02)),
			].join(':')
		},
		tail(f, p) {
			return Math.min(1.5, Math.max(0.15, (p.rel || 0.11) * 2.2))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return (
				e[`dsp_${name}_note`](
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.att || 0.042,
					p.rel || 0.11,
					seed,
					// a negative rise start is a note with no < or >, tongued as it always was
					...(trumpetBreath(p.breath, dur) || [-1, 0, 0, 0]),
				) >>> 0
			)
		},
	}
}

// Strings that meet in an amp aren't turned down for being in a chord: it has to feel the whole strum.
const AMPED = new Set(['eguitar', 'cleanguitar'])

const PHYSICAL = {
	cello: {
		key(sr, f, d, v, p) {
			const from = p.from || 0
			return [
				'cello',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.02),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.att || 0.065, 0.01),
				quant(p.rel || 0.22, 0.02),
				...(trumpetBreath(p.breath, d) || []).map((x) => quant(x, 0.02)),
			].join(':')
		},
		tail(f, p) {
			return Math.min(2.6, Math.max(0.32, (p.rel || 0.22) * 2.4))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			// a negative rise start is a note with no < or >, bowed as it always was
			const [riseFrom, riseTo, fallFrom, fallTo] = trumpetBreath(p.breath, dur) || [-1, 0, 0, 0]
			return (
				e.dsp_cello_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.att || 0.065,
					p.rel || 0.22,
					seed,
					riseFrom,
					riseTo,
					fallFrom,
					fallTo,
				) >>> 0
			)
		},
	},
	piano: {
		key(sr, f, d, v, p) {
			return [
				'piano',
				Math.round(sr),
				quant(f, 0.25),
				quant(d, 0.03),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0, 0.02),
			].join(':')
		},
		tail(f, p) {
			if (f > 1320) return Math.min(3.2, Math.max(0.5, 4.6 * (130.81 / f) ** 0.55 * 1.4))
			const rel = p.rel || 0.26
			return Math.min(3.2, Math.max(0.24, rel * 2.8))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return e.dsp_piano_note(ptr, maxFrames, sr, f, dur, v, p.bright || 1, p.rel || 0, seed) >>> 0
		},
	},
	marimba: {
		key(sr, f, d, v, p) {
			// Nothing damps the bar at key-up. Short and long notes share one strike.
			return ['marimba', Math.round(sr), f, v, p.bright || 1].join(':')
		},
		tail() {
			return 3
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p) {
			return e.dsp_marimba_note(ptr, maxFrames, sr, f, v, p.bright || 1) >>> 0
		},
	},
	rhodes: {
		key(sr, f, d, v, p) {
			return [
				'rhodes',
				sr,
				f,
				p.from || 0,
				p.from ? p.glide || 0.07 : 0,
				quant(d, 0.01),
				quant(v, 0.01),
				p.bright || 1,
				p.rel || 0.12,
			].join(':')
		},
		tail(f, p) {
			return Math.min(3, p.rel || 0.12) + 0.63
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p) {
			return e.dsp_rhodes_note(ptr, maxFrames, sr, f, p.from || 0, p.glide || 0.07, dur, v, p.bright || 1, p.rel || 0.12) >>> 0
		},
	},
	upright: {
		variants: 3,
		key(sr, f, d, v, p) {
			const from = p.from || 0
			return [
				'upright',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.03),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0.14, 0.02),
				p.spot == null ? '' : quant(p.spot, 0.05),
			].join(':')
		},
		tail(f, p) {
			return Math.min(1.8, Math.max(0.18, (p.rel || 0.14) * 2.4))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			// a negative spot is a note with no spot=, plucked where it always was
			return (
				e.dsp_upright_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.rel || 0.14,
					seed,
					p.spot ?? -1,
				) >>> 0
			)
		},
	},
	guitar: {
		key(sr, f, d, v, p) {
			// A string under a flamenco hand, from guitar-hand.js.
			if (p.hand) {
				const { open, stroke, mute, take, ligado, low } = p.hand
				return [
					low ? 'hand-low' : 'hand',
					Math.round(sr),
					quant(f, 0.25),
					quant(d, 0.02),
					quant(v, 0.05),
					quant(p.bright || 1, 0.05),
					open,
					stroke,
					mute,
					take,
					...(ligado ?? []),
				].join(':')
			}
			const from = p.from || 0
			return [
				p.low ? 'guitar-low' : 'guitar',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.03),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0.24, 0.02),
			].join(':')
		},
		tail(f, p) {
			return p.hand ? 0.18 : Math.min(2.4, Math.max(0.24, (p.rel || 0.24) * 2.5))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			if (p.hand) {
				const { open, stroke, mute, take, ligado, low } = p.hand
				const hz = (m) => 440 * 2 ** ((m - 69) / 12)
				const args = [sr, f, dur, v, p.bright || 1, finger(take), hz(open), STROKES.indexOf(stroke)]
				if (ligado) {
					const moves = ligado.flatMap(([at, m, vel]) => [at, hz(m), vel])
					const list = e.blood_alloc(moves.length * 4, 16) >>> 0
					if (!list) throw new Error('guitar wasm allocation failed')
					new Float32Array(e.memory.buffer, list, moves.length).set(moves)
					try {
						return e.dsp_guitar_ligado(ptr, maxFrames, ...args, low ? 1 : 0, list, moves.length) >>> 0
					} finally {
						e.blood_free(list, moves.length * 4)
					}
				}
				args.push(mute ? 1 : 0, low ? 1 : 0)
				return e.dsp_guitar_stroke(ptr, maxFrames, ...args) >>> 0
			}
			return (
				e.dsp_guitar_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.rel || 0.24,
					seed,
					p.low ? 1 : 0,
				) >>> 0
			)
		},
	},
	eguitar: {
		variants: 3,
		key(sr, f, d, v, p) {
			const from = p.from || 0
			return [
				'eguitar',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.01),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0.03, 0.01),
				p.palm ? 1 : 0,
			].join(':')
		},
		tail(f, p) {
			return (p.rel || 0.03) * 7 + 0.02
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return (
				e.dsp_eguitar_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.rel || 0.03,
					p.palm ? 1 : 0,
					seed,
				) >>> 0
			)
		},
	},
	cleanguitar: {
		variants: 3,
		key(sr, f, d, v, p) {
			const from = p.from || 0
			return [
				'cleanguitar',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.01),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0.015, 0.005),
				p.hand?.open ?? 0,
				p.hand?.mute ? 1 : 0,
			].join(':')
		},
		tail(f, p) {
			return (p.rel || 0.015) * 7 + 0.02
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return (
				e.dsp_clean_guitar_note(
					ptr,
					maxFrames,
					sr,
					f,
					p.from || 0,
					p.glide || 0.07,
					dur,
					v,
					p.bright || 1,
					p.rel || 0.015,
					// The string the hand chose; without one, the highest that reaches the note.
					p.hand ? 440 * 2 ** ((p.hand.open - 69) / 12) : 0,
					p.hand?.mute ? 1 : 0,
					seed,
				) >>> 0
			)
		},
	},
	trumpet: {
		key(sr, f, d, v, p) {
			const from = p.from || 0
			const vibrato = trumpetVibrato(p.breath, d)
			return [
				'trumpet',
				Math.round(sr),
				quant(f, 0.25),
				from ? quant(from, 0.5) : 0,
				from ? quant(p.glide || 0.07, 0.01) : 0,
				quant(d, 0.02),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.att || 0.028, 0.01),
				quant(p.rel || 0.1, 0.02),
				...(trumpetBreath(p.breath, d) || []).map((x) => quant(x, 0.02)),
				...(p.scoop ? ['scoop'] : []),
				...(vibrato.length ? ['vib', ...vibrato.map((x) => quant(x, 0.02))] : []),
			].join(':')
		},
		tail(f, p) {
			return Math.min(1.5, Math.max(0.14, (p.rel || 0.1) * 2.2))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			// a negative rise start is a note with no breath marks, played as it always was
			const [riseFrom, riseTo, fallFrom, fallTo] = trumpetBreath(p.breath, dur) || [-1, 0, 0, 0]
			const vibrato = trumpetVibrato(p.breath, dur)
			const list = vibrato.length ? e.blood_alloc(vibrato.length * 4, 16) >>> 0 : ptr
			if (!list) throw new Error('trumpet wasm allocation failed')
			if (vibrato.length) new Float32Array(e.memory.buffer, list, vibrato.length).set(vibrato)
			try {
				return (
					e.dsp_trumpet_note(
						ptr,
						maxFrames,
						sr,
						f,
						p.from || 0,
						p.glide || 0.07,
						dur,
						v,
						p.bright || 1,
						p.att || 0.028,
						p.rel || 0.1,
						seed,
						riseFrom,
						riseTo,
						fallFrom,
						fallTo,
						p.scoop ? 1 : 0,
						list,
						vibrato.length,
					) >>> 0
				)
			} finally {
				if (vibrato.length) e.blood_free(list, vibrato.length * 4)
			}
		},
	},
	drip: {
		key(sr, f, d, v) {
			return ['drip', Math.round(sr), quant(f, 0.25), quant(v, 0.05)].join(':')
		},
		tail() {
			return 1.2
		},
		render(e, ptr, maxFrames, sr, f, dur, v) {
			return e.dsp_drip_note(ptr, maxFrames, sr, f, v) >>> 0
		},
	},
	sax: singleReed('sax'),
	bassclarinet: singleReed('bassclarinet'),
	vibes: {
		key(sr, f, d, v, p) {
			return [
				'vibes',
				Math.round(sr),
				quant(f, 0.25),
				quant(d, 0.03),
				quant(v, 0.05),
				quant(p.bright || 1, 0.05),
				quant(p.rel || 0.45, 0.03),
				p.motor == null ? '' : `${quant(p.motor, 0.05)}@${quant(p.disc || 0, 1 / MOTOR_STEPS)}`,
			].join(':')
		},
		tail(f, p) {
			return Math.min(3.0, Math.max(0.4, (p.rel || 0.45) * 2.8))
		},
		// With motor= the discs turn on one shaft whether or not a bar sounds, so where they stand at an
		// attack comes from when it falls: `disc` in half-turns, 0 the tube open. Snapped to a few angles
		// so notes struck together share one render and a repeated figure finds its notes cached.
		at(p, t) {
			if (p.motor == null) return p
			const turn = p.motor * t
			return { ...p, disc: (Math.round((turn - Math.floor(turn)) * MOTOR_STEPS) % MOTOR_STEPS) / MOTOR_STEPS }
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return e.dsp_vibes_note(ptr, maxFrames, sr, f, dur, v, p.bright || 1, p.rel || 0.45, seed, p.motor ?? -1, p.disc || 0) >>> 0
		},
	},
}

const PHYSICAL_DRUMS = {
	brush: {
		taps: 5,
		dur: 0.38,
		render(e, ptr, maxFrames, sr, d, v, seed) {
			return e.dsp_brush(ptr, maxFrames, sr, v, d, seed) >>> 0
		},
	},
	akick: { kind: 0, dur: 0.58 },
	golpe: {
		taps: 5,
		dur: 0.42,
		render(e, ptr, maxFrames, sr, d, v, seed) {
			return e.dsp_golpe(ptr, maxFrames, sr, v, seed) >>> 0
		},
		// What the strings ringing at the time add to it: [pitch in Hz, seconds until a hand stops it] for each.
		shaken(e, ptr, maxFrames, sr, v, strings) {
			const list = e.blood_alloc(strings.length * 8, 16) >>> 0
			if (!list) throw new Error('golpe wasm allocation failed')
			new Float32Array(e.memory.buffer, list, strings.length * 2).set(strings.flat())
			try {
				return e.dsp_golpe_shaken(ptr, maxFrames, sr, v, finger(0), list, strings.length * 2) >>> 0
			} finally {
				e.blood_free(list, strings.length * 8)
			}
		},
	},
	asnare: { kind: 1, dur: 0.45 },
	atom: { kind: 2, dur: 0.72 },
}

// One ringing instrument per channel, not per instrument name or AudioContext. Jam gives every seat
// its own output. No rendered-hit cache: the same hit on a moving surface isn't the same sound.
export const isHat = (name) => name === 'hat' || name === 'ohat'
export const isRingingDrum = (name) => isHat(name) || name === 'ride' || name === 'conga' || name === 'crash'
const live = { hat: new WeakMap(), ride: new WeakMap(), conga: new WeakMap(), crash: new WeakMap() }
const worklets = new WeakMap()
const offline = new WeakMap()
const seeds = { hat: 981273, ride: 736871, conga: 78871, crash: 27119 } // the landings from the auditions

// Only --voices opts in. A mix and its solo can share one complete, unprocessed
// performance, not hits or a running cymbal. The caller owns the take for this render.
const offlineTakes = new WeakMap()
export function shareOfflineHat(input, take) {
	offlineTakes.set(input, take)
}

function renderOfflineRingingDrum(ctx, dest, kind, events) {
	const take = offlineTakes.get(dest)
	offlineTakes.delete(dest)
	// Compare every gesture before queue() links the events together. Bound the key as well as the audio.
	const key = take && events.length <= 8192 ? JSON.stringify([ctx.sampleRate, ctx.length, events]) : null
	const hat = new RingingDrum(drumModule, ctx.sampleRate, seeds[kind], kind)
	try {
		for (const e of events) hat.queue(e)
		const start = hat.next.frame
		const end = Math.min(
			ctx.length,
			events.reduce((n, e) => Math.max(n, e.frame + e.tail), 0),
		)
		if (end > start) {
			const source = ctx.createBufferSource()
			const buffer = ctx.createBuffer(1, end - start, ctx.sampleRate)
			let samples = key && take.get(key)
			if (samples) take.clear() // solo consumes the mix’s copy
			else {
				samples = new Float32Array(end - start)
				hat.read(samples, start)
				if (key && !take.size && samples.byteLength + 2 * key.length <= 32 * 1024 * 1024) take.set(key, samples)
			}
			buffer.copyToChannel(samples, 0)
			source.buffer = buffer
			source.connect(dest)
			source.start(start / ctx.sampleRate)
		}
	} finally {
		hat.free()
	}
}

// OfflineAudioContext has no before-render event. suspend(0) registers asynchronously
// in Node and can miss the whole render. Flush the complete gesture list at the one
// synchronous boundary, restoring this context's method before the native render.
function offlineRingingDrum(ctx, out, kind, event) {
	let tracks = offline.get(ctx)
	if (!tracks) {
		tracks = { hat: new Map(), ride: new Map(), conga: new Map(), crash: new Map() }
		offline.set(ctx, tracks)
		const start = ctx.startRendering
		const own = Object.hasOwn(ctx, 'startRendering')
		ctx.startRendering = async () => {
			if (own) ctx.startRendering = start
			else delete ctx.startRendering
			offline.delete(ctx)
			for (const [name, outputs] of Object.entries(tracks))
				for (const [dest, events] of outputs) renderOfflineRingingDrum(ctx, dest, name, events)
			return start.call(ctx)
		}
	}
	if (!tracks[kind].has(out)) tracks[kind].set(out, [])
	tracks[kind].get(out).push(event)
}

let warned = false
function liveRingingDrum(ctx, out, kind) {
	if (!ctx.audioWorklet) {
		if (!warned)
			console.warn('Hi-hats, ride, crash and conga are silent here: browsers only play them live on an https address or localhost')
		warned = true
		return () => {}
	}
	if (!worklets.has(ctx)) worklets.set(ctx, ctx.audioWorklet.addModule(new URL('./hat.js', import.meta.url)))
	const loaded = Promise.all([worklets.get(ctx), ensureModule()]).then(([, module]) => {
		const node = new AudioWorkletNode(ctx, 'jukebox-hat', {
			numberOfInputs: 0,
			outputChannelCount: [1],
			processorOptions: { module, seed: seeds[kind], kind },
		})
		node.connect(out)
		return node
	})
	return (event) =>
		loaded.then((node) => {
			node.port.postMessage(event)
			if (!event) node.disconnect()
		})
}

function warmRingingDrums(ctx, song) {
	if (!ctx?.audioWorklet || ctx.startRendering) return
	if (!song.voices.some((v) => isRingingDrum(v.inst))) return
	ensureModule().catch(() => {})
	if (!worklets.has(ctx)) worklets.set(ctx, ctx.audioWorklet.addModule(new URL('./hat.js', import.meta.url)))
}

export function strikeHat(ctx, out, time, vel, hat = 'closed', pressure = 1) {
	const grip = Number.isFinite(pressure) ? Math.min(2.5, Math.max(0.15, pressure)) : 1
	const tail = Math.round(ctx.sampleRate * (hat === 'open' ? 4 : Math.min(4, 0.65 / grip)))
	const event = { frame: Math.max(0, Math.round(time * ctx.sampleRate)), vel, hat, pressure: grip, tail }
	sendRingingDrum(ctx, out, time, 'hat', event)
}

export function strikeRide(ctx, out, time, vel, zone) {
	sendRingingDrum(ctx, out, time, 'ride', {
		frame: Math.max(0, Math.round(time * ctx.sampleRate)),
		vel,
		spot: zone === 'bell' ? 0.16 : 0.67,
		tail: Math.round(4 * ctx.sampleRate),
	})
}

export function strikeCrash(ctx, out, time, vel) {
	sendRingingDrum(ctx, out, time, 'crash', {
		frame: Math.max(0, Math.round(time * ctx.sampleRate)),
		vel,
		spot: 0.9,
		tail: Math.round(9 * ctx.sampleRate),
	})
}

export function strikeConga(ctx, out, time, vel) {
	sendRingingDrum(ctx, out, time, 'conga', {
		frame: Math.max(0, Math.round(time * ctx.sampleRate)),
		vel,
		slap: vel > 0.95 ? 1 : 0,
		tail: Math.round(2 * ctx.sampleRate),
	})
}

function sendRingingDrum(ctx, out, time, kind, event) {
	if (ctx.startRendering) {
		drumModule ??= new WebAssembly.Module(getBytes())
		return offlineRingingDrum(ctx, out, kind, event)
	}
	if (!ctx.audioWorklet) {
		if (!warned)
			console.warn('Hi-hats, ride, crash and conga are silent here: browsers only play them live on an https address or localhost')
		warned = true
		return
	}
	const pairs = live[kind]
	let pair = pairs.get(out)
	if (!pair) {
		pair = { send: liveRingingDrum(ctx, out, kind), end: 0 }
		pairs.set(out, pair)
		// Jam seats can disappear without a stop message. Drop the silent node, but
		// never stop the players still on this clock just because the page suspended.
		function retire() {
			const left = pair.end - ctx.currentTime
			if (left > 0 && ctx.state !== 'closed') return setTimeout(retire, Math.max(1000, 1000 * left))
			pairs.delete(out)
			pair.send(null)
		}
		setTimeout(retire, 5000)
	}
	pair.end = Math.max(pair.end, time + Math.max(5, event.tail / ctx.sampleRate + 1))
	pair.send(event)
}

export const isPhysical = (name) =>
	name === 'roof' || isRingingDrum(name) || Object.hasOwn(PHYSICAL, name) || Object.hasOwn(PHYSICAL_DRUMS, name)

function bufBytes(buf) {
	if (buf.roll) {
		let bytes = buf.roll.byteLength
		const cut = buf.roll.byteLength / SNARE_TAKES
		for (const c of buf.cuts) if (c) bytes += cut
		return bytes
	}
	return buf.length * (buf.numberOfChannels || 1) * 4
}

function isPinned(S, key) {
	if (!S.dspPins) return false
	for (const owner of S.dspPins) if (owner.pins?.has(key)) return true
	return false
}

function evict(S, keepKey) {
	for (const old of S.dsp.keys()) {
		if (S.dspBytes <= MAX_CACHE_BYTES) return
		if (old === keepKey || isPinned(S, old)) continue
		S.dspBytes -= bufBytes(S.dsp.get(old))
		S.dsp.delete(old)
	}
	for (const old of S.dsp.keys()) {
		if (S.dspBytes <= MAX_CACHE_BYTES) return
		if (old === keepKey) continue
		S.dspBytes -= bufBytes(S.dsp.get(old))
		S.dsp.delete(old)
	}
}

function cachePut(S, key, buf) {
	if (!S.dsp) S.dsp = new Map()
	if (S.dsp.has(key)) {
		S.dspBytes -= bufBytes(S.dsp.get(key))
		S.dsp.delete(key)
	}
	S.dsp.set(key, buf)
	S.dspBytes = (S.dspBytes || 0) + bufBytes(buf)
	if (S.dspBytes > MAX_CACHE_BYTES) evict(S, key)
}

const dropCache = new Map()
function cachedDrop(sr, drop) {
	const key = dropKey(sr, drop)
	let samples = dropCache.get(key)
	if (!samples) {
		samples = renderDrop(sr, drop)
		dropCache.set(key, samples)
		if (dropCache.size > 64) dropCache.delete(dropCache.keys().next().value)
	}
	return samples
}

// One note as bare samples, with no AudioContext: a worker can call this off the main thread.
// Blocks while it renders (tens of ms for a long guitar note).
export function renderPhysical(name, sr, f, d, v, p = {}, fixedSeed = 0) {
	if (name === 'roof') {
		const ears = finish(addUp(sr, p.hit, (drop) => cachedDrop(sr, drop)))
		return { ears, buffer: ears[0].buffer }
	}
	if (name === 'howl') return finish(howl(sr, f, d, v, p))
	const spec = PHYSICAL[name]
	const drum = PHYSICAL_DRUMS[name]
	const e = getWasm()
	const seconds = p.strings ? shakenFor(p.strings) : drum ? drum.dur + (drum.render ? Math.min(d, MAX_NOTE_SEC) : 0) : d + spec.tail(f, p)
	const maxFrames = Math.ceil((seconds + 0.02) * sr)
	const takes = name === 'asnare' && p.roll ? SNARE_TAKES : 1
	const byteLen = maxFrames * 4 * takes
	const ptr = e.blood_alloc(byteLen, 16) >>> 0
	if (!ptr) throw new Error(`${name} wasm allocation failed`)
	try {
		const seed = fixedSeed >>> 0 || (seedCounter++ * 2654435761) >>> 0 || 1
		let written
		if (p.strings) written = drum.shaken(e, ptr, maxFrames, sr, v, p.strings)
		else if (!drum) written = spec.render(e, ptr, maxFrames, sr, f, d, v, p, seed)
		else if (drum.render) written = drum.render(e, ptr, maxFrames, sr, d, v, seed)
		else if (takes > 1) written = e.dsp_snare_repeats(ptr, maxFrames * takes, sr, v, seed, spotOf(name, p.spot), takes) >>> 0
		else written = e.dsp_drum_hit(ptr, maxFrames, sr, v, drum.kind, seed, spotOf(name, p.spot)) >>> 0
		const len = Math.max(1, Math.min(written, maxFrames))
		const samples = new Float32Array(e.memory.buffer, ptr, len * takes).slice()
		// The opening worker transfers one buffer per note, even for the whole roll.
		return takes === 1 ? samples : { roll: samples, buffer: samples.buffer, seed }
	} finally {
		e.blood_free(ptr, byteLen)
	}
}

// A finger on the guitar's top, where it landed: `x` along the grain, `y` across it, as shares of the top. Quick enough
// (about a millisecond) to render under the finger, so no two knocks are the same.
export const warmKnock = ensureReady
export function renderKnock(sr, { x, y, force }) {
	const e = getWasm()
	const n = Math.ceil(PHYSICAL_DRUMS.golpe.dur * sr)
	const ptr = e.blood_alloc(n * 4, 16) >>> 0
	if (!ptr) throw new Error('golpe wasm allocation failed')
	try {
		const seed = (seedCounter++ * 2654435761) >>> 0 || 1
		const written = e.dsp_golpe_at(ptr, n, sr, force, seed, x, y) >>> 0
		return new Float32Array(e.memory.buffer, ptr, Math.max(1, written)).slice()
	} finally {
		e.blood_free(ptr, n * 4)
	}
}

// One raindrop on the roof, both ears in a row. The roof adds these up into hits.
function renderDrop(sr, { mm, sheet, x, y, s }) {
	const e = getWasm()
	const n = 2 * Math.round(s * sr)
	const ptr = e.blood_alloc(n * 4, 16) >>> 0
	if (!ptr) throw new Error('roof wasm allocation failed')
	try {
		e.dsp_roof_drop(ptr, n, sr, mm, sheet, x, y)
		return new Float32Array(e.memory.buffer, ptr, n).slice()
	} finally {
		e.blood_free(ptr, n * 4)
	}
}

// Deterministic per-slot finger seed so repeated plucks alternate physically without cloning one sample.
const finger = (slot) => (((slot + 1) * 2654435761) ^ 0x517cc1b7) >>> 0 || 1
const duration = (d) => Math.max(0.02, Math.min(MAX_NOTE_SEC - 3.2, d))

// A note may have been played by hand while the worker was rendering it. Keep the one we heard.
export function storePhysical(S, key, samples) {
	if (samples?.ears) return keepRoof(S, key, samples.ears)
	let buf = S.dsp?.get(key)
	if (!buf && samples?.roll) buf = { roll: samples.roll, seed: samples.seed, cuts: [] }
	if (!buf) {
		buf = S.ctx.createBuffer(1, samples.length, S.ctx.sampleRate)
		buf.getChannelData(0).set(samples)
	}
	cachePut(S, key, buf)
	return buf
}

function synthesize(S, name, f, d, v, p) {
	const spec = PHYSICAL[name]
	const sr = S.ctx.sampleRate
	const dur = duration(d)
	const baseKey = spec.key(sr, f, dur, v, p)
	let key = baseKey
	let fixedSeed = 0
	if (spec.variants > 1) {
		if (!S.dspTake) S.dspTake = new Map()
		const idx = S.dspTake.get(baseKey) || 0
		S.dspTake.set(baseKey, (idx + 1) % spec.variants)
		key = `${baseKey}#${idx}`
		fixedSeed = finger(idx)
	}
	return storePhysical(S, key, S.dsp?.has(key) ? null : renderPhysical(name, sr, f, dur, v, p, fixedSeed))
}

// Where a placed hit lands, 0 the centre to 1 by the rim, or -1 for a hit with no `spot`: on the
// snare and tom. Snapped to twentieths so a groove's hits share their renders.
const spotOf = (name, spot) => ((name === 'asnare' || name === 'atom') && spot != null ? quant(spot, 0.05) / 20 : -1)
const sweepOf = (name, event) => (name === 'brush' && event?.sweep ? event.d : 0)
const drumKey = (name, sr, v, spot, sweep) =>
	name === 'brush'
		? `brush:${sr}:${v}:${Math.round(sweep * sr)}`
		: `drum:${name}:${Math.round(sr)}:${quant(v, 0.05)}${spot < 0 ? '' : `:${spot}`}`

// A hand never lands twice in the same place, so every stroke takes the next landing. Keep records the actual
// landing and take, so joining midway or with a different neighbour is exact.
function rollKey(S, sr, v, at, event) {
	const spot = spotOf('asnare', at)
	if (event?.snareSlot === undefined) return drumKey('asnare', sr, v, spot, 0)
	// Keep uses exact velocity, even if a neighbour falls in the same score bucket.
	const key = `snare:${sr}:${spot}:${v}`
	return event.snareSeed && S.dsp?.get(key)?.seed !== event.snareSeed ? `${key}:${event.snareSeed}` : key
}

function snareBuffer(S, hand, t, v, at, event) {
	const sr = S.ctx.sampleRate
	const key = rollKey(S, sr, v, at, event)
	const bank = storePhysical(
		S,
		key,
		S.dsp?.has(key) ? null : renderPhysical('asnare', sr, 0, 0, v, { spot: at, roll: true }, event?.snareSeed),
	)
	S.snareHands ??= new WeakMap()
	const prev = hand && S.snareHands.get(hand)
	const again = prev && t > prev.t
	const saved = event?.snareSlot
	const slot = Number.isInteger(saved) && saved >= 0 && saved < SNARE_TAKES ? saved : again ? (prev.slot + 1) % SNARE_TAKES : 0
	if (hand) S.snareHands.set(hand, { t, slot })
	if (saved === null) {
		event.snareSlot = slot
		event.snareSeed = bank.seed
	}
	// Build an AudioBuffer only for a landing the hand actually reaches.
	if (!bank.cuts[slot]) {
		const n = bank.roll.length / SNARE_TAKES
		const b = S.ctx.createBuffer(1, n, sr)
		b.getChannelData(0).set(bank.roll.subarray(n * slot, n * (slot + 1)))
		bank.cuts[slot] = b
		if (S.dsp?.get(key) === bank) {
			S.dspBytes = (S.dspBytes || 0) + n * 4
			if (S.dspBytes > MAX_CACHE_BYTES) evict(S, key)
		}
	}
	return bank.cuts[slot]
}

function synthesizeDrum(S, name, v, at, event, hand) {
	const sweep = sweepOf(name, event)
	const sr = S.ctx.sampleRate
	let key = drumKey(name, sr, v, spotOf(name, at), sweep)
	let seed = 0
	const taps = !sweep && PHYSICAL_DRUMS[name].taps
	if (taps) {
		// Rotate landings per hand, including across changes in strength.
		S.tapTake ??= new WeakMap()
		// A live tap asks to remember its landing for Keep. Never mark the score:
		// playing a loop again should still move the hand.
		const saved = event?.brushSlot
		const slot = Number.isInteger(saved) && saved >= 0 && saved < taps ? saved : S.tapTake.get(hand) || 0
		if (saved === null) event.brushSlot = slot
		S.tapTake.set(hand, (slot + 1) % taps)
		key += `#${slot}`
		seed = finger(slot)
	}
	return storePhysical(S, key, S.dsp?.has(key) ? null : renderPhysical(name, sr, 0, sweep, v, { spot: at }, seed))
}

// Where the player stands when not leaning in, in metres: too far for the amp to reach the strings.
const AWAY = 3
const HOWL_BLOCK = 128

// An electric guitar chord the player leans into the amp with: `<` walks from AWAY to `near` over its steps, `>` walks back.
// One buffer for the whole chord, because its strings hear each other through the amp and the air (dsp/howl.blood). Still
// only the strings: the amp we hear is the track's own. Pauses every 50 ms of sound, so preparing one never holds up a frame.
function* howl(sr, freqs, dur, vel, { near, drive, bright, rel, glide, from, palm, breath }) {
	const e = getWasm()
	const curves = Object.values(shapes())
	const ptrs = curves.map((curve) => e.blood_alloc(curve.length * 4, 16) >>> 0)
	// Only now: allocating can move the memory.
	curves.forEach((curve, i) => new Float32Array(e.memory.buffer, ptrs[i], curve.length).set(curve))
	const rig = e.dsp_howl_new(sr, drive, bright, ...curves.flatMap((curve, i) => [ptrs[i], curve.length]))
	curves.forEach((curve, i) => e.blood_free(ptrs[i], curve.length * 4))
	const block = e.blood_alloc(HOWL_BLOCK * 4, 16) >>> 0
	try {
		if (!rig || !block) throw new Error('howl wasm allocation failed')
		const out = new Float32Array(Math.ceil((dur + rel * 7 + 0.05) * sr))
		freqs.forEach((f, i) => {
			const slid = i === freqs.length - 1 ? from : 0
			e.dsp_howl_pluck(rig, i, i * 0.004, f, slid, glide, dur, vel, bright, rel, palm ? 1 : 0, finger(0))
		})
		const [riseFrom, riseTo, fallFrom, fallTo] = trumpetBreath(breath, dur)
		const part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / Math.max(0.001, b - a)))
		for (let at = 0, n = 0; at < out.length; at += HOWL_BLOCK, n++) {
			const t = at / sr
			// A chord that opens with > was struck up close.
			const lean = riseTo ? part(t, riseFrom, riseTo) : 1
			const back = fallTo ? part(t, fallFrom, fallTo) : 0
			e.dsp_howl_set(rig, 1, AWAY + (near - AWAY) * lean * (1 - back), at ? 0 : 1)
			e.dsp_howl_process(rig, block, HOWL_BLOCK)
			out.set(new Float32Array(e.memory.buffer, block, Math.min(HOWL_BLOCK, out.length - at)), at)
			if (n % 17 === 16) yield
		}
		return out
	} finally {
		if (rig) e.dsp_howl_free(rig)
		if (block) e.blood_free(block, HOWL_BLOCK * 4)
	}
}

export const leans = (voice, ev) => voice.inst === 'eguitar' && !!ev.breath?.some((s) => /[<>]/.test(s.shape))

// Its key and render arguments, for advance preparation and for playing it.
function howlNote(S, voice, ev, mtof) {
	const p = {
		near: voice.near,
		drive: voice.drive,
		bright: voice.bright,
		rel: voice.rel || 0.03,
		glide: voice.glide || 0.07,
		from: ev.g != null ? mtof(ev.g) : 0,
		palm: !!ev.palm,
		breath: ev.breath.map(({ at, d, shape }) => ({ at, d, shape })),
	}
	const args = ['howl', S.ctx.sampleRate, ev.m.slice(0, 6).map(mtof), duration(ev.d), ev.vel, p]
	return [JSON.stringify(args), args]
}

function* howlAhead(S, key, [, ...args]) {
	storePhysical(S, key, yield* howl(...args))
}

export function playHowl(S, out, t, voice, ev, mtof) {
	const [key, args] = howlNote(S, voice, ev, mtof)
	const src = S.ctx.createBufferSource()
	src.buffer = storePhysical(S, key, S.dsp?.has(key) ? null : renderPhysical(...args))
	if (ev.gone) return pickUp(S, src, out, t, ev.gone)
	src.connect(out)
	src.start(t)
}

// Joins a rendered note `gone` seconds in, faded up over a few milliseconds: the wave is anywhere by then.
function pickUp(S, src, out, t, gone) {
	const level = S.ctx.createGain()
	level.gain.setValueAtTime(0, t)
	level.gain.linearRampToValueAtTime(1, t + 0.02)
	src.connect(level).connect(out)
	src.start(t, gone)
}

export function physicalVoice(name) {
	const at = PHYSICAL[name].at
	return (S, out, t, d, f, v, p) => {
		const buf = synthesize(S, name, f, d, v, at ? at(p, t - (p.gone ?? 0)) : p)
		const src = S.ctx.createBufferSource()
		src.buffer = buf
		if (p.gone) return pickUp(S, src, out, t, p.gone + (p.hand?.skip ?? 0))
		src.connect(out)
		// A ligado joined in the middle starts where the string has got to.
		if (p.hand?.skip) src.start(t, p.hand.skip)
		else src.start(t)
		src.stop(t + buf.duration)
	}
}

// A hit on the roof, a little at a time: its drops, then their sum.
function* roofHit(S, hit) {
	const sr = S.ctx.sampleRate
	for (const drop of dropsOf(hit)) {
		if (dropCache.has(dropKey(sr, drop))) continue
		cachedDrop(sr, drop)
		yield
	}
	return keepRoof(S, hitKey(sr, hit), yield* addUp(sr, hit, (drop) => cachedDrop(sr, drop)))
}

function keepRoof(S, key, ears) {
	let buf = S.dsp?.get(key)
	if (!buf) {
		buf = S.ctx.createBuffer(2, ears[0].length, S.ctx.sampleRate)
		ears.forEach((ear, c) => buf.getChannelData(c).set(ear))
	}
	cachePut(S, key, buf)
	return buf
}

function finish(steps) {
	for (;;) {
		const { done, value } = steps.next()
		if (done) return value
	}
}

// A hit on the roof, or a shower for as long as its step is held.
export function strikeRoof(S, out, t, vel, p, event) {
	const { ctx } = S
	const hit = hitOf(vel, event)
	const key = hitKey(ctx.sampleRate, hit)
	const buf = S.dsp?.has(key) ? storePhysical(S, key, null) : finish(roofHit(S, hit))
	const src = ctx.createBufferSource()
	src.buffer = buf
	if (hit.kind !== 'rain') {
		src.connect(out)
		src.start(t)
		return
	}
	// One shower hands over to the next: this one is still thinning out as that one comes in.
	const level = ctx.createGain()
	const end = t + event.d
	const rel = p?.rel ?? 0.4
	level.gain.setValueAtTime(0, t)
	level.gain.linearRampToValueAtTime(1, t + Math.min(event.d, p?.att ?? 0.12))
	level.gain.setValueAtTime(1, end)
	level.gain.linearRampToValueAtTime(0, end + rel)
	src.loop = true
	src.connect(level).connect(out)
	src.start(t, (t * 1.618) % buf.duration)
	src.stop(end + rel)
}

export function physicalDrum(name) {
	return (S, out, t, v, p, event) => {
		const buf = name === 'asnare' ? snareBuffer(S, out, t, v, p?.spot, event) : synthesizeDrum(S, name, v, p?.spot, event, out)
		const src = S.ctx.createBufferSource()
		src.buffer = buf
		src.connect(out)
		src.start(t)
		src.stop(t + buf.duration)
	}
}

// A golpe shakes whatever strings are ringing (`shakes`, from guitar-hand.js): the wood, and their answer.
const shakenFor = (strings) => Math.max(...strings.map(([, left]) => left)) + 0.15
const shakenKey = (sr, v, strings) => `shaken:${Math.round(sr)}:${quant(v, 0.05)}:${strings}`
const shakenStrings = (shakes, mtof) => shakes.map(([m, left]) => [mtof(m), left])
export function playGolpe(S, out, t, v, p, event, mtof) {
	golpe(S, out, t, v, p, event)
	if (!event?.shakes) return
	const strings = shakenStrings(event.shakes, mtof)
	const sr = S.ctx.sampleRate
	const key = shakenKey(sr, v, strings)
	const src = S.ctx.createBufferSource()
	src.buffer = storePhysical(S, key, S.dsp?.has(key) ? null : renderPhysical('golpe', sr, 0, 0, v, { strings }))
	src.connect(out)
	src.start(t)
}
const golpe = physicalDrum('golpe')

// The same keys and render arguments for advance preparation and the regular lookahead.
// `entries` is a list of `{ ev, t }` where `t` is the exact Web Audio start time, or `null`
// before a song's clock is known. Returns `{ allKeys, missing }`.
function collectNotes(S, song, entries, mtof) {
	const allKeys = new Set()
	const todo = new Map()
	const sr = S.ctx.sampleRate
	const takes = new Map()
	const activeSlur = new Map()
	const add = (key, args) => {
		allKeys.add(key)
		if (!S.dsp?.has(key) && !todo.has(key)) todo.set(key, args)
	}
	// The same take in turn as `synthesize` will ask for.
	const addNote = (spec, name, f, d, v, p) => {
		const baseKey = spec.key(sr, f, d, v, p)
		if (!(spec.variants > 1)) return add(baseKey, [name, sr, f, d, v, p, 0])
		const idx = takes.has(baseKey) ? takes.get(baseKey) : S.dspTake?.get(baseKey) || 0
		takes.set(baseKey, (idx + 1) % spec.variants)
		add(`${baseKey}#${idx}`, [name, sr, f, d, v, p, finger(idx)])
	}
	for (const { ev, t } of entries) {
		const voice = song.voices[ev.v]
		if (!voice) continue
		const s = ev.slur
		if (s && !ev.hand) {
			const prev = activeSlur.get(ev.v)
			if (prev && prev.run === s.run && (t == null || Math.abs(prev.t + ev.t - t) < 0.05)) continue
		}
		if (voice.inst === 'roof') {
			const hit = hitOf(ev.vel, ev)
			add(hitKey(sr, hit), ['roof', sr, 0, 0, 0, { hit }])
			continue
		}
		if (voice.inst === 'asnare') {
			const key = rollKey(S, sr, ev.vel, voice.spot, ev)
			add(key, ['asnare', sr, 0, 0, ev.vel, { spot: voice.spot, roll: true }, ev.snareSeed])
			continue
		}
		if (PHYSICAL_DRUMS[voice.inst]) {
			if (ev.shakes) {
				const strings = shakenStrings(ev.shakes, mtof)
				add(shakenKey(sr, ev.vel, strings), [voice.inst, sr, 0, 0, ev.vel, { strings }, 0])
			}
			const sweep = sweepOf(voice.inst, ev)
			const base = drumKey(voice.inst, sr, ev.vel, spotOf(voice.inst, voice.spot), sweep)
			const taps = (!sweep && PHYSICAL_DRUMS[voice.inst].taps) || 1
			for (let slot = 0; slot < taps; slot++) {
				const key = taps > 1 ? `${base}#${slot}` : base
				add(key, [voice.inst, sr, 0, sweep, ev.vel, { spot: voice.spot }, taps > 1 ? finger(slot) : 0])
			}
			continue
		}
		if (leans(voice, ev)) {
			const [key, args] = howlNote(S, voice, ev, mtof)
			add(key, args)
			continue
		}
		const spec = PHYSICAL[voice.inst]
		if (!spec) continue
		if (ev.hand) {
			for (const { m, d, vel, hand } of handNotes(ev)) {
				const p = { bright: voice.bright, rel: voice.rel, hand }
				const f = mtof(m)
				const dur = duration(d)
				addNote(spec, voice.inst, f, dur, vel, p)
			}
			continue
		}
		let rawDur = ev.d
		let glide = voice.glide
		if (s && s.i < s.run.length - 1) {
			activeSlur.set(ev.v, { run: s.run, t: t != null ? t - ev.t : 0 })
			const last = s.run.at(-1)
			rawDur = last.t - ev.t + last.d
			glide = Math.min(glide, ev.d)
		}
		const n = ev.m.length
		const vs = ev.vel / (AMPED.has(voice.inst) ? 1 : Math.sqrt(n))
		const d = duration(rawDur)
		for (let i = 0; i < n; i++) {
			const m = ev.m[i]
			const from = ev.g != null && i === n - 1 ? mtof(ev.g) : 0
			// A turning motor's disc angle depends on when the note lands; skip only when clock time is unknown.
			if (voice.motor && t == null) continue
			let p = {
				bright: voice.bright,
				att: voice.att,
				rel: voice.rel,
				glide,
				motor: voice.motor,
				spot: voice.spot,
				low: voice.action === 'low',
				from,
				breath: ev.breath || null,
				palm: ev.palm,
				scoop: ev.scoop,
			}
			if (spec.at && t != null) p = spec.at(p, t)
			const f = mtof(m)
			addNote(spec, voice.inst, f, d, vs, p)
		}
	}
	return { allKeys, missing: [...todo] }
}

// What has to be rendered before `ev` can play at `t`.
export const notesOf = (S, song, ev, t, mtof) => collectNotes(S, song, [{ ev, t }], mtof).missing

function windowEntries(song, cue, start, fromTime, untilTime) {
	const entries = []
	let list = cue.list
	let idx = cue.i
	let offset = cue.offset ?? (list === 'loop' ? song.intro.dur : 0)
	for (let guard = 0; guard < 4000; guard++) {
		const events = song[list].events
		if (idx >= events.length) {
			if (!song.loop.dur) break
			const next = list === 'intro' ? song.intro.dur : offset + song.loop.dur
			if (start != null && start + next > untilTime) break
			if (start == null && next > untilTime) break
			list = 'loop'
			idx = 0
			offset = next
			continue
		}
		const ev = events[idx++]
		const abs = offset + ev.t
		const t = start != null ? start + abs : null
		if ((t ?? abs) > untilTime) break
		if ((t ?? abs) >= fromTime) entries.push({ ev, t })
	}
	return entries
}

function runMainSliced(S, todo, budgetMs = 12) {
	if (!todo.length) return
	let i = 0
	let slow = null // a hit on the roof or a howling chord, half done
	const step = () => {
		const t0 = performance.now()
		while ((slow || i < todo.length) && performance.now() - t0 < budgetMs) {
			if (slow) {
				if (slow.next().done) slow = null
				continue
			}
			const [key, args] = todo[i++]
			if (S.dsp?.has(key)) continue
			if (args[0] === 'roof') slow = roofHit(S, args[5].hit)
			else if (args[0] === 'howl') slow = howlAhead(S, key, args)
			else storePhysical(S, key, renderPhysical(...args))
		}
		if (slow || i < todo.length) setTimeout(step, 15)
	}
	ensureReady().then((ready) => {
		if (ready) step()
	})
}

// Keep the worker fed without main-thread frame round-trips between consecutive notes,
// while bounding queued heavy notes so a scene switch isn't stuck behind an old song.
const MAX_IN_FLIGHT_WEIGHT = 24
const jobWeight = (args) => {
	const name = args[0]
	if (name === 'roof') return args[5]?.hit?.kind === 'rain' || args[5]?.hit?.kind === 'bough' ? 4 : 1
	return name === 'asnare' || name === 'akick' || name === 'atom' || name === 'howl' ? 4 : 1
}

function ensureWorker(S, work) {
	if (!work.worker) {
		try {
			work.worker = new Worker(new URL('./opening.worker.js', import.meta.url), { type: 'module' })
			work.moduleSent = false
			work.worker.onmessage = ({ data }) => {
				if (!data) return
				const done = work.inFlight.get(data.job)
				if (!done) return
				work.inFlight.delete(data.job)
				work.inFlightKeys.delete(done.key)
				work.inFlightWeight -= done.weight
				storePhysical(S, data.key, data.samples)
				done.wait?.(true)
				pumpWorker(S)
			}
			work.worker.onerror = work.worker.onmessageerror = () => failWorker(S, work)
		} catch {
			work.noWorker = true
			failWorker(S, work)
			return false
		}
	}
	if (!work.moduleSent) {
		if (!drumModule) {
			if (!work.loading) {
				work.loading = true
				ensureModule()
					.then(() => {
						work.loading = false
						pumpWorker(S)
					})
					.catch(() => {
						work.loading = false
						work.noWorker = true
						failWorker(S, work)
					})
			}
			return false
		}
		work.moduleSent = true
		sameSounds(work.worker)
	}
	return true
}

function failWorker(S, work) {
	const rest = []
	for (const item of work.inFlight.values()) {
		item.wait?.(false)
		rest.push([item.key, item.args])
	}
	work.inFlight.clear()
	work.inFlightKeys.clear()
	work.inFlightWeight = 0
	while (work.queue.length) {
		const q = work.queue.shift()
		q.wait?.(false)
		rest.push([q.key, q.args])
	}
	work.queued.clear()
	work.worker?.terminate()
	work.worker = null
	work.moduleSent = false
	runMainSliced(S, rest)
}

function pumpWorker(S) {
	const work = S.dspWork
	if (!work || work.noWorker) return
	while (work.queue.length) {
		const item = work.queue[0]
		if (S.dsp?.has(item.key)) {
			work.queue.shift()
			work.queued.delete(item.key)
			item.wait?.(true)
			continue
		}
		const weight = jobWeight(item.args)
		if (!item.urgent && work.inFlight.size > 0 && work.inFlightWeight + weight > MAX_IN_FLIGHT_WEIGHT) break
		if (!ensureWorker(S, work)) return
		work.queue.shift()
		work.queued.delete(item.key)
		if (work.idleTimer) {
			clearTimeout(work.idleTimer)
			work.idleTimer = null
		}
		const job = ++work.job
		const entry = { job, key: item.key, args: item.args, owner: item.owner, wait: item.wait, weight }
		work.inFlight.set(job, entry)
		work.inFlightKeys.set(item.key, entry)
		work.inFlightWeight += weight
		work.worker.postMessage({ job, key: item.key, args: item.args })
	}
	if (work.worker && !work.inFlight.size && !work.queue.length && !work.idleTimer) {
		work.idleTimer = setTimeout(() => {
			work.idleTimer = null
			if (!work.inFlight.size && !work.queue.length) {
				work.worker?.terminate()
				work.worker = null
				work.moduleSent = false
			}
		}, WORKER_IDLE_MS)
	}
}

function getWork(S) {
	return (S.dspWork ??= {
		worker: null,
		moduleSent: false,
		queue: [],
		queued: new Set(),
		inFlight: new Map(),
		inFlightKeys: new Map(),
		inFlightWeight: 0,
		job: 0,
		idleTimer: null,
		loading: false,
		noWorker: false,
	})
}

function enqueueWork(S, notes, owner, budgetMs = 12) {
	if (!notes.length) return
	if (typeof S.ctx.startRendering === 'function' || typeof Worker !== 'function' || S.dspWork?.noWorker) {
		return runMainSliced(S, notes, budgetMs)
	}
	const work = getWork(S)
	for (const [key, args] of notes) {
		if (S.dsp?.has(key) || work.queued.has(key) || work.inFlightKeys.has(key)) continue
		work.queued.add(key)
		work.queue.push({ key, args, owner })
	}
	pumpWorker(S)
}

// Prepares an urgent opening batch at the front of the shared persistent worker so the
// warm worker (and its roof drop cache) carries straight into lookahead warming on play.
export function prepareBatch(S, notes, timeoutMs = 2000) {
	if (!notes.length) return null
	if (typeof Worker !== 'function' || S.dspWork?.noWorker) return null
	const work = getWork(S)
	const owner = {}
	let left = notes.length
	let done = false
	let timer, cancel
	const ready = new Promise((resolve) => {
		const finish = (ok) => {
			if (done) return
			done = true
			clearTimeout(timer)
			if (!ok) stopPrepare(S, owner)
			resolve(ok)
		}
		cancel = () => finish(false)
		timer = setTimeout(cancel, timeoutMs)
		const wait = (ok) => {
			if (!ok) return finish(false)
			if (--left <= 0) finish(true)
		}
		const urgent = []
		for (const [key, args] of notes) {
			if (S.dsp?.has(key)) {
				wait(true)
				continue
			}
			const active = work.inFlightKeys.get(key)
			if (active) {
				const prev = active.wait
				active.wait = (ok) => {
					prev?.(ok)
					wait(ok)
				}
				continue
			}
			if (work.queued.has(key)) {
				const idx = work.queue.findIndex((q) => q.key === key)
				if (idx >= 0) {
					const [existing] = work.queue.splice(idx, 1)
					const prev = existing.wait
					existing.wait = (ok) => {
						prev?.(ok)
						wait(ok)
					}
					existing.urgent = true
					urgent.push(existing)
					continue
				}
			}
			work.queued.add(key)
			urgent.push({ key, args, owner, wait, urgent: true })
		}
		if (urgent.length) {
			work.queue.unshift(...urgent)
			pumpWorker(S)
		}
	})
	return { ready, cancel }
}

export function openingNotes(S, song, mtof) {
	const events = (song.intro.dur ? song.intro : song.loop).events
	let end = 0
	while (events[end]?.t === 0) end++
	const { missing } = collectNotes(
		S,
		song,
		events.slice(0, end).map((ev) => ({ ev, t: null })),
		mtof,
	)
	if (missing.length) {
		if (typeof S.ctx.startRendering === 'function' || typeof Worker !== 'function') ensureReady()
		else ensureModule().catch(() => {})
	}
	return missing
}

export function warmDsp(S, song, cue, mtof, budgetMs = 12, start = null) {
	warmRingingDrums(S.ctx, song)
	if (typeof S.ctx.startRendering === 'function') {
		const rest = song[cue.list].events.slice(cue.i)
		const { missing } = collectNotes(
			S,
			song,
			rest.concat(song.loop.events).map((ev) => ({ ev, t: null })),
			mtof,
		)
		runMainSliced(S, missing, budgetMs)
		return
	}
	const base =
		start != null
			? start + (cue.offset ?? 0) + (song[cue.list].events[cue.i]?.t ?? 0)
			: (cue.offset ?? 0) + (song[cue.list].events[cue.i]?.t ?? 0)
	const entries = windowEntries(song, cue, start, base - 0.05, base + LOOKAHEAD_SEC)
	const { missing } = collectNotes(S, song, entries, mtof)
	enqueueWork(S, missing, null, budgetMs)
}

// Keeps upcoming physical notes (including motor-driven vibes with exact shaft angle)
// prepared in the background worker ahead of the playhead, and pins them against eviction.
export function prepareAhead(S, song, start, cue, now, mtof, owner) {
	if (typeof S.ctx.startRendering === 'function') return
	if (owner.song === song && owner.start === start && now - owner.lastScan < SCAN_INTERVAL) return
	if (owner.song !== song) warmRingingDrums(S.ctx, song)
	owner.song = song
	owner.start = start
	owner.lastScan = now
	const entries = windowEntries(song, cue, start, now - 0.05, now + LOOKAHEAD_SEC)
	const { allKeys, missing } = collectNotes(S, song, entries, mtof)
	owner.pins = allKeys
	;(S.dspPins ??= new Set()).add(owner)
	enqueueWork(S, missing, owner)
}

export function stopPrepare(S, owner) {
	S.dspPins?.delete(owner)
	owner.pins = null
	const work = S.dspWork
	if (!work) return
	for (let i = work.queue.length - 1; i >= 0; i--) {
		if (work.queue[i].owner === owner) {
			work.queued.delete(work.queue[i].key)
			work.queue.splice(i, 1)
		}
	}
}

// Hand an already-compiled module to a newly spawned worker so it instantiates without
// re-fetching or re-compiling, and stays on the page's sound build across dev rebuilds.
export function sameSounds(worker) {
	if (drumModule) worker.postMessage({ pageDsp: drumModule })
	else if (import.meta.hot && wasmBytes) worker.postMessage({ pageDsp: wasmBytes })
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
	self.addEventListener('message', (e) => {
		if (!e.data?.pageDsp) return
		if (e.data.pageDsp instanceof WebAssembly.Module) {
			drumModule = e.data.pageDsp
			modulePromise = null
		} else {
			wasmBytes = e.data.pageDsp
			drumModule = null
			modulePromise = null
		}
		// Not one of the notes the worker itself waits for.
		e.stopImmediatePropagation()
	})
}
