import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { prepareOpening } from '../src/opening.js'
import { begin, feed, synthFor } from '../src/player.js'
import { compile } from '../src/score.js'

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
