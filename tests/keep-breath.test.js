// Keeping a line a flute plays in one breath, silently: drawn on Contour, put through the page's own bookkeeping
// into a real take, then rendered beside what was heard once the drawing is gone.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { feed, join } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { cutContour, playContour } from '../src/track/contour.js'
import { createTrack } from '../src/track/instrument.js'
import { keep, underway, whyNotKeep } from '../src/keep/keep.js'
import { toScore } from '../src/keep/keep-score.js'
import { checkLoop } from '../src/keep/keep-check.js'
import { createKept } from '../src/keep/keep-store.js'
import { createWait } from '../src/keep/keep-wait.js'
import { createTake, yours } from '../src/track/take.js'
import { rendersAlike } from './fixtures/renders-alike.js'

const song = compile('key Am\ntempo 180\nreverb 0\nvoice kick kick\npattern a\nkick | x... .... .... .... | % | % | % |\nplay a\nloop a')
const { intro, loop } = song
const stepDur = loop.dur / 64

function stage() {
	const clock = { steps: 64, beats: 4, stepDur, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const pending = []
	const struck = []
	const take = createTake()
	let recent = []
	const track = createTrack('Your track', 'contour', {
		audio: new OfflineAudioContext(1, 1, 44100),
		clock,
		playNote: (n) => playContour(n, song.key, 0, pending, (_, note, at) => struck.push({ event: note.event, at })),
		stopNote: ({ time }) => cutContour(track, time, pending, recent),
	})
	const { surface } = track.active
	return {
		track,
		take,
		struck,
		surface,
		// The track's notes as the inspector gets them, newest first.
		notes: () => recent,
		draw: (f) => surface.setState({ ys: Array.from({ length: 64 }, (_, s) => f(s) ?? null) }),
		stop(step) {
			surface.pause()
			cutContour(track, step * stepDur, pending, recent)
		},
		// Steps the drawing, and shows each note once its time comes, as crossings() does.
		play(from, to) {
			for (let i = from; i < to; i++) {
				surface.step(i % 64, i * stepDur, stepDur)
				pending.sort((a, b) => a.time - b.time)
				while (pending[0]?.time < (i + 1) * stepDur - 1e-6) {
					const n = pending.shift()
					take.add(n, n.voice)
					recent = [n, ...recent]
				}
				take.trim(i * stepDur, song)
			}
			take.show(1, true)
		},
	}
}
// Two lines, the first over five heights, with a gap between and after.
const two = (s) => (s >= 4 && s < 24 ? 0.8 - 0.12 * Math.floor((s - 4) / 4) : s >= 30 && s < 38 ? (s < 34 ? 0.3 : 0.6) : null)

// What the page's player gives the synth over one turn of `take`, counted from the top of the loop.
function scheduled(take) {
	const out = []
	const p = { song: take, session: { play: (event, at) => out.push({ event, at: at - intro.dur }) }, ...join(take, 0, intro.dur - 0.01) }
	feed(p, intro.dur + loop.dur - 0.01, intro.dur - 0.01)
	return out
}

for (const breath of ['normal', 'swell'])
	test(`a whole line stays one breath, sample for sample, with the drawing gone and after a reload (${breath})`, async () => {
		const { track, take, struck, surface, draw, play } = stage()
		if (breath !== 'normal') track.setControl('flute.breath', breath)
		draw(two)
		play(64, 128)
		expect(struck).toHaveLength(2)
		const heard = struck.map(({ event, at }) => ({ event, at: at - intro.dur }))
		const kept = keep(yours.take, track, song)
		const { voices } = track

		surface.clear()
		take.reset()
		const data = new Map()
		const tab = {
			sessionStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) },
		}
		createKept(tab).set('a', [{ place: 0, passage: '', take: kept, crackle: false }])
		const [stored] = createKept(tab).loops('a')
		expect(checkLoop(stored)).toBe(true)
		const reloaded = stored.take
		for (const { loop } of [kept, reloaded]) {
			expect(loop.events.map((e) => e.run)).toEqual([0, 0, 0, 0, 0, 1, 1])
			expect(loop.events.map((e) => [e.slur.i, e.slur.run[e.slur.i] === e])).toEqual([0, 1, 2, 3, 4, 0, 1].map((i) => [i, true]))
		}
		const [was, is, back, struckAgain] = await rendersAlike(
			[
				{ voices, notes: heard },
				{ voices: kept.voices, notes: scheduled(kept) },
				{ voices: reloaded.voices, notes: scheduled(reloaded) },
				{ voices: kept.voices, notes: scheduled(kept).map(({ event, at }) => ({ event: { ...event }, at })) },
			],
			loop.dur + 0.5,
		)
		expect(was.airs).toBe(2)
		expect(was.peak).toBeGreaterThan(0.05)
		for (const same of [is, back]) {
			expect(same.airs).toBe(2)
			expect(same.apart).toBeLessThan(1e-6)
		}
		// The comparison would notice: the same notes without the slur are struck seven times.
		expect(struckAgain.airs).toBe(7)
		expect(struckAgain.apart).toBeGreaterThan(0.01)
	})

