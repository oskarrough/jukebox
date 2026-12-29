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
		this.until = 0
		this.next = null
	}
	// Run the cold processing loop before a hand lands. Restore the entire head,
	// including its random state, and keep this snapshot for the first block.
	prime() {
		const snapshot = new Uint8Array(this.e.memory.buffer).slice()
		// A resting crash skips the entire processing loop until the first strike.
		if (this.kind === 'crash') this.hit(this.handle, 0.8, 0.9)
		this.process(this.handle, this.ptr, CAPACITY)
		new Uint8Array(this.e.memory.buffer).set(snapshot)
		return snapshot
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
export function bufferedHat(ctx, out, hat, snapshot) {
	const rate = ctx.sampleRate
	const size = Math.round(rate * 0.03)
	const now = () => Math.round(ctx.currentTime * rate)
	const blocks = []
	const spare = []
	const events = []
	let cursor = 0
	let timer, previousTap
	function read(samples) {
		const end = cursor + samples.length
		for (const event of events) {
			if (event.frame >= end) break
			if (event.frame >= cursor) hat.queue({ ...event })
		}
		hat.read(samples, cursor)
		cursor = end
	}
	function rewind(state, until, start, at) {
		new Uint8Array(hat.e.memory.buffer).set(state)
		hat.until = until
		cursor = start
		if (cursor < at) read(new Float32Array(at - cursor))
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
			const state = snapshot ?? spare.pop() ?? new Uint8Array(hat.e.memory.buffer.byteLength)
			if (snapshot) snapshot = null
			else state.set(new Uint8Array(hat.e.memory.buffer))
			let start = cursor
			const until = hat.until
			// Get the attack queued first, but cover a coarse Chromium clock tick (up to 24 ms here).
			const tapped = start === attack?.frame
			const buffer = ctx.createBuffer(1, tapped && attack.tapMs != null ? Math.round(rate * 0.024) : size, rate)
			read(buffer.getChannelData(0))
			if (cursor <= time) {
				spare.push(state)
				continue
			}
			const source = ctx.createBufferSource()
			source.connect(out)
			// A manual strike may already be due by the time the buffer is ready.
			// Start its whole attack, and line up the next buffer with its actual end.
			if (tapped && attack === events.at(-1)) {
				const late = Math.max(0, now() - start)
				if (late) {
					attack.frame += late
					if (attack.tapMs != null && until > start && late < size) {
						// The old head kept ringing while the clock advanced. Carry that motion
						// up to the actual slap instead of playing an earlier state twice.
						rewind(state, until, start, attack.frame)
						state.set(new Uint8Array(hat.e.memory.buffer))
						read(buffer.getChannelData(0))
					} else {
						cursor += late
						hat.until += late
					}
					start += late
				}
			}
			const at = Math.max(start, time)
			source.buffer = buffer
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
		// Two hand previews can arrive on the same audio tick. Inside one block
		// use the gap between taps; sequenced strokes keep their exact score frames.
		if (event.tapMs != null) {
			if (previousTap) {
				const gap = Math.round(((event.tapMs - previousTap.tapMs) * rate) / 1000)
				if (gap > 0 && gap < size) event.frame = previousTap.frame + gap
			}
			previousTap = event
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
			rewind(first.state, first.until, first.start, at)
		}
		cursor = Math.min(cursor, at)
		events.push(event)
		events.sort((a, b) => a.frame - b.frame)
		// With a block of lead time, take the scheduled crash accents together.
		// Rendering and immediately rewinding the first wash can miss the second hit.
		if (hat.kind === 'crash' && cursor === 0 && at >= now() + size) {
			if (events.length === 1) queueMicrotask(pump)
			return
		}
		pump(event)
		for (const b of replace) b.source.stop(event.frame / rate)
	}
}
