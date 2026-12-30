import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { physicalVoice, renderPhysical } from '../src/dsp.js'
import { setSongKey, transposeScore, transposeToken } from '../src/key.js'
import { HOLD_TOKEN, NOTE_TOKEN, compile, excerpt, parseKey } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { moveNote, stretchNote } from '../src/ui/draw.js'
import { columnOf } from '../src/ui/link.js'
import { paint } from '../src/ui/paint.js'
import { barText, cellsOf, place, record } from '../src/ui/record.js'
import { ruler, stepsOf } from '../src/ui/ruler.js'

const song = (bar, voice = 'flute glide=0.01', head = 'reverb 0\n') => `${head}voice a ${voice}\npattern A\na | ${bar} |\nloop A`

async function renderMono(text, seconds = 2.4) {
	const SR = 44100
	const s = compile(text)
	if (s.errors.length) throw new Error(s.errors.map((e) => e.msg).join('; '))
	const ctx = new OfflineAudioContext(2, Math.ceil(SR * seconds), SR)
	let breaths = 0
	const makeBuf = ctx.createBufferSource.bind(ctx)
	ctx.createBufferSource = () => (breaths++, makeBuf())
	const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
	const session = synth.session(s)
	for (const e of s.loop.events) session.play(e, 0.05 + e.t)
	const buf = await ctx.startRendering()
	const y = buf.getChannelData(0).slice()
	if (!y.every(Number.isFinite)) throw new Error('non-finite sample')
	const rms = (a, b) => {
		const i0 = Math.floor(a * SR),
			i1 = Math.floor(b * SR)
		let sum = 0
		for (let i = i0; i < i1; i++) sum += y[i] * y[i]
		return Math.sqrt(sum / Math.max(1, i1 - i0))
	}
	// Band energy across +-3% around center frequency (robust to vibrato FM sidebands)
	const band = (fc, a, b) => {
		const i0 = Math.floor(a * SR),
			i1 = Math.floor(b * SR),
			N = Math.max(1, i1 - i0)
		let e = 0
		const step = SR / N
		for (let f = fc * 0.97; f <= fc * 1.03; f += step) {
			const w = (2 * Math.PI * f) / SR
			const c = 2 * Math.cos(w)
			let s1 = 0,
				s2 = 0
			for (let i = i0; i < i1; i++) {
				const s0 = y[i] + c * s1 - s2
				s2 = s1
				s1 = s0
			}
			e += Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)
		}
		return Math.sqrt(e) / N
	}
	// Harmonic-to-fundamental ratio hypot(2f, 3f) / f
	const harmRatio = (f, a, b) => Math.hypot(band(f * 2, a, b), band(f * 3, a, b)) / Math.max(1e-9, band(f, a, b))
	// Pitch spread (cents std-dev over 10-cycle windows, rejecting breath-noise jitter)
	const pitchCentsStd = (a, b) => {
		const i0 = Math.floor(a * SR),
			i1 = Math.floor(b * SR)
		const xs = []
		for (let i = i0 + 1; i < i1; i++) {
			if (y[i - 1] <= 0 && y[i] > 0) xs.push(i - y[i] / (y[i] - y[i - 1]))
		}
		const freqs = []
		for (let i = 10; i < xs.length; i += 5) {
			const p = (xs[i] - xs[i - 10]) / 10
			if (p > 10 && p < 400) freqs.push(SR / p)
		}
		if (freqs.length < 4) return 0
		const mean = freqs.reduce((s, v) => s + v, 0) / freqs.length
		const cents = freqs.map((v) => 1200 * Math.log2(v / mean))
		return Math.sqrt(cents.reduce((s, c) => s + c * c, 0) / cents.length)
	}
	// Envelope modulation strength in [loHz, hiHz] relative to DC envelope over [a, b)
	const envMod = (a, b, loHz, hiHz) => {
		const hop = 147 // 300 Hz envelope frame rate
		const i0 = Math.floor(a * SR),
			i1 = Math.floor(b * SR)
		const env = []
		for (let i = i0; i + hop <= i1; i += hop) {
			let s = 0
			for (let k = 0; k < hop; k++) s += y[i + k] * y[i + k]
			env.push(Math.sqrt(s / hop))
		}
		const mean = env.reduce((s, v) => s + v, 0) / Math.max(1, env.length)
		if (mean < 1e-6) return 0
		const eSR = SR / hop
		let peak = 0
		for (let f = loHz; f <= hiHz; f += 0.5) {
			let re = 0,
				im = 0
			for (let n = 0; n < env.length; n++) {
				const ph = (2 * Math.PI * f * n) / eSR
				re += (env[n] - mean) * Math.cos(ph)
				im += (env[n] - mean) * Math.sin(ph)
			}
			peak = Math.max(peak, (2 * Math.hypot(re, im)) / env.length)
		}
		return peak / mean
	}
	return {
		breaths,
		earlyRms: rms(0.15, 0.45),
		midRms: rms(0.9, 1.2),
		lateRms: rms(1.6, 1.95),
		earlyHarm: harmRatio(783.99, 0.15, 0.45),
		midHarm: harmRatio(783.99, 0.9, 1.2),
		lateHarm: harmRatio(783.99, 1.6, 1.95),
		firstHalfVib: pitchCentsStd(0.2, 0.95),
		secondHalfVib: pitchCentsStd(1.3, 1.95),
		fullVib: pitchCentsStd(0.65, 1.9),
		flutterEarly: envMod(0.1, 0.5, 24, 31),
		flutterLate: envMod(0.7, 1.4, 24, 31),
		slurEarlyRms: rms(0.85, 1.1),
		slurLateRms: rms(1.7, 1.98),
		slurEarlyHarm: harmRatio(587.33, 0.85, 1.1),
		slurLateHarm: harmRatio(587.33, 1.7, 1.98),
	}
}

