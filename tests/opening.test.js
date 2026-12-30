import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { renderPhysical } from '../src/dsp.js'
import { prepareOpening } from '../src/opening.js'
import { AHEAD, begin, feed, join, synthFor } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'

const rate = 44100
for (const [name, voices] of [
	['midnight-octet', ['akick', 'ride', 'upright', 'vibes']],
	['nocturne-in-g-minor', ['piano']],
]) {
	test(`${name}: the first chord is cached, struck together and not repeated after a late poll`, async () => {
		const song = compile(readFileSync(`music/${name}.song`, 'utf8'))
		const ctx = new OfflineAudioContext(1, rate / 4, rate)
		const synth = synthFor(ctx, ctx.destination)
		const opening = prepareOpening(synth.S, song)
		expect(await opening.ready).toBe(true)
		expect(prepareOpening(synth.S, song)).toBeNull()
		const before = new Map(synth.S.dsp)
		// Simulate preparation taking 95 ms. The downbeat is relative to the
		// end of session setup, not the press or the next scheduler poll.
		let now = 0
		const clock = new Proxy(ctx, { get: (t, k) => (k === 'currentTime' ? now : t[k].bind(t)) })
		const hits = []
		const session = synth.session
		synth.session = (...args) => {
			const s = session(...args)
			const play = s.play
			s.play = (e, at) => {
				hits.push([song.voices[e.v].inst, at])
				play(e, at)
			}
			now = 0.095
			return s
		}
		const p = begin(synth, clock, { kind: 'radio' }, song)
		expect(p.start).toBe(now + 0.05)
		p.level.gain.value = 1
		feed(p, p.start, now)
		feed(p, p.start + 0.045, now + 0.095)
		expect(hits).toEqual(voices.map((inst) => [inst, p.start]))
		expect(synth.S.dsp.size).toBe(before.size)
		for (const [key, buffer] of before) expect(synth.S.dsp.get(key)).toBe(buffer)
		const wave = (await ctx.startRendering()).getChannelData(0)
		const first = wave.findIndex((v) => Math.abs(v) > 0.00001) / rate
		expect(first).toBeGreaterThanOrEqual(p.start)
		expect(first).toBeLessThan(p.start + 0.025)
	})
}

test('no worker for native sounds, or for physical sounds that enter later', () => {
	const song = compile('voice a sine\nvoice b piano\npattern A\na | C4 ............... |\nb | . D4 .............. |\nloop A')
	expect(song.errors).toEqual([])
	expect(prepareOpening({ ctx: { sampleRate: rate } }, song)).toBeNull()
})

test('streaming lookahead keeps Rain Check (including motor vibes and roof) off the main thread within the memory cap', () => {
	const prevWorker = globalThis.Worker
	const jobs = []
	globalThis.Worker = class {
		constructor() {
			this.terminated = false
		}
		postMessage(msg) {
			if (this.terminated || !msg || Array.isArray(msg) || msg.pageDsp) return
			jobs.push({ worker: this, msg })
		}
		terminate() {
			this.terminated = true
		}
	}
	const flush = () => {
		while (jobs.length) {
			const { worker, msg } = jobs.shift()
			if (worker.terminated) continue
			worker.onmessage?.({ data: { job: msg.job, key: msg.key, samples: renderPhysical(...msg.args) } })
		}
	}
	const param = () => ({
		value: 0,
		setValueAtTime() {},
		linearRampToValueAtTime() {},
		exponentialRampToValueAtTime() {},
		setTargetAtTime() {},
		cancelScheduledValues() {},
	})
	const node = () => ({
		gain: param(),
		frequency: param(),
		Q: param(),
		detune: param(),
		pan: param(),
		delayTime: param(),
		offset: param(),
		threshold: param(),
		knee: param(),
		ratio: param(),
		attack: param(),
		release: param(),
		connect(x) {
			return x
		},
		disconnect() {},
		start() {},
		stop() {},
		setPeriodicWave() {},
	})
	let now = 0
	const ctx = {
		get currentTime() {
			return now
		},
		sampleRate: rate,
		createGain: node,
		createBiquadFilter: node,
		createOscillator: node,
		createStereoPanner: node,
		createDelay: node,
		createDynamicsCompressor: node,
		createConvolver: node,
		createWaveShaper: node,
		createConstantSource: node,
		createPeriodicWave: () => ({}),
		createBufferSource: node,
		createBuffer(ch, len, sr) {
			const data = Array.from({ length: ch }, () => new Float32Array(len))
			return {
				numberOfChannels: ch,
				length: len,
				sampleRate: sr,
				duration: len / sr,
				getChannelData: (c) => data[c],
				copyToChannel: (src, c) => data[c].set(src),
			}
		},
	}
	try {
		const synth = createSynth(ctx, ctx.createGain())
		const compiled = compile(readFileSync('music/rain-check.song', 'utf8'))
		const place = join(compiled, 0, 0.05)
		const p = { song: compiled, session: synth.session(compiled), ...place }
		p.session.prepare(compiled, place.start, place.cue, 0)
		// Multiple upcoming notes are pipelined into the worker without waiting on main-thread round-trips.
		expect(jobs.length).toBeGreaterThan(1)
		flush()
		let misses = 0
		let peakBytes = 0
		const total = compiled.intro.dur + compiled.loop.dur * 1.15
		for (let t = 0; t <= total; t += 0.1) {
			now = t
			flush()
			const before = new Set(synth.S.dsp?.keys() || [])
			feed(p, t + AHEAD, t)
			for (const k of synth.S.dsp?.keys() || []) if (!before.has(k)) misses++
			peakBytes = Math.max(peakBytes, synth.S.dspBytes || 0)
		}
		expect(misses).toBe(0)
		expect(peakBytes).toBeLessThanOrEqual(48 * 1024 * 1024)
		expect([...synth.S.dsp.keys()].some((k) => k.startsWith('vibes:'))).toBe(true)
		p.session.stop()
		expect(synth.S.dspPins?.size ?? 0).toBe(0)
		synth.S.dspWork?.worker?.terminate()
		clearTimeout(synth.S.dspWork?.idleTimer)
	} finally {
		globalThis.Worker = prevWorker
	}
}, 20000)
