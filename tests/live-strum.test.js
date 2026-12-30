import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { renderPhysical } from '../src/dsp.js'
import { createLiveStrum } from '../src/strum/live-blood/strum.js'
import { stringsFor } from '../src/strum/strum.js'

const rate = 48000
const chord = stringsFor('Em')
const rms = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length)
const hit = (string, frame, duration = 1) => ({ string, midi: chord[string], time: frame / rate, velocity: 0.53, duration })

// Give the actual worklet a sample clock we can stop, advance by odd amounts and
// resume. Only port delivery is synchronous; every sound comes from Blood.
async function strum() {
	const scope = {
		sampleRate: rate,
		currentFrame: 0,
		AudioWorkletProcessor: class {
			port = { close() {} }
		},
		registerProcessor: (name, Processor) => (scope[name] = Processor),
	}
	const ctx = {
		sampleRate: rate,
		get currentTime() {
			return scope.currentFrame / rate
		},
		audioWorklet: { addModule: (url) => runInNewContext(readFileSync(url, 'utf8'), scope) },
	}
	let processor
	const original = globalThis.AudioWorkletNode
	globalThis.AudioWorkletNode = class {
		constructor(_, name, options) {
			processor = new scope[name](options)
			this.port = { postMessage: (data) => processor.port.onmessage({ data }), close() {} }
		}
		connect() {}
		disconnect() {}
	}
	const guitar = createLiveStrum(ctx, {})
	try {
		await guitar.warm()
	} finally {
		if (original) globalThis.AudioWorkletNode = original
		else delete globalThis.AudioWorkletNode
	}
	return {
		...guitar,
		render(frames, block = 128) {
			const out = new Float32Array(frames)
			for (let i = 0; i < frames; i += block) {
				const slice = out.subarray(i, i + block)
				if (!processor.process([], [[slice]])) return null
				scope.currentFrame += slice.length
			}
			return out
		},
	}
}

test('six plucks inside and across block edges equal the sum of six strings delayed by the exact frame counts', async () => {
	const all = await strum()
	const expected = new Float32Array(6000)
	for (const [string, frame] of [127, 128, 129, 601, 913, 2055].entries()) {
		const one = await strum()
		one.pluck(hit(string, 0))
		const sound = one.render(expected.length - frame, 2051)
		expect(rms(sound)).toBeGreaterThan(0.001)
		for (let i = 0; i < sound.length; i++) expected[frame + i] += sound[i]
		one.dispose()
		all.pluck(hit(string, frame))
	}
	expect(all.render(expected.length)).toEqual(expected)
	all.dispose()
})

test('a re-pluck keeps the vibration but replaces the earlier chord release, even when scheduled out of order', async () => {
	const play = async (duration, reverse) => {
		const g = await strum()
		const hits = [hit(2, 0, duration), { ...hit(2, 5000), velocity: 0.06 }]
		for (const note of reverse ? hits.reverse() : hits) g.pluck(note)
		const sound = g.render(24000)
		g.dispose()
		return sound
	}
	const sound = await play(0.15, true)
	expect(sound).toEqual(await play(1, false))
	const short = await strum()
	short.pluck(hit(2, 0, 0.15))
	const decayed = short.render(24000)
	expect(rms(sound.slice(19000))).toBeGreaterThan(rms(decayed.slice(19000)) * 10)
	short.dispose()
})

test('only the touched string changes; a mute removes its queued stroke and stop cancels every string', async () => {
	const together = await strum()
	const free = await strum()
	for (const g of [together, free]) {
		g.pluck(hit(0, 0))
		g.pluck(hit(0, 29000))
	}
	together.pluck(hit(4, 0))
	together.pluck(hit(4, 18000))
	together.set(4, { touch: 0.4, touchPos: 0.5 }, 0.05)
	together.set(4, { damping: 1 }, 0.15)
	const low = free.render(15000)
	const high = together.render(15000).map((v, i) => v - low[i])
	expect(rms(high.slice(-2048))).toBeLessThan(rms(high.slice(0, 2048)) / 10)
	together.stop(4)
	expect(together.render(12000)).toEqual(free.render(12000))
	together.stop()
	together.pluck(hit(1, 0, 0.1)) // a late message, already over
	expect(rms(together.render(6000))).toBe(0)
	together.pluck(hit(0, 33127))
	expect(rms(together.render(5000))).toBeGreaterThan(0.001)
	together.dispose()
	expect(together.render(128)).toBeNull()
	expect(together.pluck(hit(2, 42000))).toBe(false)
	free.dispose()
})

test('Strings changes the attack of the same chord without a jump in level', async () => {
	const play = async (steel) => {
		const g = await strum()
		for (let string = 0; string < 6; string++) g.pluck({ ...hit(string, string * 528), steel })
		const samples = g.render(18000)
		g.dispose()
		const level = rms(samples)
		const edge = rms(samples.map((v, i) => (i ? v - samples[i - 1] : 0))) / level
		return { level, edge }
	}
	const nylon = await play(false)
	const steel = await play(true)
	expect(steel.edge).toBeGreaterThan(nylon.edge * 1.1)
	expect(Math.abs(20 * Math.log10(steel.level / nylon.level))).toBeLessThan(2)
})