test('breath marks parse on notes and split holds, validate tags and flag unsupported marks', () => {
	const s = compile(song('G5<-------:novib --------:vib'))
	expect(s.errors).toEqual([])
	expect(s.loop.events).toHaveLength(1)
	expect(s.loop.events[0].d).toBeCloseTo(2)
	expect(s.loop.events[0].breath).toEqual([
		{ at: 0, d: 1, shape: '<', vib: 'novib', flutter: false, vel: 1 },
		{ at: 1, d: 1, shape: '', vib: 'vib', flutter: false, vel: 1 },
	])

	// unmarked flute notes and non-flute tracks get no breath payload
	expect(compile(song('G5---------------')).loop.events[0].breath).toBeUndefined()
	const oboe = compile(song('G5<-------:novib --------:flutter', 'oboe'))
	expect(oboe.errors.map((e) => e.word)).toEqual(['G5<-------:novib', '--------:flutter'])
	expect(oboe.loop.events[0].breath).toBeUndefined()

	// a trumpet keeps its breath marks: dsp.js reads the < and > as one rise and fall of pressure
	const horn = compile(song('Eb5<---- ----- >------', 'trumpet'))
	expect(horn.errors).toEqual([])
	expect(horn.loop.events[0].breath.map((b) => b.shape)).toEqual(['<', '', '>'])
	expect(compile(song('Eb5---------------', 'trumpet')).loop.events[0].breath).toBeUndefined()

	// unknown :mark errors cleanly
	const bad = compile(song('G5:bogus---------------'))
	expect(bad.errors).toHaveLength(1)
	expect(bad.errors[0].msg).toContain(':bogus')

	// % copies spans independently and = extends cleanly
	const rep = compile(song('C6---:flutter -------- .... | %'))
	expect(rep.errors).toEqual([])
	expect(rep.loop.events).toHaveLength(2)
	expect(rep.loop.events[1].breath).toEqual(rep.loop.events[0].breath)
	expect(rep.loop.events[1].breath).not.toBe(rep.loop.events[0].breath)

	const held = compile(song('G5<--------------- | ='))
	expect(held.errors).toEqual([])
	expect(held.loop.events).toHaveLength(1)
	expect(held.loop.events[0].d).toBeCloseTo(4)
	expect(held.loop.events[0].breath).toHaveLength(2)
})

