import { DSP_WASM_B64 } from '../../src/dsp-wasm.js'

// IDs belong to this model's Blood ABI. Gestures can change any subset together;
// the pluck point and pick hardness belong to an attack, not the ringing string.
export const guitarControls = {
	freq: { id: 0, min: 65, max: 1800 }, // Hz
	damping: { id: 1, min: 0, max: 1 },
	touch: { id: 2, min: 0, max: 1 },
	touchPos: { id: 3, min: 0.01, max: 0.99 }, // fraction of length from bridge
	bright: { id: 4, min: 0.25, max: 3 },
	ring: { id: 5, min: 0.25, max: 4 }, // decay time multiplier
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

let compiled

// One context can run many independent strings. Suspending pauses them;
// reset before suspending to silence the string instead of pausing it.
export async function createLiveGuitar(ctx, { seed = 1 } = {}) {
	compiled ??= WebAssembly.compile(Uint8Array.fromBase64(DSP_WASM_B64))
	const [module] = await Promise.all([compiled, ctx.audioWorklet.addModule(new URL('./guitar.worklet.js', import.meta.url))])
	const node = new AudioWorkletNode(ctx, 'live-guitar', {
		numberOfInputs: 0,
		outputChannelCount: [1],
		processorOptions: { module, seed },
	})

	return Object.assign(node, {
		set(values) {
			node.port.postMessage({ type: 'set', controls: controls(values) })
		},
		pluck(hz, strength = 0.7, { pos = 0.175, hard = 1 } = {}) {
			const velocity = clamp(strength, 0, 1) * 1.2
			if (!velocity) return
			// One message: pitch lands before the attack at the same sample.
			node.port.postMessage({
				type: 'pluck',
				controls: controls(hz === undefined ? {} : { freq: hz }),
				vel: Math.max(velocity, 0.05),
				pos: clamp(pos, 0.03, 0.5),
				hard: clamp(hard, 0.25, 3),
			})
		},
		reset() {
			node.port.postMessage({ type: 'reset' })
		},
		dispose() {
			node.port.postMessage({ type: 'dispose' })
			node.port.close()
			node.disconnect()
		},
	})
}

// A rebuilt sound waits for a manual reload, so it never cuts off whoever is playing.
import.meta.hot?.accept('../../src/dsp-wasm.js', () => {})
