// Sweep under a host's own sounds, silently: pressed through its own pointer and stepped as Jam steps it, then its own
// filter over the jukebox's real strings offline.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import sweep from '../jam/src/instruments/sweep.js'
import { SLOTS, val } from '../jam/src/instruments/lib/util.js'

const DUR = 0.125
const STEPS = 16
const AHEAD = 0.05

// A param or node that remembers what it was asked; making an oscillator is an error.
const param = (value) => {
	const calls = []
	const p = { value, calls }
	for (const name of ['setValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) p[name] = (...a) => calls.push([name, ...a])
	return p
}
function setup({ playing = true, ...more } = {}) {
	const filters = []
	const audio = {
		currentTime: 0,
		sampleRate: 100,
		createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }), // the kit's noise
		createBiquadFilter: () => (filters.push({ frequency: param(0), Q: param(0), connect() {} }), filters.at(-1)),
		createGain: () => ({ gain: param(1), connect() {} }),
	}
	const clock = {
		steps: STEPS,
		stepDur: DUR,
		startTime: 0,
		playing,
		now: () => audio.currentTime,
		pos: () => (audio.currentTime / DUR) % STEPS,
	}
	const params = Object.fromEntries(Object.entries(sweep.params).map(([k, spec]) => [k, val(spec)]))
	const notes = []
	const host = { as: 'held' }
	const surface = sweep.create({
		audio,
		clock,
		params,
		interpretation: () => host.as,
		holdNote(start) {
			const note = { start, sets: [], ends: [] }
			notes.push(note)
			return { set: (changes, time) => note.sets.push({ ...changes, time }), end: (time) => note.ends.push(time) }
		},
		...more,
	})
	let next = 0
	const until = (time) => {
		for (; next * DUR - AHEAD <= time; next++) {
			audio.currentTime = Math.max(0, next * DUR - AHEAD)
			surface.step(next % STEPS, next * DUR, DUR)
		}
		audio.currentTime = time
	}
	const point = (type, x, y, more) => surface.pointer({ type, x, y, w: 400, h: 400, ...more })
	const live = () => notes.filter((n) => !n.ends.length)
	return { audio, clock, params, surface, notes, filters, host, until, point, live }
}
const moves = (f) => ({ auto: Array.from({ length: SLOTS }, (_, s) => f(s)) })

test('an empty sheet holds nothing and makes no filter', () => {
	const { notes, filters, until } = setup()
	until(4)
	expect([notes.length, filters.length]).toEqual([0, 0])
})

test('a minute of moving is three notes and one filter, bent only by a new chord', () => {
	const { surface, notes, filters, until, point, live } = setup()
	point('down', 0.5, 0.5)
	for (let i = 1; i < 200; i++) {
		until(i * 0.01)
		point('move', 0.5 + 0.4 * Math.sin(i / 9), 0.5 + 0.4 * Math.cos(i / 7))
	}
	point('up', 0.5, 0.5)
	expect(surface.state.auto.filter(Boolean).length).toBeGreaterThan(SLOTS * 0.9)
	until(60)
	expect([notes.length, live().length, filters.length]).toEqual([3, 3, 1])
	expect(notes[0].sets.length).toBeGreaterThan(0)
	for (const n of notes) for (const { time, ...changes } of n.sets) expect(Object.keys(changes)).toEqual(['midi'])
})

test('your hand drops moves already sent ahead, and is where the filter goes', () => {
	const { surface, filters, until, point } = setup()
	surface.setState(moves(() => [0.9, 0]))
	until(0.5)
	const { calls } = filters[0].frequency
	const before = calls.length
	point('down', 1, 0)
	expect(calls.slice(before)).toEqual([
		['cancelScheduledValues', 0.5],
		['setTargetAtTime', expect.closeTo(60 * 2 ** 7.5), 0.5, 0.015],
	])
	until(1)
	expect(calls.length).toBe(before + 2) // nothing replays under your finger
})