test('excerpt trims breath spans to the cut window', () => {
	const whole = compile(song('G5<-------:novib --------:vib'))
	const cut = excerpt(
		whole.loop.events.map((e) => [e, e.t]),
		0,
		1.25,
	)
	expect(cut).toHaveLength(1)
	expect(cut[0].d).toBeCloseTo(1.25)
	expect(cut[0].breath.map((s) => [s.at, s.d])).toEqual([
		[0, 1],
		[1, 0.25],
	])
})

test('swell (<), taper (>) and messa di voce (<>) shape both loudness and upper harmonics', async () => {
	const swell = await renderMono(song('G5<---------------'))
	expect(swell.breaths).toBe(1)
	expect(20 * Math.log10(swell.lateRms / swell.earlyRms)).toBeGreaterThan(6)
	expect(swell.lateHarm).toBeGreaterThan(swell.earlyHarm * 1.8)

	const taper = await renderMono(song('G5>---------------'))
	expect(taper.breaths).toBe(1)
	expect(20 * Math.log10(taper.lateRms / taper.earlyRms)).toBeLessThan(-6)
	expect(taper.lateHarm).toBeLessThan(taper.earlyHarm * 0.6)

	const mdv = await renderMono(song('G5<>---------------'))
	expect(mdv.breaths).toBe(1)
	expect(mdv.midRms).toBeGreaterThan(mdv.earlyRms * 1.5)
	expect(mdv.midRms).toBeGreaterThan(mdv.lateRms * 1.5)
	expect(mdv.midHarm).toBeGreaterThan(mdv.earlyHarm * 1.5)
	expect(mdv.midHarm).toBeGreaterThan(mdv.lateHarm * 1.5)
})

test('vibrato switches cleanly between straight (:novib), default and expressive (:vib) on one breath', async () => {
	const novib = await renderMono(song('G5---------------:novib'))
	const plain = await renderMono(song('G5---------------'))
	const wide = await renderMono(song('G5---------------:vib'))
	expect(novib.fullVib).toBeLessThan(2)
	expect(plain.fullVib).toBeGreaterThan(novib.fullVib + 4)
	expect(wide.fullVib).toBeGreaterThan(plain.fullVib * 1.4)

	const shift = await renderMono(song('G5<-------:novib --------:vib'))
	expect(shift.breaths).toBe(1)
	expect(shift.firstHalfVib).toBeLessThan(2)
	expect(shift.secondHalfVib).toBeGreaterThan(10)
	expect(20 * Math.log10(shift.lateRms / shift.earlyRms)).toBeGreaterThan(6)
})

test('flutter-tongue rolls continuously on one breath without re-attacking and clears into pure tone', async () => {
	const fl = await renderMono(song('C6---:flutter -------- ....'))
	expect(fl.breaths).toBe(1)
	expect(fl.flutterEarly).toBeGreaterThan(0.18)
	expect(fl.flutterLate).toBeLessThan(0.05)
	expect(fl.flutterEarly).toBeGreaterThan(fl.flutterLate * 5)
})

test('a slurred phrase with a tapering landing note stays on one breath', async () => {
	const sl = await renderMono(song('Eb5- ~D5- ~C#5- ~D5>---------'))
	expect(sl.breaths).toBe(1)
	expect(20 * Math.log10(sl.slurLateRms / sl.slurEarlyRms)).toBeLessThan(-5)
	expect(sl.slurLateHarm).toBeLessThan(sl.slurEarlyHarm * 0.7)
})

