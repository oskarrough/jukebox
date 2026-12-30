import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile, excerpt } from '../src/score.js'
import { createSynth } from '../src/synth.js'

const song = (bar, voice = 'flute glide=0.01', head = '') => `${head}voice a ${voice}\npart A\na | ${bar} |\norder A`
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
	expect(runs(song('C5------- ~D5-------').replace('order A', 'order A*2'))).toEqual([0, 1, 0, 1])
})

// Counts the envelopes (one gain automation from zero each) and breaths a
// session starts, and the pitches it moves to.
async function played(events, voices) {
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
	const session = createSynth(ctx, ctx.destination, { strict: true }).session({ voices })
	for (const e of events) session.play(e, 0.1 + e.t)
	const wav = (await ctx.startRendering()).getChannelData(0).slice()
	return { breaths, pitches, sound: wav.some((x) => x !== 0) && wav.every(Number.isFinite) }
}

test('a slur is one breath that changes pitch, also when joined mid-phrase', async () => {
	const text = song('C5--- ~D5--- ~C5--- ....')
	const { voices, loop } = compile(text)
	expect(await played(loop.events, voices)).toEqual({ breaths: 1, pitches: [587, 523], sound: true })
	expect(await played(loop.events.slice(1), voices)).toEqual({ breaths: 1, pitches: [587, 523], sound: true })
	// a copy is that note alone
	const alone = loop.events.map((e) => ({ ...e }))
	expect((await played(alone, voices)).breaths).toBe(3)
})

test('a window cut out of a slur is one breath that ends with the window', async () => {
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
	// copied once more, as the preview's player does
	const cutNotes = cut.map((e) => ({ ...e }))
	expect(await played(cutNotes, whole.voices)).toEqual({ breaths: 1, pitches: [587, 659], sound: true })
})
