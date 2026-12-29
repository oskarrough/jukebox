// Unified host bridge for Blood-compiled physical instruments (src/dsp-wasm.js).
// Adding a new physical instrument: add its WASM export in dsp/exports.blood,
// register its entry in PHYSICAL below, and wire it into src/synth.js, score.js, instruments.js.
import { DSP_WASM_B64 } from './dsp-wasm.js'

const MAX_CACHE = 160
const MAX_NOTE_SEC = 18

function decodeBase64(b64) {
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
}

let wasmBytes = null
let wasmExports = null
let wasmReady = null
let seedCounter = 1

function getBytes() {
	if (!wasmBytes) wasmBytes = decodeBase64(DSP_WASM_B64)
	return wasmBytes
}

function initExports(instance) {
	if (wasmExports) return wasmExports
	const e = instance.exports
	if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors()
	wasmExports = e
	return e
}

// Lazily start async compilation when a physical instrument is first warmed or used,
// avoiding any startup cost for songs that only use native Web Audio voices.
function ensureReady() {
	if (wasmExports) return Promise.resolve(wasmExports)
	if (!wasmReady) {
		wasmReady = WebAssembly.instantiate(getBytes(), {})
			.then(({ instance }) => initExports(instance))
			.catch(() => null)
	}
	return wasmReady
}

function getWasm() {
	if (wasmExports) return wasmExports
	const mod = new WebAssembly.Module(getBytes())
	return initExports(new WebAssembly.Instance(mod, {}))
}

const quant = (x, step) => Math.round(x / step)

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
			].join(':')
		},
		tail(f, p) {
			return Math.min(2.5, Math.max(0.28, (p.rel || 0.22) * 2.2))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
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
			if (f > 1320) return Math.min(3.2, Math.max(0.5, 4.2 * (130.81 / f) ** 0.55 * 1.4))
			const rel = p.rel || 0.26
			return Math.min(3.2, Math.max(0.24, rel * 2.8))
		},
		render(e, ptr, maxFrames, sr, f, dur, v, p, seed) {
			return e.dsp_piano_note(ptr, maxFrames, sr, f, dur, v, p.bright || 1, p.rel || 0, seed) >>> 0
		},
	},
}

function synthesize(S, name, f, d, v, p) {
	const spec = PHYSICAL[name]
	const sr = S.ctx.sampleRate
	const dur = Math.max(0.02, Math.min(MAX_NOTE_SEC - 3.2, d))
	const key = spec.key(sr, f, dur, v, p)

	if (!S.dsp) S.dsp = new Map()
	let buf = S.dsp.get(key)
	if (!buf) {
		const e = getWasm()
		const tail = spec.tail(f, p)
		const maxFrames = Math.ceil((dur + tail + 0.02) * sr)
		const byteLen = maxFrames * 4
		const ptr = e.blood_alloc(byteLen, 16) >>> 0
		if (!ptr) throw new Error(`${name} wasm allocation failed`)
		try {
			const seed = (seedCounter++ * 2654435761) >>> 0 || 1
			const written = spec.render(e, ptr, maxFrames, sr, f, dur, v, p, seed)
			const len = Math.max(1, Math.min(written, maxFrames))
			buf = S.ctx.createBuffer(1, len, sr)
			const view = new Float32Array(e.memory.buffer, ptr, len)
			buf.getChannelData(0).set(view)
		} finally {
			e.blood_free(ptr, byteLen)
		}
	}
	S.dsp.delete(key)
	S.dsp.set(key, buf)
	if (S.dsp.size > MAX_CACHE) S.dsp.delete(S.dsp.keys().next().value)
	return buf
}

export function physicalVoice(name) {
	return (S, out, t, d, f, v, p) => {
		const buf = synthesize(S, name, f, d, v, p)
		const src = S.ctx.createBufferSource()
		src.buffer = buf
		src.connect(out)
		src.start(t)
		src.stop(t + buf.duration)
	}
}

export function warmDsp(S, song, cue, mtof, budgetMs = 12) {
	const todo = []
	const seen = new Set()
	const rest = song[cue.list].events.slice(cue.i)
	for (const ev of rest.concat(song.loop.events)) {
		const voice = song.voices[ev.v]
		const spec = PHYSICAL[voice.inst]
		if (!spec) continue
		const n = ev.m.length
		const vs = ev.vel / Math.sqrt(n)
		ev.m.forEach((m, i) => {
			const from = ev.g != null && i === n - 1 ? mtof(ev.g) : 0
			const p = { bright: voice.bright, att: voice.att, rel: voice.rel, glide: voice.glide, from }
			const f = mtof(m)
			const key = spec.key(S.ctx.sampleRate, f, ev.d, vs, p)
			if (seen.has(key)) return
			seen.add(key)
			todo.push([voice.inst, f, ev.d, vs, p])
		})
	}
	if (!todo.length) return
	let i = 0
	const step = () => {
		const t0 = performance.now()
		while (i < todo.length && performance.now() - t0 < budgetMs) {
			const [name, f, d, v, p] = todo[i++]
			synthesize(S, name, f, d, v, p)
		}
		if (i < todo.length) setTimeout(step, 15)
	}
	ensureReady().then((ready) => {
		if (ready) step()
	})
}