test('clearing, rubbing it all out, Stop, another sound and disposal let go of all three, once', () => {
	const ways = {
		clear: ({ surface }) => surface.clear(),
		pause: ({ surface }) => surface.pause(),
		dispose: ({ surface }) => surface.dispose(),
		rub: ({ point }) => {
			point('down', 0, 0.5, { alt: true })
			point('move', 1, 0.5, { alt: true })
			point('up', 1, 0.5, { alt: true })
		},
		sound: ({ host, until }) => {
			host.as = 'struck'
			until(1.2)
		},
	}
	for (const way of Object.values(ways)) {
		const s = setup()
		s.surface.setState(moves((i) => (i % 2 ? [0.3, 0.5] : null)))
		s.until(1)
		expect(s.live().length).toBe(3)
		way(s)
		way(s)
		expect(s.notes.map((n) => n.ends.length)).toEqual([1, 1, 1])
	}
	const { surface, point, live } = setup()
	point('down', 0.5, 0.5)
	surface.clear()
	point('move', 0.6, 0.5)
	expect([live().length, surface.state.auto.some(Boolean)]).toEqual([0, false])
})

test('after Stop the next step takes it up again through a new filter; stopped, it sounds only under your finger', () => {
	const { surface, clock, notes, filters, until, point, live } = setup()
	surface.setState(moves(() => [0.3, 0.5]))
	until(1)
	clock.playing = false
	surface.pause()
	for (const end of ['up', 'cancel']) {
		point('down', 0.5, 0.5)
		expect(live().length).toBe(3)
		point(end, 0.5, 0.5)
		expect(live().length).toBe(0)
	}
	point('down', 0.5, 0.5)
	point('cancel', 0.5, 0.5, { alt: true })
	expect(live().length).toBe(0)
	clock.playing = true
	until(1.5)
	expect([notes.length, live().length, filters.length]).toEqual([15, 3, 5])
})

test("the host's chord is the one held, and a rest lets go", () => {
	const chord = (abs) => (abs < 8 ? { tones: [50, 53, 57, 60, 64] } : abs < 12 ? null : { tones: [48, 52, 55, 59, 62] })
	const { surface, params, notes, until, live } = setup({ chord })
	params.octave = 0
	surface.setState(moves(() => [0.3, 0.5]))
	until(0.8)
	expect(notes.map((n) => n.start.midi)).toEqual([50, 53, 57])
	until(1.2)
	expect(live()).toEqual([])
	until(1.6)
	expect(live().map((n) => n.start.midi)).toEqual([48, 52, 55])
})