test('a trumpet breath swells and relaxes in one render, cached apart from the unmarked note', () => {
	const rms = (x, a, b) => Math.sqrt(x.subarray(a * 44100, b * 44100).reduce((sum, v) => sum + v * v, 0) / ((b - a) * 44100))
	const note = (breath) => renderPhysical('trumpet', 44100, 622.25, 0.8, 0.8, { bright: 0.85, rel: 0.12, breath }, 7)
	const plain = note(null)
	const bloom = note([{ at: 0, d: 1, shape: '<>' }])
	expect(rms(bloom, 0.36, 0.44)).toBeGreaterThan(rms(bloom, 0.04, 0.12) * 2.5)
	expect(rms(bloom, 0.36, 0.44)).toBeGreaterThan(rms(bloom, 0.68, 0.76) * 2.5)
	// the top of the swell is as loud as the unmarked note, within 1 dB
	expect(Math.abs(20 * Math.log10(rms(bloom, 0.36, 0.44) / rms(plain, 0.36, 0.44)))).toBeLessThan(1)
	// marks a trumpet doesn't play leave the note exactly as it was
	expect(note([{ at: 0, d: 1, shape: '', vib: null, flutter: true }])).toEqual(plain)

	// each shape is its own cached buffer, and warming renders the shape the score will ask for
	const ctx = {
		sampleRate: 44100,
		createBuffer: (_, length) => ({ duration: length / 44100, getChannelData: () => new Float32Array(length) }),
		createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
	}
	const S = { ctx }
	const play = physicalVoice('trumpet')
	const swell = [{ at: 0, d: 1, shape: '<' }]
	play(S, null, 0, 0.8, 622.25, 0.8, { breath: null })
	play(S, null, 0, 0.8, 622.25, 0.8, { breath: swell })
	play(S, null, 0, 0.8, 622.25, 0.8, { breath: [{ at: 0, d: 1, shape: '>' }] })
	play(S, null, 0, 0.8, 622.25, 0.8, { breath: swell })
	expect(S.dsp.size).toBe(3)
})

// Seconds until `x` repeats best, from `at` seconds in, searched within a tone of `f`; as cents from it.
function centsAt(x, at, f) {
	const from = Math.round(at * 44100)
	let best = -1
	let found = 0
	for (let lag = Math.floor(44100 / (f * 1.12)); lag <= 44100 / (f * 0.89); lag++) {
		let ab = 0
		let aa = 0
		let bb = 0
		for (let i = from; i < from + 900; i++) {
			ab += x[i] * x[i + lag]
			aa += x[i] ** 2
			bb += x[i + lag] ** 2
		}
		const r = ab / Math.sqrt(aa * bb)
		if (r > best) [best, found] = [r, lag]
	}
	return 1200 * Math.log2(44100 / found / f)
}

test('a trumpet scoops into a note and starts to sing late, each only when marked', () => {
	const late = compile(song('F4!:novib------- --------:vib', 'trumpet'))
	expect(late.errors).toEqual([])
	expect(late.loop.events[0].breath.map((b) => b.vib)).toEqual(['novib', 'vib'])
	const scooped = compile(song('F4!:scoop---------------', 'trumpet'))
	expect(scooped.errors).toEqual([])
	expect(scooped.loop.events[0].scoop).toBe(true)
	expect(compile(song('F4---------------', 'trumpet')).loop.events[0]).not.toHaveProperty('scoop')

	for (const [bar, inst] of [
		['F4:scoop---------------', 'flute'],
		['F4------- --------:scoop', 'trumpet'],
		['F4- ~A4:scoop-------------', 'trumpet'],
		['F4------- --------:flutter', 'trumpet'],
		['F4------- --------:vib', 'sax'],
	])
		expect(compile(song(bar, inst)).errors).toHaveLength(1)

	const f = 349.23
	const note = (p) => renderPhysical('trumpet', 44100, f, 2, 0.8, { bright: 1, rel: 0.12, ...p }, 7)
	const plain = note({})
	const scoop = note({ scoop: true })
	expect(centsAt(plain, 0.06, f)).toBeGreaterThan(-20)
	expect(centsAt(scoop, 0.06, f)).toBeLessThan(-40)
	expect(Math.abs(centsAt(scoop, 0.3, f))).toBeLessThan(12)

	const spans = (after) => [
		{ at: 0, d: 0.8, shape: '', vib: 'novib' },
		{ at: 0.8, d: 1.2, shape: '', vib: after },
	]
	const straight = note({ breath: spans('novib') })
	const sung = note({ breath: spans('vib') })
	// one breath: the same note up to the mark, then it sways
	expect(sung.slice(0, 35000)).toEqual(straight.slice(0, 35000))
	const sway = (x) => {
		const c = Array.from({ length: 20 }, (_, i) => centsAt(x, 1.4 + i * 0.02, f))
		return Math.max(...c) - Math.min(...c)
	}
	expect(sway(sung)).toBeGreaterThan(sway(straight) + 15)
})