test('a held palm reaches queued strokes, then lifts for the next one', async () => {
	const open = await strum()
	const palm = await strum()
	for (const g of [open, palm]) {
		g.pluck(hit(2, 1000))
		g.pluck(hit(3, 18000))
	}
	palm.damp(1, 0.01)
	palm.damp(null, 0.32)
	const free = open.render(30000)
	const touched = palm.render(30000)
	expect(rms(touched.slice(1000, 2000))).toBeGreaterThan(0.001)
	expect(rms(touched.slice(12000, 15000))).toBeLessThan(rms(free.slice(12000, 15000)) / 10)
	expect(rms(touched.slice(-2000))).toBeGreaterThan(rms(free.slice(-2000)) / 3)
	open.dispose()
	palm.dispose()
})

test('lifting after a chord ends cannot reopen it; stopping under a hand cannot damp the next chord', async () => {
	const g = await strum()
	const reference = await strum()
	for (const guitar of [g, reference]) {
		guitar.pluck(hit(1, 0, 0.1))
		guitar.damp(0.2, 0.09)
	}
	g.damp(null, 0.101)
	expect(g.render(10000)).toEqual(reference.render(10000))
	g.damp(1)
	g.render(100)
	g.stop()
	reference.damp(null)
	reference.render(100)
	reference.stop()
	g.pluck(hit(4, 10100))
	reference.pluck(hit(4, 10100))
	expect(g.render(16000)).toEqual(reference.render(16000))
	g.dispose()
	reference.dispose()
})

test('a queued stroke meets the strings where the hand is by then, and echoes outlive their chord', async () => {
	const plucked = async (late) => {
		const g = await strum()
		g.lengthen(1, 0.5, 0)
		if (!late) g.lengthen(0.4, 0.5, 0)
		g.pluck({ ...hit(0, 6000, 0.05), low: chord[0] })
		if (late) g.lengthen(0.4, 0.5, 0.01)
		const sound = g.render(40000)
		g.dispose()
		return sound
	}
	const sound = await plucked(true)
	expect(sound.slice(6000)).toEqual((await plucked(false)).slice(6000))
	// An eighth of a second there and back, long after the note was meant to stop.
	expect(rms(sound.slice(35900, 36500))).toBeGreaterThan(rms(sound.slice(6000, 6600)) / 4)
})

test('a new chord retunes only the strings that are out, and coming home rings in it', async () => {
	const g = await strum()
	const reference = await strum()
	for (const guitar of [g, reference]) guitar.pluck(hit(2, 0))
	g.retune(stringsFor('C'), 0.1, 1)
	expect(g.render(12000)).toEqual(reference.render(12000))
	g.lengthen(0.6, 0.5)
	g.render(12000)
	g.retune(
		chord.map((m) => m + 12),
		0.5,
		9,
	)
	g.render(12000)
	g.lengthen(0, 0.5)
	const x = g.render(24000).slice(12000)
	const tone = (midi) => {
		const w = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate
		return Math.hypot(...[Math.cos, Math.sin].map((f) => x.reduce((sum, v, i) => sum + v * f(w * i), 0)))
	}
	expect(tone(chord[2] + 12)).toBeGreaterThan(3 * tone(chord[2]))
})

test('one live nail is the one a score plays with :down', async () => {
	const g = await strum()
	g.pluck({ ...hit(2, 0, 2), stroke: 'down', along: 0 })
	const live = g.render(9600)
	g.dispose()
	const f = 440 * 2 ** ((chord[2] - 69) / 12)
	const written = renderPhysical('guitar', rate, f, 1, 0.53, { hand: { open: chord[2], stroke: 'down', mute: false, take: 0 } }).slice(
		0,
		9600,
	)
	expect(Math.abs(20 * Math.log10(rms(live) / rms(written)))).toBeLessThan(1)
})

test('a flamenco guitar rattles under a hard nail, and a knock on its wood shakes strings no hand is on', async () => {
	const play = async (velocity, action) => {
		const g = await strum()
		g.pluck({ ...hit(2, 0, 2), velocity, stroke: 'down', along: 0, action })
		const x = g.render(9600)
		g.dispose()
		return rms(x.map((v, i) => (i ? v - x[i - 1] : 0))) / rms(x)
	}
	// The hardest swipe against a light one, on this guitar and on the other.
	expect((await play(0.6, 'low')) / (await play(0.24, 'low'))).toBeGreaterThan(1.3 * ((await play(0.6)) / (await play(0.24))))
	const knock = async (palm) => {
		const g = await strum()
		if (palm) g.damp(1, 0)
		g.shake(renderPhysical('golpe', rate, 0, 0, 0.8, {}, 7))
		const x = g.render(24000)
		g.dispose()
		return rms(x.slice(12000))
	}
	expect(await knock()).toBeGreaterThan(0)
	expect(await knock(true)).toBeLessThan(0.1 * (await knock()))
})

test('a hand that lands stops a rasgueado dead, and only from there', async () => {
	const play = async (hand) => {
		const g = await strum()
		for (let n = 0; n < 4; n++)
			for (let string = 0; string < 6; string++) g.pluck({ ...hit(string, n * 2600 + string * 260), stroke: 'down', along: 0 })
		if (hand) g.damp(1, 0.3)
		const samples = g.render(24000)
		g.dispose()
		return samples
	}
	const [free, stopped] = [await play(), await play(true)]
	const at = 0.3 * rate
	expect(stopped.slice(0, at)).toEqual(free.slice(0, at))
	const left = (seconds) =>
		20 * Math.log10(rms(stopped.slice(at + seconds * rate, at + seconds * rate + 1200)) / rms(stopped.slice(at - 2400, at)))
	if (process.env.SHOW) console.log([0.03, 0.05, 0.1, 0.15].map(left), Math.max(...free))
	expect(left(0.1)).toBeLessThan(-20)
})