for (const breath of ['normal', 'swell'])
	test(`the score's ~ is the same slur, so its copy is the same breath (${breath})`, async () => {
		const { track, draw, play } = stage()
		if (breath !== 'normal') track.setControl('flute.breath', breath)
		// The second line holds a height over a barline, which a swell can't be written over.
		draw(breath === 'normal' ? two : (s) => (s < 28 ? two(s) : null))
		play(64, 128)
		const kept = keep(yours.take, track, song)
		const { text, why, changes } = toScore(kept)
		expect([why, changes]).toEqual([null, []])
		expect(text.match(/~/g)).toHaveLength(breath === 'normal' ? 5 : 4)
		const score = compile(text)
		const [was, is] = await rendersAlike(
			[
				{ voices: kept.voices, notes: scheduled(kept) },
				{ voices: score.voices, notes: score.loop.events.map((event) => ({ event, at: event.t })) },
			],
			loop.dur + 0.5,
		)
		expect(is.airs).toBe(was.airs)
		expect(is.apart).toBeLessThan(1e-4)
	})

test('a swell held over a barline would be another breath in the score, so there is no copy', () => {
	const { track, draw, play } = stage()
	track.setControl('flute.breath', 'swell')
	draw(two)
	play(64, 128)
	const out = toScore(keep(yours.take, track, song))
	expect(out).toEqual({ text: null, why: 'it can’t hold the flute’s breath as you played it', changes: [] })
})

test('it plays round again as one breath each turn', () => {
	const { track, draw, play } = stage()
	draw(two)
	play(64, 128)
	const kept = keep(yours.take, track, song)
	const audio = new OfflineAudioContext(1, 44100, 44100)
	let airs = 0
	const make = audio.createBufferSource.bind(audio)
	audio.createBufferSource = () => (airs++, make())
	const session = createSynth(audio, audio.destination, { strict: true }).session(kept, audio.destination, audio.createGain())
	const p = { song: kept, session, ...join(kept, 0, 0) }
	feed(p, intro.dur + 3 * loop.dur - 0.01, 0)
	expect(airs).toBe(6)
})

test('a line right up to the end of the loop fits; one across the seam, or unfinished, or cut, is refused', () => {
	const why = (f, act) => {
		const s = stage()
		s.draw(f)
		act(s)
		const said = whyNotKeep(yours.take, s.track, song)
		expect(keep(yours.take, s.track, song) === null).toBe(said !== null)
		return said
	}
	const whole = (s) => s.play(64, 128)
	expect(why((s) => (s >= 40 ? 0.2 + (s % 8 < 4 ? 0 : 0.4) : null), whole)).toBeNull()
	// No gap at all: the drawing itself begins one breath a loop, at the top.
	expect(why((s) => (s < 32 ? 0.2 : 0.6), whole)).toBeNull()
	const seam = (s) => (s >= 56 || s < 8 ? 0.2 + (s % 8 < 4 ? 0 : 0.4) : null)
	expect(why(seam, (s) => s.play(64, 192))).toContain('across the start of the loop')
	// Mid-breath, on its second turn.
	expect(why(two, (s) => s.play(64, 128 + 10))).toContain('part way through')
	// The last note has begun: the whole of it is on its way.
	expect(why(two, (s) => s.play(64, 128 + 21))).toBeNull()
	const stopped = (s) => {
		s.play(64, 128 + 22)
		s.stop(128 + 22)
	}
	expect(why(two, stopped)).toContain('cut off')
	const edited = (s) => {
		s.play(64, 64 + 10)
		s.draw((k) => (k >= 4 && k < 24 ? 0.05 : null))
		s.play(64 + 10, 128)
	}
	expect(why(two, edited)).toContain('cut off')
})