test('The Fourth Tumbler compiles cleanly with its three flute breath gestures and keeps comparisons intact', () => {
	const text = readFileSync(new URL('../music/the-fourth-tumbler.song', import.meta.url), 'utf8')
	const s = compile(text)
	expect(s.errors).toEqual([])
	const fluteIdx = s.voices.findIndex((v) => v.name === 'flute')
	const fluteEvents = s.loop.events.filter((e) => e.v === fluteIdx)
	const shaped = fluteEvents.filter((e) => e.breath)
	expect(shaped).toHaveLength(3)
	expect(shaped.some((e) => e.breath.some((b) => b.shape === '>'))).toBe(true)
	expect(shaped.some((e) => e.breath.some((b) => b.shape === '<' && b.vib === 'novib') && e.breath.some((b) => b.vib === 'vib'))).toBe(true)
	expect(shaped.some((e) => e.breath.some((b) => b.flutter))).toBe(true)

	// the trumpet's one exposed note is a single breath that blooms and relaxes
	const hornIdx = s.voices.findIndex((v) => v.name === 'horn')
	const blooms = s.loop.events.filter((e) => e.v === hornIdx && e.breath)
	expect(blooms.map((e) => [e.m, e.breath.map((b) => b.shape)])).toEqual([[[75], ['<>']]])
})

test('shared note/hold tokens accept only real breath marks and reject arbitrary :words', () => {
	for (const ok of ['G5<-------:novib', '~D5>---------', 'C6---:flutter', 'F5!:scoop---', 'G5<>---', 'G5:vib'])
		expect(NOTE_TOKEN.test(ok)).toBe(true)
	for (const ok of ['--------:vib', '<----', '----:flutter', '----']) expect(HOLD_TOKEN.test(ok)).toBe(true)
	for (const bad of ['G5:bogus---', 'G5:vibrato---', 'G5:flz---', '----:nope', '----:vibrato']) {
		expect(NOTE_TOKEN.test(bad)).toBe(false)
		expect(HOLD_TOKEN.test(bad)).toBe(false)
	}
})

