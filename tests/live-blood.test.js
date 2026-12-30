import { afterAll, beforeAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createLiveGuitar } from '../src/strum/live-blood/host.js'

// Run the actual host, processor and WASM; supply the clock and deliver port
// messages synchronously so we can vary block boundaries deterministically.
const original = globalThis.AudioWorkletNode
beforeAll(() => {
	globalThis.AudioWorkletNode = class {
		constructor(ctx, name, options) {
			this.processor = new ctx[name](options)
			this.port = { postMessage: (data) => this.processor.port.onmessage({ data }), close() {} }
		}
		disconnect() {}
		render(frames, block = 128) {
			const out = new Float32Array(frames)
			for (let i = 0; i < frames; i += block) this.processor.process([], [[out.subarray(i, i + block)]])
			return out
		}
	}
})
afterAll(() => {
	if (original) globalThis.AudioWorkletNode = original
	else delete globalThis.AudioWorkletNode
})

function guitar(sampleRate = 48000) {
	const ctx = {
		sampleRate,
		audioWorklet: {
			addModule(url) {
				runInNewContext(readFileSync(url, 'utf8'), {
					sampleRate,
					AudioWorkletProcessor: class {
						port = { close() {} }
					},
					registerProcessor: (name, Processor) => (ctx[name] = Processor),
				})
			},
		},
	}
	return createLiveGuitar(ctx, { seed: 39 })
}

const rms = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length)

test('damping one ringing string spares the other, whose vibration carries through a weak second pluck', async () => {
	const free = await guitar()
	const stopped = await guitar()
	free.pluck(110)
	stopped.pluck(110)
	expect(free.render(9600)).toEqual(stopped.render(9600))
	stopped.set({ damping: 1 })
	const ring = free.render(7200)
	const damped = stopped.render(7200)
	expect(rms(ring)).toBeGreaterThan(0.001)
	expect(rms(damped.slice(-2048))).toBeLessThan(rms(ring) / 10)
	stopped.set({ damping: 0 })
	free.pluck(110, 0.05)
	stopped.pluck(110, 0.05)
	const quiet = rms(stopped.render(2400))
	expect(quiet).toBeGreaterThan(0)
	expect(rms(free.render(2400))).toBeGreaterThan(quiet * 2)
	free.dispose()
	stopped.dispose()
})

test('lengthening the ring after the attack sustains the open string', async () => {
	const tail = async (ring) => {
		const g = await guitar()
		g.pluck(110)
		g.render(4800)
		g.set({ ring })
		const sound = g.render(48000)
		g.dispose()
		return rms(sound.slice(-4800))
	}
	expect(await tail(3)).toBeGreaterThan((await tail(1)) * 2)
})

test('a gesture at frame 4095 sounds identical across irregular, short and oversized blocks', async () => {
	const play = async (block, touchPos) => {
		const g = await guitar(44100)
		g.pluck(146.83, 0.8, { pos: 0.15, hard: 2 })
		g.render(4095, block)
		g.set({ touch: 0.6, touchPos, bright: 1.4 })
		const sound = g.render(7103, block)
		expect(rms(sound)).toBeGreaterThan(0)
		expect(g.processor.samples.buffer).toBe(g.processor.dsp.memory.buffer)
		g.dispose()
		return sound
	}
	const third = await play(128, 1 / 3)
	expect(await play(2051, 1 / 3)).toEqual(third)
	expect(await play(128, 1 / 2)).not.toEqual(third)
})

test('idle and reset are silent, reset allows a new attack and disposal ends the processor', async () => {
	const g = await guitar()
	expect(() => g.set({ freq: NaN })).toThrow()
	expect(() => g.set({ typo: 0.1 })).toThrow()
	expect(rms(g.render(192))).toBe(0)
	g.pluck(220)
	expect(rms(g.render(4096))).toBeGreaterThan(0.001)
	g.reset()
	expect(rms(g.render(4096))).toBe(0)
	g.pluck()
	expect(rms(g.render(4096))).toBeGreaterThan(0.001)
	g.dispose()
	expect(g.processor.process([], [[new Float32Array(128)]])).toBe(false)
})
