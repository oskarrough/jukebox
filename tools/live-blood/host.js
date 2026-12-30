import { ensureModule } from '../../src/dsp.js'

// IDs belong to this model's Blood ABI. Gestures can change any subset together;
// the pluck point and pick hardness belong to an attack, not the ringing string.
export const guitarControls = {
	freq: { id: 0, min: 65, max: 1800 }, // Hz
	damping: { id: 1, min: 0, max: 1 },
	touch: { id: 2, min: 0, max: 1 },
	touchPos: { id: 3, min: 0.01, max: 0.99 }, // fraction of length from bridge
	bright: { id: 4, min: 0.25, max: 3 },
	ring: { id: 5, min: 0.25, max: 4 }, // decay time multiplier
	stretch: { id: 6, min: 1, max: 400 }, // times the length that sounds freq
	low: { id: 7, min: 0, max: 1 }, // 1 for strings set low over the frets, from the next pluck on
}

function clamp(value, min, max) {
	if (!Number.isFinite(value)) throw new TypeError('Expected a finite guitar control')
	return Math.max(min, Math.min(max, value))
}

function controls(values) {
	const pairs = []
	for (const [name, value] of Object.entries(values)) {
		if (!Object.hasOwn(guitarControls, name)) throw new TypeError(`Unknown guitar control: ${name}`)
		const { id, min, max } = guitarControls[name]
		pairs.push(id, clamp(value, min, max))
	}
	return pairs
}

export const MAX_VELOCITY = 1.2 // Blood velocity at a full-strength pluck

// One context can run many independent strings. Suspending pauses them;
// reset before suspending to silence the string instead of pausing it.
export async function createLiveGuitar(ctx, { seed = 1, strings = 1 } = {}) {
	const [module] = await Promise.all([ensureModule(), ctx.audioWorklet.addModule(new URL('./guitar.worklet.js', import.meta.url))])
	const node = new AudioWorkletNode(ctx, 'live-guitar', {
		numberOfInputs: 0,
		outputChannelCount: [1],
		processorOptions: { module, seed, strings, damping: guitarControls.damping.id, stretch: guitarControls.stretch.id },
	})

	function frame(string, time = ctx.currentTime ?? 0) {
		if (!Number.isInteger(string) || string < 0 || string >= strings) throw new RangeError('Invalid guitar string')
		if (!Number.isFinite(time)) throw new TypeError('Expected an audio time in seconds')
		return Math.round(time * ctx.sampleRate)
	}

	return Object.assign(node, {
		set(values, { string = 0, time } = {}) {
			node.port.postMessage({ type: 'set', string, frame: frame(string, time), controls: controls(values) })
		},
		// How far the hand has let the string out (string-length.js), held until it moves again.
		reach({ echo, out }, { string = 0, time } = {}) {
			node.port.postMessage({ type: 'reach', string, frame: frame(string, time), echo, out, controls: [] })
		},
		// The chord under a string that rings on as echoes: its next pitch, and when that chord ends.
		retune(values, { string = 0, time, duration, low }) {
			node.port.postMessage({
				type: 'retune',
				low,
				string,
				frame: frame(string, time),
				end: frame(string, time + duration),
				controls: controls(values),
			})
		},
		pluck(
			hz,
			strength = 0.7,
			{ pos = 0.175, hard = 1, string = 0, time = ctx.currentTime ?? 0, duration, low, values, stroke, open, along = 0 } = {},
		) {
			const velocity = clamp(strength, 0, 1) * MAX_VELOCITY
			if (!velocity) return
			// One message: pitch lands before the attack at the same sample.
			node.port.postMessage({
				type: 'pluck',
				low, // the lowest pitch of its chord, which its length is counted from
				string,
				frame: frame(string, time),
				end: duration == null ? Infinity : frame(string, time + duration),
				controls: controls(hz === undefined ? (values ?? {}) : { ...values, freq: hz }),
				vel: Math.max(velocity, 0.05),
				pos: clamp(pos, 0.03, 0.5),
				hard: clamp(hard, 0.25, 3),
				// A flamenco finger instead of a plain one: which (src/guitar-hand.js), the string's open pitch and how far along it.
				stroke,
				open,
				along,
			})
		},
		// A knock on the wood, as samples: every string is shaken by its bridge.
		shake(knock) {
			node.port.postMessage({ type: 'shake', knock })
		},
		// OfflineAudioContext can render the entire song before pending messages
		// arrive. Await this after scheduling and before startRendering().
		flush() {
			return new Promise((resolve) => {
				const { port1, port2 } = new MessageChannel()
				port1.onmessage = () => {
					port1.close()
					resolve()
				}
				node.port.postMessage({ type: 'flush', reply: port2 }, [port2])
			})
		},
		reset(string) {
			node.port.postMessage({ type: 'reset', string })
		},
		dispose() {
			node.port.postMessage({ type: 'dispose' })
			node.port.close()
			node.disconnect()
		},
	})
}
