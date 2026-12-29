import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { compile, excerpt } from '../src/score.js'

const song = (bar, voice = 'flute glide=0.01', head = '') => `${head}voice a ${voice}\npattern A\na | ${bar} |\nloop A`
const runs = (text) => compile(text).loop.events.map((e) => e.slur?.i ?? null)

test('touching ~ flute notes share a run, and every note stays an event', () => {
	const s = compile(song('C5--- ~D5--- ~Eq5--- ~C5---'))
	expect(s.errors).toEqual([])
	expect(s.loop.events.map((e) => e.slur.i)).toEqual([0, 1, 2, 3])
	expect(new Set(s.loop.events.map((e) => e.slur.run)).size).toBe(1)
	expect({ ...s.loop.events[1] }.slur).toBeUndefined()
})

test('rests, chords, plain notes, other sounds and new patterns break a slur', () => {
	expect(runs(song('C5--- .... ~D5--- ~E5---'))).toEqual([null, 0, 1])
	expect(runs(song('C5--- D5--- ~C5+E5--- ~D5---'))).toEqual([null, null, null, null])
	expect(runs(song('C5------- ~D5-------', 'oboe'))).toEqual([null, null])
	expect(runs(song('C5------- ~D5-------').replace('loop A', 'loop A*2'))).toEqual([0, 1, 0, 1])
})

// Counts the envelopes (one gain automation from zero each) and breaths a
// session starts, and the pitches it moves to.
function played(events, voices) {
	const code = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { createSynth } from './src/synth.js'
		const ctx = new OfflineAudioContext(2, 44100 * 4, 44100)
		let breaths = 0
		const make = ctx.createBufferSource.bind(ctx)
		ctx.createBufferSource = () => (breaths++, make())
		const pitches = []
		const osc = ctx.createOscillator.bind(ctx)
		ctx.createOscillator = () => {
			const o = osc()
			const ramp = o.frequency.exponentialRampToValueAtTime.bind(o.frequency)
			o.frequency.exponentialRampToValueAtTime = (f, t) => (o.type === 'triangle' && pitches.push(Math.round(f)), ramp(f, t))
			return o
		}
		const session = createSynth(ctx, ctx.destination, { strict: true }).session({ voices: ${JSON.stringify(voices)} })
		for (const e of ${events}) session.play(e, 0.1 + e.t)
		const wav = (await ctx.startRendering()).getChannelData(0)
		console.log(JSON.stringify({ breaths, pitches, sound: wav.some((x) => x !== 0) && wav.every(Number.isFinite) }))
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	return JSON.parse(r.stdout)
}

test('a slur is one breath that changes pitch, also when joined mid-phrase', () => {
	const text = song('C5--- ~D5--- ~C5--- ....')
	const load = `(await import('./src/score.js')).compile(${JSON.stringify(text)}).loop.events`
	const { voices } = compile(text)
	expect(played(load, voices)).toEqual({ breaths: 1, pitches: [587, 523], sound: true })
	expect(played(`${load}.slice(1)`, voices)).toEqual({ breaths: 1, pitches: [587, 523], sound: true })
	// a copy is that note alone
	expect(played(`${load}.map((e) => ({ ...e }))`, voices).breaths).toBe(3)
})

test('a window cut out of a slur is one breath that ends with the window', () => {
	const text = song('C5--- ~D5--- ~E5--- ~F5---')
	const whole = compile(text)
	const step = 60 / 120 / 4
	// from inside the D to inside the E
	const [a, b] = [3 * step, 10 * step]
	const entries = whole.loop.events.map((e) => [e, e.t])
	const cut = excerpt(entries, a, b)
	expect(cut.map((e) => e.slur.i)).toEqual([0, 1])
	const end = Math.max(...cut.map((e) => e.t + e.d))
	expect(end).toBeCloseTo(b - a)
	expect(whole.loop.events.map((e) => e.slur.run.length)).toEqual([4, 4, 4, 4])
	const load = `(await import('./src/score.js')).compile(${JSON.stringify(text)}).loop.events`
	// copied once more, as the preview's player does
	const cutNotes = `(await import('./src/score.js')).excerpt(${load}.map((e) => [e, e.t]), ${a}, ${b}).map((e) => ({ ...e }))`
	expect(played(cutNotes, whole.voices)).toEqual({ breaths: 1, pitches: [587, 659], sound: true })
})
