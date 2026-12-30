// Scratch capacity, not a render quantum. Strings reuse it one slice at a time.
const CAPACITY = 1024

class LiveGuitar extends AudioWorkletProcessor {
	constructor({ processorOptions: { module, seed, strings, damping, stretch } }) {
		super()
		const e = new WebAssembly.Instance(module).exports
		e.__wasm_call_ctors?.()
		this.dsp = e
		this.damping = damping
		this.stretch = stretch
		this.voices = Array.from({ length: strings }, (_, index) => {
			const handle = e.dsp_live_guitar_new(sampleRate, seed + index)
			if (!handle) throw new Error('Could not allocate a live guitar string')
			return { handle, next: null, end: Infinity, damping: 0, stretch: 1, echo: 1, out: 0, low: 146.83, active: false }
		})
		this.ptr = e.blood_alloc(CAPACITY * 4, 16) >>> 0
		// A knock is over in a fifth of a second (SHAKE_TIME in dsp/live.blood).
		this.knocks = Math.ceil(sampleRate / 5)
		this.knock = e.blood_alloc(this.knocks * 4, 16) >>> 0
		if (!this.ptr || !this.knock) throw new Error('Could not allocate a live guitar buffer')
		// The live ABI does not allocate or grow memory after setup.
		this.samples = new Float32Array(e.memory.buffer, this.ptr, CAPACITY)
		this.port.onmessage = ({ data }) => {
			if (data.type === 'flush') {
				data.reply.postMessage(null)
				data.reply.close()
			} else if (data.type === 'dispose') {
				for (const voice of this.voices) e.dsp_live_guitar_free(voice.handle)
				e.blood_free(this.ptr, CAPACITY * 4)
				e.blood_free(this.knock, this.knocks * 4)
				this.voices = null
				this.port.close()
			} else if (data.type === 'shake') {
				const knock = data.knock.subarray(0, this.knocks)
				new Float32Array(e.memory.buffer, this.knock, knock.length).set(knock)
				for (const voice of this.voices) {
					e.dsp_live_guitar_shake(voice.handle, this.knock, knock.length)
					voice.active = true
				}
			} else if (data.type === 'reset') {
				for (let i = 0; i < strings; i++) {
					if (data.string != null && data.string !== i) continue
					const voice = this.voices[i]
					voice.next = null
					voice.end = Infinity
					voice.active = false
					e.dsp_live_guitar_reset(voice.handle)
				}
			} else {
				// A live swipe can precede a scheduled stroke. Link the messages themselves,
				// keeping submission order on ties; process() only advances the head.
				let prev = this.voices[data.string]
				while (prev.next && prev.next.frame <= data.frame) prev = prev.next
				data.next = prev.next
				prev.next = data
			}
		}
	}

	process(_, outputs) {
		if (!this.voices) return false
		const out = outputs[0][0]
		const first = globalThis.currentFrame ?? 0
		const e = this.dsp
		for (let i = 0; i < this.voices.length; i++) {
			const v = this.voices[i]
			if (!v.active && !v.next) continue
			let offset = 0
			while (offset < out.length) {
				const at = first + offset
				while (v.next && v.next.frame <= at) {
					const event = v.next
					v.next = event.next
					if (event.type === 'pluck' && event.end <= at) continue // already missed the whole note
					// A new chord reaches only echoes. At home a string keeps the pitch it was plucked with.
					if (event.type === 'retune') {
						if (!v.active || v.stretch <= 1) continue
						v.end = event.end
					}
					if (event.type === 'reach') {
						v.echo = event.echo
						v.out = event.out
					}
					v.low = event.low ?? v.low
					// Like the palm, the hand counts from where it is now, not where it was when the stroke was queued.
					const stretch = (v.echo * v.low) ** v.out
					if (stretch !== v.stretch) {
						v.stretch = stretch
						e.dsp_live_guitar_set(v.handle, this.stretch, stretch)
					}
					const pairs = event.controls
					for (let j = 0; j < pairs.length; j += 2) {
						if (pairs[j] === this.damping) {
							v.damping = pairs[j + 1]
							if (v.end === null) continue // lifting the palm cannot undo the chord's release
						}
						e.dsp_live_guitar_set(v.handle, pairs[j], pairs[j + 1])
					}
					if (event.type === 'pluck') {
						// Read the hand at the attack, not when the stroke was queued.
						e.dsp_live_guitar_set(v.handle, this.damping, v.damping)
						if (event.stroke == null) e.dsp_live_guitar_pluck(v.handle, event.vel, event.pos, event.hard)
						else e.dsp_live_guitar_stroke(v.handle, event.vel, event.hard, event.stroke, event.open, event.along)
						v.active = true
						v.end = event.end // the previous stroke's release no longer applies
					}
				}
				// An echo has no pitch to clash, so it outlives its chord.
				if (v.end !== null && v.end <= at && v.stretch > 1) v.end = Infinity
				if (v.end !== null && v.end <= at) {
					e.dsp_live_guitar_set(v.handle, this.damping, 1)
					v.end = null
				}
				const until = Math.min(v.next?.frame ?? Infinity, v.end ?? Infinity)
				const count = Math.min(out.length - offset, CAPACITY, until - at)
				if (v.active) {
					v.active = !!e.dsp_live_guitar_process(v.handle, this.ptr, count)
					for (let j = 0; j < count; j++) out[offset + j] += this.samples[j]
				}
				offset += count
			}
		}
		return true
	}
}

registerProcessor('live-guitar', LiveGuitar)
