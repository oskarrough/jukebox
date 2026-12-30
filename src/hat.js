// A single track's ringing drum or cymbal. The clock is in sample frames, not wall time:
// a foot already on its way can still be preceded by a tap made by hand.
const CAPACITY = 1024
export class RingingDrum {
	constructor(module, rate, seed, kind = 'hat') {
		const e = new WebAssembly.Instance(module).exports
		e.__wasm_call_ctors?.()
		this.e = e
		this.kind = kind
		this.last = null
		this.ptr = e.blood_alloc(CAPACITY * 4, 16) >>> 0
		this.handle = e[`dsp_${kind}_new`](rate, seed)
		this.hit = e[`dsp_${kind}_event`]
		this.process = e[`dsp_${kind}_process`]
		this.dispose = e[`dsp_${kind}_free`]
		if (!this.handle || !this.ptr) throw new Error('Cannot allocate ringing drum')
		this.view = new Float32Array(e.memory.buffer, this.ptr, CAPACITY)
		this.until = 0
		this.next = null
	}
	queue(event) {
		let before = this.last && this.last.frame <= event.frame ? this.last : this
		while (before.next && before.next.frame <= event.frame) before = before.next
		event.next = before.next
		before.next = event
		if (!event.next) this.last = event
	}
	read(out, first) {
		const { e, handle, ptr } = this
		for (let i = 0; i < out.length;) {
			const at = first + i
			while (this.next && this.next.frame <= at) {
				const { hat, vel, next, pressure, spot, slap, tail } = this.next
				this.next = next
				if (!next) this.last = null
				this.hit(handle, hat === 'foot' ? 0 : vel, slap ?? spot ?? (hat === 'open' ? 0 : pressure))
				this.until = at + tail
			}
			const frames = Math.min(out.length - i, (this.next?.frame ?? Infinity) - at)
			if (at >= this.until) {
				out.fill(0, i, i + frames)
				i += frames
				continue
			}
			const count = Math.min(CAPACITY, this.until - at, frames)
			this.process(handle, ptr, count)
			if (this.view.buffer !== e.memory.buffer) this.view = new Float32Array(e.memory.buffer, ptr, CAPACITY)
			const view = this.view
			for (let k = 0; k < count; k++) out[i + k] = view[k]
			i += count
		}
	}
	free() {
		this.dispose(this.handle)
		this.e.blood_free(this.ptr, CAPACITY * 4)
	}
}

// This module is also the processor entry point; no DOM or other imports in the audio thread.
if (typeof registerProcessor === 'function') {
	class HatProcessor extends AudioWorkletProcessor {
		constructor({ processorOptions: { module, seed, kind } }) {
			super()
			this.hat = new RingingDrum(module, sampleRate, seed, kind)
			this.port.onmessage = ({ data }) => {
				if (data) this.hat.queue(data)
				else {
					this.hat.free()
					this.hat = null
					this.port.close()
				}
			}
		}
		process(_, outputs) {
			if (!this.hat) return false
			this.hat.read(outputs[0][0], currentFrame)
			return true
		}
	}
	registerProcessor('jukebox-hat', HatProcessor)
}
