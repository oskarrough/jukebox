// A single track's ringing drum or cymbal. The clock is in sample frames, not wall time:
// a foot already on its way can still be preceded by a tap made by hand.
const CAPACITY = 1024
export class RingingDrum {
	constructor(module, rate, seed, kind = 'hat') {
		const e = new WebAssembly.Instance(module).exports
		e.__wasm_call_ctors?.()
		this.e = e
		this.last = null
		this.ptr = e.blood_alloc(CAPACITY * 4, 16) >>> 0
		this.handle = e[`dsp_${kind}_new`](rate, seed)
		this.hit = e[`dsp_${kind}_event`]
		this.process = e[`dsp_${kind}_process`]
		this.dispose = e[`dsp_${kind}_free`]
		if (!this.handle || !this.ptr) throw new Error('Cannot allocate ringing drum')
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
			out.set(new Float32Array(e.memory.buffer, ptr, count), i)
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

// Plain HTTP has no AudioWorklet. ScriptProcessor delays a fresh tap by two whole
// blocks and can drop sound at smaller sizes. Schedule short buffers on the kick's
// clock instead. A hand or foot can still land inside the next few rendered blocks.
export function bufferedHat(ctx, out, hat) {
	const rate = ctx.sampleRate
	const size = Math.round(rate * 0.03)
	const now = () => Math.round(ctx.currentTime * rate)
	const blocks = []
	const spare = []
	const events = []
	let cursor = 0
	let timer
	function read(samples) {
		const end = cursor + samples.length
		for (const event of events) {
			if (event.frame >= end) break
			if (event.frame >= cursor) hat.queue({ ...event })
		}
		hat.read(samples, cursor)
		cursor = end
	}
	function pump(attack) {
		clearTimeout(timer)
		if (!hat) return
		const time = now()
		while (blocks.length && blocks[0].end <= time) spare.push(blocks.shift().state)
		while (events.length && events[0].frame < (blocks[0]?.start ?? cursor)) events.shift()
		while (cursor < time + size * 2) {
			if (cursor >= hat.until) {
				const next = events.find((e) => e.frame >= cursor)
				if (!next) return
				cursor = next.frame
				if (cursor >= time + size * 2) break
			}
			// Each drum owns its WASM instance. No allocations while ringing: save
			// the motion in reusable buffers, plus the deadline for the ringing tail.
			const state = spare.pop() ?? new Uint8Array(hat.e.memory.buffer.byteLength)
			state.set(new Uint8Array(hat.e.memory.buffer))
			let start = cursor
			const until = hat.until
			const buffer = ctx.createBuffer(1, size, rate)
			read(buffer.getChannelData(0))
			if (cursor <= time) {
				spare.push(state)
				continue
			}
			const source = ctx.createBufferSource()
			source.buffer = buffer
			source.connect(out)
			// A manual strike may already be due by the time the buffer is ready.
			// Start its whole attack, and line up the next buffer with its actual end.
			const tapped = start === attack?.frame
			if (tapped && attack === events.at(-1)) {
				const late = Math.max(0, now() - start)
				if (late) {
					attack.frame += late
					start += late
					cursor += late
					hat.until += late
				}
			}
			const at = Math.max(start, time)
			source.start(at / rate, (at - start) / rate)
			blocks.push({ start, end: cursor, state, source, until })
			if (tapped) {
				queueMicrotask(pump)
				return
			}
		}
		timer = setTimeout(pump, (1000 * (cursor - now() - size)) / rate)
	}
	return (event) => {
		clearTimeout(timer)
		if (!event) {
			hat.free()
			hat = null
			return
		}
		event.frame = Math.max(event.frame, now())
		const at = event.frame
		// Undo only the unplayed part. Re-run the lead-in to recover the exact ringing
		// motion on the requested sample, even for two taps in the same block.
		const index = blocks.findIndex((b) => b.end > at)
		const replace = index < 0 ? [] : blocks.splice(index)
		if (replace.length) {
			const first = replace[0]
			for (const b of replace) {
				if (b.start < at) blocks.push({ ...b, end: at })
				else spare.push(b.state)
			}
			new Uint8Array(hat.e.memory.buffer).set(first.state)
			hat.until = first.until
			cursor = first.start
			if (cursor < at) read(new Float32Array(at - cursor))
		}
		cursor = Math.min(cursor, at)
		events.push(event)
		events.sort((a, b) => a.frame - b.frame)
		pump(event)
		for (const b of replace) b.source.stop(event.frame / rate)
	}
}