test('The Fourth Tumbler round-trips through key transpose, beat ruler, link, paint, draw and record', () => {
	const text = readFileSync(new URL('../music/the-fourth-tumbler.song', import.meta.url), 'utf8')
	const lines = text.split('\n')

	// Transpose Gm -> Am -> Gm preserves exact breath marks and split holds
	const inAm = setSongKey(text, 'Am')
	expect(compile(inAm).errors).toEqual([])
	expect(inAm).toContain('Eb5- ~D5- ~C#5- ~D5>---------'.replace('Eb5', 'F5').replaceAll('D5', 'E5').replace('C#5', 'D#5'))
	expect(inAm).toContain('A5<-------:novib --------:vib')
	expect(inAm).toContain('D6---:flutter -------- C6- A#5-')
	const back = transposeScore(inAm, -2, parseKey('Gm'))
	expect(compile(back).errors).toEqual([])
	expect(back).toContain('Eb5- ~D5- ~Db5- ~D5>---------')
	expect(back).toContain('G5<-------:novib --------:vib')
	expect(back).toContain('C6---:flutter -------- Bb5- Ab5-')
	expect(transposeToken('G5:bogus---', 2, false)).toBe('G5:bogus---')

	// Beat ruler counts 16 exact steps on all three expressive bars with no short/long warnings
	for (const bar of ['Eb5- ~D5- ~C#5- ~D5>---------', 'G5<-------:novib --------:vib', 'C6---:flutter -------- Bb5- Ab5-']) {
		expect(stepsOf(bar, false)).toHaveLength(16)
		const pos = text.indexOf(bar)
		const r = ruler(text, pos + 2)
		expect(r.marks.filter((m) => m.cls === 'tick')).toHaveLength(4)
		expect(r.marks.some((m) => m.cls === 'short' || m.cls === 'long')).toBe(false)
	}
	expect(stepsOf('G5:bogus--- ....', false)).toHaveLength(4)

	// Roll-to-score navigation lands on exact columns past marked notes and split holds
	const revealLine = lines.find((l) => l.includes('C6---:flutter'))
	expect(revealLine.slice(columnOf(revealLine, 0, 12, false), columnOf(revealLine, 0, 12, false) + 4)).toBe('Bb5-')
	expect(revealLine.slice(columnOf(revealLine, 0, 14, false), columnOf(revealLine, 0, 14, false) + 4)).toBe('Ab5-')
	const bridgeLine = lines.find((l) => l.includes('G5<-------:novib'))
	expect(bridgeLine.slice(columnOf(bridgeLine, 0, 8, false), columnOf(bridgeLine, 0, 8, false) + 12)).toBe('--------:vib')

	// Syntax colouring highlights real breath marks as opt, never arbitrary :words, preserving every char
	for (const l of lines)
		expect(
			paint(l, ['flute'])
				.map((p) => p[1])
				.join(''),
		).toBe(l)
	const painted = paint('flute | G5<-------:novib --------:vib | C6---:flutter G5:bogus--- |', ['flute'])
	expect(painted.filter(([k]) => k === 'opt').map(([, t]) => t)).toEqual(['<', ':novib', ':vib', ':flutter'])

	// Roll draw preserves split holds and exact marks when moving, stretching or editing neighbours
	const compiled = compile(text)
	const bridgeSec = compiled.loop.sections.findIndex((s) => s.name === 'bridge')
	const moved = moveNote(
		text,
		compiled,
		{ tl: 'loop', i: bridgeSec, off: 0, b: 0, st: 0 },
		{ tl: 'loop', i: bridgeSec, off: 0, b: 0, st: 0 },
		'flute',
		2,
		parseKey('Gm'),
	)
	expect(compile(moved.text).errors).toEqual([])
	expect(moved.text).toContain('A5<-------:novib --------:vib')

	const revealSec = compiled.loop.sections.findIndex((s) => s.name === 'reveal')
	const movedNeighbour = moveNote(
		text,
		compiled,
		{ tl: 'loop', i: revealSec, off: 0, b: 0, st: 12 },
		{ tl: 'loop', i: revealSec, off: 0, b: 0, st: 12 },
		'flute',
		-2,
		parseKey('Gm'),
	)
	expect(compile(movedNeighbour.text).errors).toEqual([])
	expect(movedNeighbour.text).toContain('C6---:flutter -------- Ab5- Ab5-')

	const cutFlutter = stretchNote(text, compiled, { tl: 'loop', i: revealSec, off: 0, b: 0, st: 0 }, 'flute', 6)
	expect(compile(cutFlutter.text).errors).toEqual([])
	expect(cutFlutter.text).toContain('C6---:flutter --')

	// Record round-trips exact marks & split holds, and cleanly edits or clears them
	for (const bar of [
		'Eb5- ~D5- ~C#5- ~D5>---------',
		'G5<-------:novib --------:vib',
		'C6---:flutter -------- Bb5- Ab5-',
		'G5:flutter--- -------- ....',
	])
		expect(barText(cellsOf(bar, 16), 4)).toBe(` ${bar} `)
	const revealStart = compiled.intro.dur + compiled.loop.sections[revealSec].start
	const recTail = record(text, compiled, { voice: 'flute', from: revealStart + 14 * 0.125, to: revealStart + 16 * 0.125, note: 'G5' })
	expect(compile(recTail.text).errors).toEqual([])
	expect(recTail.text).toContain('C6---:flutter -------- Bb5- G5-')
	const recOver = record(text, compiled, { voice: 'flute', from: revealStart, to: revealStart + 2 * 0.125, note: 'D6' })
	expect(compile(recOver.text).errors).toEqual([])
	expect(recOver.text).toContain('D6- .. .... .... Bb5- Ab5-')
	expect(barText(place(cellsOf('G5<-------:novib --------:vib', 16), 0, 1, 'B5', true), 4)).toBe(' G5+B5<-------:novib --------:vib ')

	// On-screen Guide documents the breath marks and links natively to The Fourth Tumbler
	const guide = readFileSync(new URL('../src/ui/guide.jsx', import.meta.url), 'utf8')
	for (const piece of [':novib', ':vib', ':flutter', 'G5&lt;-------:novib --------:vib', '?song=the-fourth-tumbler'])
		expect(guide).toContain(piece)
})