// The jukebox's own strings through Sweep's own filter. session(song, dry, wet) already lets a host say where a
// session plays, so each filter gets a session that plays into it.
test('the real strings: the sweep opens and closes them, the pump ducks them, and clearing leaves silence', () => {
	const code = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import sweep from './jam/src/instruments/sweep.js'
		import { compile } from './src/score.js'
		import { createSynth } from './src/synth.js'
		Math.random = () => 0.5
		const [SR, DUR] = [44100, ${DUR}]
		const song = compile('reverb 0\\nvoice a strings rev=0\\npattern A\\na | C4 |\\nloop A')
		async function take(run, pump = 0) {
			const ctx = new OfflineAudioContext(1, SR * 5, SR)
			const oscs = []
			const make = ctx.createOscillator.bind(ctx)
			ctx.createOscillator = () => (oscs.push(make()), oscs.at(-1))
			const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
			const sessions = new Map()
			const clock = { steps: 16, stepDur: DUR, startTime: 0, playing: true, now: () => ctx.currentTime, pos: () => (ctx.currentTime / DUR) % 16 }
			const params = Object.fromEntries(Object.entries(sweep.params).map(([k, v]) => [k, v.value]))
			const surface = sweep.create({ audio: ctx, clock, params: { ...params, pump },
				chord: () => ({ tones: [62, 65, 69] }),
				holdNote(note) {
					const { input, output } = note.through
					if (!sessions.has(input)) {
						output.connect(synth.master)
						sessions.set(input, synth.session(song, input, ctx.createGain()))
					}
					return sessions.get(input).hold(note)
				} })
			const made = oscs.length
			const at = (time, fn) => void ctx.suspend(time).then(() => (fn(), ctx.resume()))
			const steps = (from, to) => { for (let i = from; i < to; i++) surface.step(i % 16, i * DUR, DUR) }
			run({ surface, at, steps })
			const wave = (await ctx.startRendering()).getChannelData(0).slice() // a copy: the library frees its own while it is read
			if (!wave.every(Number.isFinite)) throw new Error('non-finite sample')
			return { wave, made, oscs: oscs.length }
		}
		const rms = (w, a, b) => Math.sqrt(w.subarray(a * SR, b * SR).reduce((s, x) => s + x * x, 0) / ((b - a) * SR))
		// what's above about 2 kHz
		const top = (w, a, b) => {
			const k = 1 - Math.exp((-2 * Math.PI * 2000) / SR)
			let [l1, l2, sum] = [0, 0, 0]
			for (let i = 0; i < b * SR; i++) {
				const h = w[i] - (l1 += k * (w[i] - l1))
				const hh = h - (l2 += k * (h - l2))
				if (i >= a * SR) sum += hh * hh
			}
			return Math.sqrt(sum / ((b - a) * SR))
		}
		const all = (f) => ({ auto: Array.from({ length: 64 }, (_, s) => f(s)) })
		const held = (y, x) => ({ surface, steps }) => (surface.setState(all(() => [y, x])), steps(0, 40))
		const low = await take(held(0.75, 0))
		const high = await take(held(0.1, 0))
		// slots 0..31 low, 32..63 high: a second of each
		const swept = await take(({ surface, steps }) => (surface.setState(all((s) => [s < 32 ? 0.75 : 0.1, 0])), steps(0, 40)))
		const pumped = await take(held(0.1, 0), 1)
		const cleared = await take(({ surface, steps, at }) => (surface.setState(all(() => [0.1, 0.5])), steps(0, 20), at(2.4, () => surface.clear())))
		const empty = await take(({ steps }) => steps(0, 40))
		console.log(JSON.stringify({
			top: [top(low.wave, 1, 4), top(high.wave, 1, 4)],
			swept: [[2.4, 2.9], [3.4, 3.9], [4.4, 4.9]].map(([a, b]) => top(swept.wave, a, b)),
			quietest: Math.min(...Array.from({ length: 60 }, (_, i) => rms(swept.wave, 1 + i / 20, 1.05 + i / 20))),
			beat: [rms(pumped.wave, 2.01, 2.04), rms(pumped.wave, 2.4, 2.48), rms(high.wave, 2.01, 2.04)],
			cleared: [rms(cleared.wave, 1, 2.4), rms(cleared.wave, 3.6, 5)],
			empty: [empty.oscs, rms(empty.wave, 0, 5)],
			made: swept.made, oscs: swept.oscs,
		}))
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	const got = JSON.parse(r.stdout)
	if (process.env.SHOW) console.log(got)
	expect(got.top[1]).toBeGreaterThan(got.top[0] * 20)
	expect(got.swept[1]).toBeGreaterThan(got.swept[0] * 20)
	expect(got.swept[1]).toBeGreaterThan(got.swept[2] * 20)
	expect(got.quietest).toBeGreaterThan(0.001)
	expect([got.made, got.oscs]).toEqual([0, 12]) // none of Sweep's own, and three strings of four for the whole take
	expect(got.beat[0]).toBeLessThan(got.beat[2] / 3)
	expect(got.beat[1]).toBeGreaterThan(got.beat[0] * 3)
	expect(got.cleared[1]).toBeLessThan(got.cleared[0] / 1e4)
	expect(got.empty).toEqual([0, 0])
})
