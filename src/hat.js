// A single track's pair of cymbals. The clock is in sample frames, not wall time:
// a foot already on its way can still be preceded by a tap made by hand.
const CAPACITY = 1024
export class Hat {
	constructor(module, rate, seed) {
		const e = new WebAssembly.Instance(module).exports
		e.__wasm_call_ctors?.()
		this.e = e
		this.last = null
		this.ptr = e.blood_alloc(CAPACITY * 4, 16) >>> 0
		this.handle = e.dsp_hat_new(rate, seed)
		if (!this.handle || !this.ptr) throw new Error('Cannot allocate hi-hat')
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
				const { hat, vel, next, pressure, tail } = this.next
				this.next = next
				if (!next) this.last = null
				e.dsp_hat_event(handle, hat === 'foot' ? 0 : vel, hat === 'open' ? 0 : pressure)
				this.until = at + tail
			}
			const frames = Math.min(out.length - i, (this.next?.frame ?? Infinity) - at)
			if (at >= this.until) {
				out.fill(0, i, i + frames)
				i += frames
				continue
			}
			const count = Math.min(CAPACITY, this.until - at, frames)
			e.dsp_hat_process(handle, ptr, count)
			out.set(new Float32Array(e.memory.buffer, ptr, count), i)
			i += count
		}
	}
	free() {
		this.e.dsp_hat_free(this.handle)
		this.e.blood_free(this.ptr, CAPACITY * 4)
	}
}

// This module is also the processor entry point; no DOM or other imports in the audio thread.
if (typeof registerProcessor === 'function') {
	class HatProcessor extends AudioWorkletProcessor {
		constructor({ processorOptions: { module, seed } }) {
			super()
			this.hat = new Hat(module, sampleRate, seed)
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
