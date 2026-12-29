// Keeping a line a flute plays in one breath, silently: drawn on Contour, put through the page's own bookkeeping
// into a real take, then rendered beside what was heard once the drawing is gone.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { feed, join } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { cutContour, playContour } from '../tools/contour.js'
import { createTrack } from '../tools/instrument.js'
import { keep, whyNotKeep } from '../tools/keep.js'
import { toScore } from '../tools/keep-score.js'
import { readKept, writeKept } from '../tools/keep-store.js'
import { createTake, yours } from '../tools/take.js'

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

// Offline, with the same "random" air each time, so two renders of the same playing are the same samples.
async function render(voices, notes, seconds) {
	const { random } = Math
	let seed = 1
	Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
	try {
		const audio = new OfflineAudioContext(1, Math.ceil(seconds * 44100), 44100)
		let airs = 0
		const make = audio.createBufferSource.bind(audio)
		audio.createBufferSource = () => (airs++, make())
		// Into no room, whose echoes would only blur the comparison.
		const session = createSynth(audio, audio.destination, { strict: true }).session({ voices }, audio.destination, audio.createGain())
		for (const { event, at } of notes) session.play(event, at + 0.02)
		const wave = (await audio.startRendering()).getChannelData(0)
		return { airs, wave }
	} finally {
		Math.random = random
	}
}
const most = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - (b?.[i] ?? 0))), 0)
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
		const was = await render(track.voices, heard, loop.dur + 0.5)

		surface.clear()
		take.reset()
		const data = new Map()
		const tab = {
			sessionStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) },
		}
		expect(writeKept({ loops: [{ id: 1, name: 'a', passage: '', take: kept, crackle: false }], copy: null }, tab)).toEqual([1])
		const [reloaded] = readKept(tab).loops

		for (const copy of [kept, reloaded.take]) {
			const { events } = copy.loop
			expect(events.map((e) => e.run)).toEqual([0, 0, 0, 0, 0, 1, 1])
			expect(events.map((e) => [e.slur.i, e.slur.run[e.slur.i] === e])).toEqual([0, 1, 2, 3, 4, 0, 1].map((i) => [i, true]))
			const is = await render(copy.voices, scheduled(copy), loop.dur + 0.5)
			expect(is.airs).toBe(2)
			expect(most(was.wave)).toBeGreaterThan(0.05)
			expect(most(was.wave, is.wave)).toBeLessThan(1e-6)
		}
		// The comparison would notice: the same notes without the slur are struck seven times.
		const again = await render(
			kept.voices,
			scheduled(kept).map(({ event, at }) => ({ event: { ...event }, at })),
			loop.dur + 0.5,
		)
		expect(again.airs).toBe(7)
		expect(most(was.wave, again.wave)).toBeGreaterThan(0.01)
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
		const was = await render(kept.voices, scheduled(kept), loop.dur + 0.5)
		const is = await render(
			score.voices,
			score.loop.events.map((event) => ({ event, at: event.t })),
			loop.dur + 0.5,
		)
		expect(is.airs).toBe(was.airs)
		expect(most(was.wave, is.wave)).toBeLessThan(1e-4)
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
	writeKept({ loops: [{ id: 1, name: 'a', passage: '', take, crackle: false }], copy: null }, tab)
	expect(readKept(tab).loops).toEqual([])
})
