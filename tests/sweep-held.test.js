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
	const strikes = []
	const previews = []
	const surface = sweep.create({
		audio,
		clock,
		params,
		interpretation: () => host.as,
		playNote: (n) => strikes.push(n),
		previewNote: (n) => previews.push(n),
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
	return { audio, clock, params, surface, notes, strikes, previews, filters, host, until, point, live }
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

test('struck: the chord once on each beat through the one filter, and nothing from an empty sheet', () => {
	const { surface, notes, strikes, previews, filters, host, until, point } = setup()
	host.as = 'struck'
	until(0.9)
	expect([strikes.length, filters.length]).toEqual([0, 0])
	// pressed and swept while it plays: heard on the beats, not on the press or the moves
	point('down', 0.5, 0.5)
	for (let i = 1; i < 50; i++) {
		until(0.9 + i / 50)
		point('move', 0.5, 0.5 + i / 200)
	}
	point('up', 0.5, 0.7)
	expect(previews).toEqual([])
	expect(strikes.map((n) => n.step)).toEqual([8, 8, 8, 12, 12, 12])
	expect(new Set(strikes.slice(0, 3).map((n) => n.midi)).size).toBe(3)
	until(8)
	expect(strikes.length % 3).toBe(0)
	const beats = strikes.filter((_, i) => i % 3 === 0).map((n) => n.time)
	for (let i = 1; i < beats.length; i++) expect(beats[i] - beats[i - 1]).toBeCloseTo(4 * DUR)
	expect(new Set(strikes.map((n) => n.through)).size).toBe(1)
	expect(notes).toEqual([])
	expect(surface.state.auto.some(Boolean)).toBe(true)
})

test('hits are one a beat, over a rest too', () => {
	const { surface, strikes, host, until } = setup({ chord: () => null })
	host.as = 'hits'
	surface.setState(moves(() => [0.3, 0.5]))
	until(1.9)
	expect(strikes.map((n) => [n.step, 'midi' in n])).toEqual([0, 4, 8, 12].map((s) => [s, false]))
})

test('stopped, a press strikes at once and only once, and pressing Play straight after does not double it', () => {
	const { audio, clock, surface, strikes, previews, host, point } = setup({ playing: false })
	host.as = 'struck'
	point('down', 0.5, 0.5)
	for (let i = 0; i < 20; i++) point('move', 0.5, 0.5 + i / 50)
	expect([previews.length, strikes.length]).toEqual([3, 0])
	audio.currentTime = 0.05
	clock.playing = true
	clock.startTime = 0.1
	for (let i = 0; i < 5; i++) surface.step(i, 0.1 + i * DUR, DUR)
	expect(strikes.map((n) => n.step)).toEqual([4, 4, 4])
	expect(strikes[0].through).toBe(previews[0].through)
})

test('each silence, Stop and change of sound starts a new filter, and two sheets never share one', () => {
	const a = setup()
	const b = setup()
	const used = []
	for (const s of [a, b]) {
		s.surface.setState(moves(() => [0.3, 0.5]))
		s.until(0.4)
		used.push(s.notes.at(-1).start.through)
		s.surface.pause()
		s.host.as = 'struck'
		s.until(1.2)
		used.push(s.strikes.at(-1).through)
		s.host.as = 'hits' // told of no pause
		s.until(1.9)
		used.push(s.strikes.at(-1).through)
	}
	expect(new Set(used).size).toBe(6)
	expect(new Set(used.map((t) => t.output)).size).toBe(6)
	expect([a.live().length, b.live().length]).toEqual([0, 0])
})

test('a drawing put back before there is a clock to play it stays silent, with or without holdNote', () => {
	for (const held of [true, false]) {
		const told = []
		const clock = { steps: 64 }
		const { audio, params } = setup()
		const surface = sweep.create({
			audio,
			clock,
			params,
			playNote: (n) => told.push(n),
			...(held && { holdNote: (n) => void told.push(n) }),
		})
		surface.setState({ auto: Array(SLOTS).fill([0.3, 0.5]) })
		surface.clear()
		surface.setState({ auto: Array(SLOTS).fill([0.3, 0.5]) })
		expect(told).toEqual([])
		Object.assign(clock, { startTime: 0, stepDur: DUR })
		surface.step(0, 0, DUR)
		expect(told.length).toBeGreaterThan(0)
	}
})

// The jukebox's own sounds through Sweep's own filter, routed by the session as a host would.
const RENDER = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import sweep from './jam/src/instruments/sweep.js'
		import { compile } from './src/score.js'
		import { createSynth } from './src/synth.js'
		Math.random = () => 0.5
		const [SR, DUR] = [44100, ${DUR}]
		const song = compile('reverb 0\\nvoice a strings rev=0\\nvoice b piano rev=0\\nvoice c snare rev=0\\npattern A\\na | C4 |\\nloop A')
		async function take(run, pump = 0, as = 'held') {
			const ctx = new OfflineAudioContext(1, SR * 5, SR)
			const oscs = []
			const make = ctx.createOscillator.bind(ctx)
			ctx.createOscillator = () => (oscs.push(make()), oscs.at(-1))
			const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
			let session = synth.session(song)
			const filters = []
			const clock = { steps: 16, stepDur: DUR, startTime: 0, playing: true, now: () => ctx.currentTime, pos: () => (ctx.currentTime / DUR) % 16 }
			const params = Object.fromEntries(Object.entries(sweep.params).map(([k, v]) => [k, v.value]))
			const host = { as }
			const strike = (note) => {
				const v = host.as === 'hits' ? 2 : 1
				session.play({ v, t: note.time, d: note.duration, vel: note.velocity, m: [note.midi] }, note.time, note.through)
			}
			const sheet = () => sweep.create({ audio: ctx, clock, params: { ...params, pump },
				chord: () => ({ tones: [62, 65, 69] }),
				interpretation: () => host.as,
				playNote: strike,
				previewNote: strike,
				holdNote: (note) => (filters.push(note.through), session.hold(note)) })
			const surface = sheet()
			const swap = () => (session.stop(0.005), (session = synth.session(song)))
			const made = oscs.length
			const at = (time, fn) => void ctx.suspend(time).then(() => (fn(), ctx.resume()))
			const steps = (from, to) => { for (let i = from; i < to; i++) surface.step(i % 16, i * DUR, DUR) }
			run({ ctx, surface, sheet, clock, host, session: () => session, swap, filters, at, steps, DUR })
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
		const apart = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0)
		const all = (f) => ({ auto: Array.from({ length: 64 }, (_, s) => f(s)) })
		const held = (y, x) => ({ surface, steps }) => (surface.setState(all(() => [y, x])), steps(0, 40))
	`
function render(body) {
	const r = spawnSync('node', ['--input-type=module', '-e', `${RENDER}${body}\nprocess.exit()`], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	return JSON.parse(r.stdout)
}

test('the real strings: the sweep opens and closes them, the pump ducks them, and clearing leaves silence', () => {
	const got = render(`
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
	`)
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

test('the real piano and snare: struck on the beat, swept as strings are, and silent after Stop', () => {
	const got = render(`
		const out = {}
		for (const as of ['struck', 'hits']) {
			const low = await take(held(0.75, 0), 0, as)
			const high = await take(held(0.1, 0), 0, as)
			const stopped = await take(({ surface, steps, swap, at }) => (surface.setState(all(() => [0.1, 0])), steps(0, 24), at(2.2, () => (surface.pause(), swap()))), 0, as)
			out[as] = [top(low.wave, 1, 4), top(high.wave, 1, 4), rms(stopped.wave, 1, 2.2), rms(stopped.wave, 2.6, 5)]
		}
		console.log(JSON.stringify(out))
	`)
	if (process.env.SHOW) console.log(got)
	for (const [low, high, playing, left] of Object.values(got)) {
		expect(high).toBeGreaterThan(low * 2) // a piano has little up there to open
		expect(left).toBeLessThan(playing / 1e4)
	}
})

test('one path to one channel: no doubling, nothing through an old session, and no track through another’s filter', () => {
	const got = render(`
		// the same filter used by three notes at once is joined once: as loud as one join made by hand
		const chord = (join) => async ({ ctx, session }) => {
			const f = ctx.createBiquadFilter()
			f.frequency.value = 900
			const through = { input: f, output: f }
			if (!join) f.connect(session().ch[0].input)
			for (const midi of [62, 65, 69]) {
				if (join) session().hold({ time: 0.1, midi, velocity: 0.3, through })
				else {
					const c = session().ch[0]
					c.def.play({ ctx, nyq: SR / 2 }, f, 0.1, 4, 440 * 2 ** ((midi - 69) / 12), 0.3, { bright: 1 })
				}
			}
		}
		const joined = await take(chord(true))
		const byHand = await take(chord(false))
		// a filter whose session was replaced under it follows to the new one, and leaves the old
		const moved = await take(({ ctx, session, swap, at }) => {
			const f = ctx.createBiquadFilter()
			const through = { input: f, output: f }
			const old = session()
			old.hold({ time: 0.1, midi: 62, through })
			at(1, () => {
				swap()
				old.play({ v: 0, t: 0, d: 1, vel: 1, m: [80] }, 1.1, through)
				session().hold({ time: 1.5, midi: 62, through })
				// only the old channel's gain is opened wide again: were anything still joined to it, it would be heard
				old.bus.gain.cancelScheduledValues(0)
				old.bus.gain.setValueAtTime(1, ctx.currentTime)
			})
		})
		const once = await take(({ session }) => session().hold({ time: 1.5, midi: 62 }))
		// two tracks at once are the sum of each alone
		const track = (y, midi) => ({ ctx, session }) => {
			const f = ctx.createBiquadFilter()
			f.frequency.value = y
			session().hold({ time: 0.1, midi, through: { input: f, output: f } })
		}
		const a = await take(track(300, 50))
		const b = await take(track(6000, 69))
		const both = await take((x) => (track(300, 50)(x), track(6000, 69)(x)))
		console.log(JSON.stringify({
			doubled: rms(joined.wave, 1, 3) / rms(byHand.wave, 1, 3),
			moved: rms(moved.wave, 3, 5) / rms(once.wave, 3, 5),
			gap: rms(moved.wave, 1.3, 1.5) / rms(moved.wave, 0.5, 1),
			apart: apart(both.wave.map((x, i) => x - a.wave[i]), b.wave),
		}))
	`)
	if (process.env.SHOW) console.log(got)
	expect(got.apart).toBeLessThan(1e-5)
	expect(got.gap).toBeLessThan(1e-2)
	expect(got.moved).toBeLessThan(1.05)
	expect(got.doubled).toBeLessThan(1.1)
	expect(got.doubled).toBeGreaterThan(0.8)
})