test('Keep works from a line’s last note until its next first note, and at no other time', () => {
	const { track, draw, play } = stage()
	// One line of five heights, four sixteenths each, from the fifth.
	draw((s) => (s < 28 ? two(s) : null))
	play(64, 128)
	const open = []
	for (let i = 128; i < 192; i++) {
		play(i, i + 1)
		if (!whyNotKeep(yours.take, track, song)) open.push(i - 128)
	}
	expect(open).toEqual(Array.from({ length: 64 }, (_, i) => i).filter((i) => i < 4 || i >= 20))
})

// Presses Keep `at` a step of the second turn, does `act` before step `then`, and answers what became of the wait
// and when, looking after every step as the inspector does after every note and on each tick.
function wait(at, then = null, act = () => {}) {
	const s = stage()
	s.draw((k) => (k < 28 ? two(k) : null))
	s.play(64, 128 + at)
	const run = underway(yours.take, s.track, song)
	if (!run) return null
	const waiting = createWait(s.track, run)
	let playing = true
	for (let i = 128 + at; i < 192 + 16; i++) {
		if (i - 128 === then) playing = act(s, i) !== 'stop'
		if (playing) s.play(i, i + 1)
		const state = waiting.state(s.notes(), (i + 1) * stepDur, playing)
		if (state !== 'waiting') return { state, step: i - 128, run, ...s }
	}
	return { state: 'waiting' }
}

test('pressed mid-breath, it waits for that breath’s last note and keeps the turn that ends with it', () => {
	for (const at of [5, 12, 19]) {
		const { state, step, run, track } = wait(at)
		expect([state, step]).toEqual(['done', 20])
		const kept = keep(yours.take, track, song)
		expect(kept.loop.events.map((e) => e.m[0])).toEqual(run.map((e) => e.m[0]))
		// The pass you pressed in, not the one before.
		expect(yours.take.events.slice(-5).map((e) => e.source.event)).toEqual(run)
	}
	// Nothing to wait for before the line, or once its last note has begun.
	expect(wait(3)).toBeNull()
	expect(wait(21)).toBeNull()
})

test('the wait is over when the breath is cut, wherever that lands, or can’t be heard', () => {
	const over = (then, act) => {
		const { state, step } = wait(6, then, act)
		expect(state).toBe('over')
		return step
	}
	const clear = (s, i) => {
		s.surface.clear()
		s.stop(i)
	}
	const stop = (s, i) => {
		s.stop(i)
		return 'stop'
	}
	for (const act of [clear, stop, (s, i) => s.stop(i)]) expect(over(10, act)).toBe(10)
	expect(over(10, (s) => void (s.track.muted = true))).toBe(10)
	expect(over(10, (s) => void (s.track.level = 0))).toBe(10)
	// Another line from here on: what sounds next isn't the breath.
	expect(over(10, (s) => s.draw((k) => (k < 24 ? 0.05 : null)))).toBe(10)
	// Right between two notes, neither is shortened: the last one's time comes and goes.
	expect(over(12, clear)).toBeLessThan(24)
	// An edit after the line is no matter.
	const { state } = wait(6, 10, (s) => s.draw((k) => (k < 28 ? two(k) : k > 40 ? 0.5 : null)))
	expect(state).toBe('done')
})

test('a line cut or across the seam isn’t waited for', () => {
	const s = stage()
	s.draw((k) => (k >= 56 || k < 8 ? 0.2 + (k % 8 < 4 ? 0 : 0.4) : null))
	s.play(64, 130)
	expect(underway(yours.take, s.track, song)).toBeNull()
	const cut = stage()
	cut.draw(two)
	cut.play(64, 74)
	cut.stop(74)
	expect(underway(yours.take, cut.track, song)).toBeNull()
})

test('damaged storage never joins notes that weren’t one breath', () => {
	const { track, draw, play } = stage()
	draw(two)
	play(64, 128)
	const take = keep(yours.take, track, song)
	for (const e of take.loop.events) e.run = 0
	const data = new Map()
	const tab = {
		sessionStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) },
	}
	createKept(tab).set('a', [{ place: 0, passage: '', take, crackle: false }])
	expect(createKept(tab).loops('a').map(checkLoop)).toEqual([false])
})
