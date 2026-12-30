import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OPTIONS, compile, parse } from '../src/score.js'
import { OfflineAudioContext } from 'node-web-audio-api'
import { openingNotes, physicalDrum, renderPhysical, storePhysical } from '../src/dsp.js'
import { createSynth, mtof } from '../src/synth.js'
import { HINTS } from '../src/ui/hints.js'

const SR = 44100
const rms = (x, a, b) => Math.hypot(...x.subarray(Math.round(a * SR), Math.round(b * SR))) / Math.sqrt((b - a) * SR)
const dB = (x) => 20 * Math.log10(x)
// Level of the line nearest `f` Hz between `a` and `b` seconds.
function line(x, a, b, f) {
	let best = 0
	for (let d = -10; d <= 10; d += 2) {
		let re = 0
		let im = 0
		const i0 = Math.round(a * SR)
		const n = Math.round((b - a) * SR)
		for (let i = 0; i < n; i++) {
			const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
			re += w * x[i0 + i] * Math.cos((2 * Math.PI * (f + d) * i) / SR)
			im += w * x[i0 + i] * Math.sin((2 * Math.PI * (f + d) * i) / SR)
		}
		best = Math.max(best, Math.hypot(re, im))
	}
	return best
}

test('spot is a snare and tom option, off unless asked for, and explained', () => {
	expect(OPTIONS).toContain('spot')
	expect(HINTS.spot).toBeTruthy()
	const song = (voice) => parse(`tempo 120\nvoice s ${voice}\npattern A\ns | x... |\nloop A`)
	expect(song('asnare').song.voiceMap.s.spot).toBeNull()
	expect(song('asnare spot=0').song.voiceMap.s.spot).toBe(0)
	expect(song('asnare spot=1.5').errors[0].msg).toBe('spot takes 0 to 1, the centre of the head to its rim')
	expect(song('atom spot=0.5').song.voiceMap.s.spot).toBe(0.5)
	expect(song('akick spot=0.5').errors[0].msg).toContain('only asnare')
})

test('placed hits are their own renders; an unplaced snare lands between centre and rim', () => {
	const made = []
	const ctx = {
		sampleRate: SR,
		createBuffer: (_, length) => {
			const data = new Float32Array(length)
			made.push(data)
			return { duration: length / SR, getChannelData: () => data }
		},
		createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
	}
	const S = { ctx }
	const hit = physicalDrum('asnare')
	hit(S, null, 0, 0.8)
	hit(S, null, 0, 0.8, { spot: null })
	hit(S, null, 0, 0.8, { spot: 0 })
	hit(S, null, 0, 0.8, { spot: 1 })
	hit(S, null, 0, 0.8, { spot: 0.99 })
	expect(S.dsp.size).toBe(3)
	const [plain, centre, rim] = made
	// the breathing pair near 184 and 229 Hz, and the rocking pair near 301 and 316 that a centre hit leaves alone
	const both = (hit, low, high) => Math.max(line(hit, 0, 0.3, low), line(hit, 0, 0.3, high))
	const rock = (hit) => dB(both(hit, 301, 316) / both(hit, 184, 229))
	expect(rock(rim)).toBeGreaterThan(-3)
	expect(rock(centre)).toBeLessThan(-20)
	expect(rock(plain)).toBeLessThan(rock(rim))
	expect(rock(plain)).toBeGreaterThan(rock(centre) + 10)
	// the same stroke is quieter by the rim
	expect(dB(rms(centre, 0, 0.4) / rms(rim, 0, 0.4))).toBeGreaterThan(2)
	// A tom uses the same cache rule but keeps its long ring.
	const tom = physicalDrum('atom')
	const T = { ctx }
	tom(T, null, 0, 0.8)
	tom(T, null, 0, 0.8, { spot: 1 })
	tom(T, null, 0, 0.8, { spot: 0 })
	tom(T, null, 0, 0.8, { spot: 0.99 })
	expect(T.dsp.size).toBe(3)
	const [oldTom, rimTom, centreTom] = made.slice(3)
	const ring = (hit) => dB(line(hit, 0, 0.6, 161) / line(hit, 0, 0.6, 105))
	expect(ring(oldTom)).toBeLessThan(-30)
	expect(ring(centreTom)).toBeLessThan(-30)
	expect(ring(rimTom)).toBeGreaterThan(-5)
})

test('the snare fixture keeps a halfway hit within 2.5 dB of an unplaced one', async () => {
	const song = compile(readFileSync(new URL('./fixtures/snare-spot.song', import.meta.url), 'utf8'))
	expect(song.errors).toEqual([])
	const audio = new OfflineAudioContext(2, SR * song.loop.dur, SR)
	const synth = createSynth(audio, audio.destination, { strict: true })
	synth.out.gain.value = 0.6
	// Prepare all the hits as one chord, using the same strike jitter as snare_at in
	// dsp/drums.blood. Otherwise earlier tests choose a different stick for each spot.
	const events = song.loop.events.map((e) => ({ ...e, t: 0 }))
	for (const [key, [name, sr, f, d, v, p]] of openingNotes(synth.S, { ...song, loop: { events } }, mtof)) {
		storePhysical(synth.S, key, renderPhysical(name, sr, f, d, v, p, 51))
	}
	const prepared = synth.S.dsp.size
	const session = synth.session(song)
	for (const e of song.loop.events) session.play(e, e.t)
	expect(synth.S.dsp.size).toBe(prepared)
	const left = (await audio.startRendering()).getChannelData(0).slice()
	// bars of 2.5 s: unplaced, centre, halfway, rim
	const bar = (n) => rms(left, n * 2.5, n * 2.5 + 2.5)
	expect(Math.abs(dB(bar(2) / bar(0)))).toBeLessThan(2.5)
	expect(dB(bar(1) / bar(3))).toBeGreaterThan(2)
	const both = (from, low, high) => Math.max(line(left, from, from + 0.3, low), line(left, from, from + 0.3, high))
	const rock = (from) => dB(both(from, 301, 316) / both(from, 184, 229))
	expect(rock(7.5)).toBeGreaterThan(-3)
	expect(rock(2.5)).toBeLessThan(-18)
})

test('the same hand never lands the same snare stroke twice running, however far apart', () => {
	const audio = new OfflineAudioContext(1, 1, SR)
	const S = { ctx: audio }
	const make = audio.createBufferSource.bind(audio)
	let source
	audio.createBufferSource = () => {
		source = make()
		return source
	}
	const hit = physicalDrum('asnare')
	const hand = audio.createGain()
	const stroke = (t, out = hand) => {
		hit(S, out, t, 0.8)
		return source.buffer
	}
	const one = stroke(0)
	expect(stroke(0.05, audio.destination)).toBe(one)
	const two = stroke(0.1)
	expect(two).not.toBe(one)
	expect(stroke(0.2)).not.toBe(two)
	const late = stroke(0.9)
	expect(late).not.toBe(one)
	expect(stroke(5)).not.toBe(late)
	expect(S.dsp.size).toBe(1)
})
