// Scratch capacity, not a render quantum. Larger blocks use the same memory in slices.
const CAPACITY = 1024

class LiveGuitar extends AudioWorkletProcessor {
	constructor({ processorOptions: { module, seed } }) {
		super()
		const e = new WebAssembly.Instance(module).exports
		e.__wasm_call_ctors?.()
		this.dsp = e
		this.voice = e.dsp_live_guitar_new(sampleRate, seed)
		this.ptr = e.blood_alloc(CAPACITY * 4, 16) >>> 0
		if (!this.voice || !this.ptr) throw new Error('Could not allocate a live guitar')
		// The live ABI does not allocate or grow memory after setup.
		this.samples = new Float32Array(e.memory.buffer, this.ptr, CAPACITY)
		this.port.onmessage = ({ data }) => {
			if (data.type === 'dispose') {
				e.dsp_live_guitar_free(this.voice)
				e.blood_free(this.ptr, CAPACITY * 4)
				this.voice = null
				this.port.close()
			} else if (data.type === 'reset') {
				e.dsp_live_guitar_reset(this.voice)
			} else {
				const pairs = data.controls
				for (let i = 0; i < pairs.length; i += 2) e.dsp_live_guitar_set(this.voice, pairs[i], pairs[i + 1])
				if (data.type === 'pluck') e.dsp_live_guitar_pluck(this.voice, data.vel, data.pos, data.hard)
			}
		}
	}

	process(_, outputs) {
		if (!this.voice) return false
		const out = outputs[0][0]
		for (let offset = 0; offset < out.length; offset += CAPACITY) {
			const count = Math.min(out.length - offset, CAPACITY)
			this.dsp.dsp_live_guitar_process(this.voice, this.ptr, count)
			for (let i = 0; i < count; i++) out[offset + i] = this.samples[i]
		}
		return true
	}
}

registerProcessor('live-guitar', LiveGuitar)
