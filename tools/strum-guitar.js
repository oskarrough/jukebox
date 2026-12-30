// Strum's physical guitar: the jukebox's `guitar`, rendered in a worker so a swipe never waits for it.
// Each string rings from a fixed-length note; a new pluck on a string cuts its old ring, and `duration`
// (the chord's end) damps it. A pluck whose note isn't rendered yet stays silent and says so.
import { sameSounds } from '../src/dsp.js'

const mtof = (m) => 440 * 2 ** ((m - 69) / 12)

// Rendered loudness: a pluck plays the nearest, scaled to its own. Strum sends about 0.24 to 0.6.
const VELS = [0.3, 0.55]
// Steel is the same guitar picked brighter, lifted to nylon's loudness. It doesn't ring longer:
// that needs a loss filter of its own in dsp/strings.blood.
export const INK = { nylon: { bright: 1, gain: 1 }, steel: { bright: 1.7, gain: 1.4 } }
const RING = 1.6 // seconds a string rings if nothing stops it; the guitar is 50 dB down by then
const CUT = 0.008 // a re-pluck: the pick lands on the ringing string
const DAMP = 0.06 // the chord changes: the hand lifts

export function createStrumGuitar(
	audio,
	out,
	{ maxBytes = 24e6, createWorker = () => new Worker(new URL('./strum-guitar.worker.js', import.meta.url), { type: 'module' }) } = {},
) {
	const sr = audio.sampleRate
	const buffers = new Map() // key -> AudioBuffer, oldest first
	const waiting = new Map() // key -> id of the render asked for
	const ringing = new Map() // string -> { src, gain, end }
	let bytes = 0
	let worker = null
	let nextId = 1
	let idle = []

	const keyOf = (midi, v, steel) => `${midi}:${v}:${steel ? 1 : 0}`
	const settle = () => {
		if (waiting.size) return
		for (const done of idle) done()
		idle = []
	}

	function receive({ data: { id, samples } }) {
		const key = [...waiting].find(([, v]) => v === id)?.[0]
		if (!key) return // asked before a dispose
		waiting.delete(key)
		if (samples) {
			const buf = audio.createBuffer(1, samples.length, sr)
			buf.getChannelData(0).set(samples)
			buffers.set(key, buf)
			bytes += samples.byteLength
			for (const [old, b] of buffers) {
				if (bytes <= maxBytes || old === key) break
				buffers.delete(old)
				bytes -= b.length * 4
			}
		}
		settle()
	}

	function ask(midi, v, steel) {
		const key = keyOf(midi, v, steel)
		if (buffers.has(key) || waiting.has(key)) return
		if (!worker) {
			worker = createWorker()
			worker.onmessage = receive
			sameSounds(worker)
		}
		const id = nextId++
		waiting.set(key, id)
		worker.postMessage({ id, sr, freq: mtof(midi), ring: RING, vel: v, bright: INK[steel ? 'steel' : 'nylon'].bright })
	}

	// the nearest rendered loudness of this pitch, or nothing
	function find(midi, vel, steel) {
		const near = VELS.toSorted((a, b) => Math.abs(a - vel) - Math.abs(b - vel))
		for (const v of near) {
			const key = keyOf(midi, v, steel)
			const buf = buffers.get(key)
			if (!buf) continue
			buffers.delete(key) // used last, dropped last
			buffers.set(key, buf)
			return { buf, v }
		}
	}

	function silence(string, time, fade) {
		const was = ringing.get(string)
		if (!was || was.end <= time) return
		const at = Math.max(time, audio.currentTime)
		was.gain.gain.cancelScheduledValues(at)
		was.gain.gain.setTargetAtTime(0, at, fade / 3)
		was.src.stop(at + fade * 2)
		was.end = at
	}

	return {
		// Render these MIDI pitches ahead, both inks unless told; resolves when they are all in.
		warm(pitches, { steel } = {}) {
			const inks = steel === undefined ? [false, true] : [!!steel]
			for (const ink of inks) for (const v of VELS) for (const midi of new Set(pitches)) ask(midi, v, ink)
			return new Promise((done) => {
				idle.push(done)
				settle()
			})
		},
		// note = { midi, time, duration, velocity, string, steel? }, times in AudioContext seconds.
		// True if it sounds. False on a cold miss: nothing plays, and the note renders for next time.
		pluck({ midi, time, duration, velocity, string, steel = false }) {
			const hit = find(midi, velocity, steel)
			for (const v of VELS) ask(midi, v, steel)
			if (!hit) return false
			const at = Math.max(time, audio.currentTime)
			silence(string, at, CUT)
			const src = audio.createBufferSource()
			const gain = audio.createGain()
			src.buffer = hit.buf
			gain.gain.value = (velocity / hit.v) * INK[steel ? 'steel' : 'nylon'].gain
			const end = at + Math.max(0.02, duration)
			gain.gain.setTargetAtTime(0, end, DAMP / 3)
			src.connect(gain).connect(out)
			src.start(at)
			src.stop(Math.min(at + hit.buf.duration, end + DAMP * 2))
			const voice = { src, gain, end }
			src.onended = () => {
				gain.disconnect()
				if (ringing.get(string) === voice) ringing.delete(string)
			}
			ringing.set(string, voice)
			return true
		},
		// Every string falls quiet now; rendered notes are kept.
		stop() {
			for (const string of ringing.keys()) silence(string, audio.currentTime, DAMP)
		},
		// Quiet, the worker gone and the rendered notes freed. Plucking again starts over.
		dispose() {
			this.stop()
			worker?.terminate()
			worker = null
			waiting.clear()
			buffers.clear()
			bytes = 0
			settle()
		},
		get stats() {
			return { buffers: buffers.size, bytes, waiting: waiting.size, ringing: ringing.size }
		},
	}
}
