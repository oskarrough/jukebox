// Jam's Embers under a host's own sound, silently: offline contexts and hooks that only write things down.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import embers, { fireSound } from '../jam/src/instruments/embers.js'
import { val } from '../jam/src/instruments/lib/util.js'

const DUR = 0.125
const START = 0.1
const SPARK = { s: 0, x: 0.5, y: 0.5, born: null }

function setup({ hooks = true, playing = true, audio = new OfflineAudioContext(1, 44100, 44100) } = {}) {
	const played = []
	const previewed = []
	const fire = []
	const params = Object.fromEntries(Object.entries(embers.params).map(([k, spec]) => [k, val(spec)]))
	params.crackle = 1
	const clock = { steps: 64, stepDur: DUR, startTime: START, playing, now: () => START, pos: () => 0 }
	const send = hooks
		? { playNote: (n) => played.push(n), previewNote: (n) => previewed.push(n), playFire: (n) => fire.push(n) }
		: { out: audio.destination }
	const surface = embers.create({ audio, clock, params, ...send })
	const play = (from = 0, steps = 64) => {
		played.length = fire.length = 0
		for (let i = from; i < from + steps; i++) surface.step(i % 64, START + i * DUR, DUR)
		return played.slice()
	}
	const touch = (type, x, y) => surface.pointer({ type, x: x / 800, y: y / 400, px: x, py: y, w: 800, h: 400 })
	return { audio, surface, clock, played, previewed, fire, play, touch }
}
const peak = async (audio) => (await audio.startRendering()).getChannelData(0).reduce((m, x) => Math.max(m, Math.abs(x)), 0)

test('a blank hosted fire sends nothing, however it was emptied', () => {
	const { surface, play, fire } = setup()
	for (const empty of [() => surface.setState(null), () => surface.clear()]) {
		surface.setState({ sparks: [SPARK] })
		empty()
		expect(play(0, 256)).toEqual([])
		expect(fire).toEqual([])
		expect(surface.state).toEqual({ sparks: [] })
	}
})

test('each pop hands over one note and its crack, named by its ember', () => {
	const { surface, play, fire } = setup()
	surface.setState({ sparks: [SPARK, { ...SPARK, s: 32, y: 0.1 }] })
	const notes = play()
	expect(notes).toMatchObject([
		{ time: START, duration: 0.12, velocity: 0.7, x: 0.5, y: 0.5, step: 0 },
		{ time: START + 32 * DUR, y: 0.1, step: 32 },
	])
	expect(notes[1].midi).toBeGreaterThan(notes[0].midi)
	expect(notes[0].ember).not.toBe(notes[1].ember)
	expect(fire.filter((n) => n.kind === 'pop').map((n) => n.ember)).toEqual(notes.map((n) => n.ember))
	expect(play(64).map((n) => n.ember)).toEqual(notes.map((n) => n.ember))
})

test('a throw is scheduled once while playing, previewed once while stopped', () => {
	const live = setup()
	live.touch('down', 400, 200)
	expect(live.played).toMatchObject([{ time: START + 2 * DUR, step: 2 }])
	expect(live.previewed).toEqual([])
	const [{ ember }] = live.played
	expect(live.play()).toEqual([])
	expect(live.play(64)).toMatchObject([{ ember, step: 2 }])

	const still = setup({ playing: false })
	still.touch('down', 400, 200)
	expect(still.played).toEqual([])
	expect(still.previewed.length).toBe(1)
	still.clock.playing = true
	expect(still.play()).toMatchObject([{ ember: still.previewed[0].ember }])
})

test('a clock that jumps, back or ahead, leaves sparks their age', () => {
	const { surface, clock, play, touch } = setup({ playing: false })
	touch('down', 400, 200)
	clock.playing = true
	// Play pressed deep in the song: not burned out before it sounds
	expect(play(64 * 9).length).toBe(1)
	// the next take, from the top
	expect(play().length).toBe(1)
	const [spark] = surface.state.sparks
	expect(0 - spark.born).toBe(2)
})

test('blowing sends the gust and relights the spark', () => {
	const { surface, clock, touch, fire } = setup()
	clock.abs = () => 192
	surface.setState({ sparks: [{ ...SPARK, born: 0 }] })
	touch('down', 400, 390)
	touch('move', 400, 160)
	expect(fire.filter((n) => n.kind === 'gust')).toMatchObject([{ gain: 0.22 }])
	expect(surface.state.sparks[0].born).toBe(2)
})

test('hosted stays off ctx.out; its fire and native Jam both sound', async () => {
	const hosted = setup()
	const note = setup()
	// no `out` was given: touching it would throw
	hosted.surface.setState({ sparks: [SPARK] })
	hosted.play(0, 4)
	expect(await peak(hosted.audio)).toBe(0)
	note.surface.setState({ sparks: [SPARK] })
	note.play(0, 4)
	for (const n of note.fire) fireSound(note.audio, note.audio.destination, n)
	expect(await peak(note.audio)).toBeGreaterThan(0.001)
	const jam = setup({ hooks: false })
	jam.surface.setState({ sparks: [SPARK] })
	jam.play(0, 4)
	expect(await peak(jam.audio)).toBeGreaterThan(0.001)
})

test('snapshot and pause keep ages and ids, a throw yet to land included', () => {
	const live = setup()
	live.surface.setState({ sparks: [SPARK] })
	live.play(0, 192)
	const age = 2 - live.surface.state.sparks[0].born
	live.clock.now = () => START + 191 * DUR
	live.touch('down', 400, 200)
	const saved = live.surface.snapshot()
	expect(saved.sparks.map((s) => s.born)).toEqual([-age, -1])
	live.surface.pause()
	expect(live.surface.snapshot()).toEqual(saved)

	const again = setup()
	again.surface.setState(JSON.parse(JSON.stringify(saved)))
	expect(again.play().map((n) => n.ember)).toEqual(saved.sparks.map((s) => s.id))
	expect(again.surface.snapshot()).toEqual(saved)
})

test('a host clock of only steps will do, and an erased ember is gone', () => {
	const clock = { steps: 64 }
	const audio = new OfflineAudioContext(1, 1, 44100)
	const surface = embers.create({ audio, clock, params: { life: 4 }, playNote() {} })
	surface.setState({ sparks: [SPARK] })
	const [{ id }] = surface.snapshot().sparks
	expect(surface.hasEmber(id)).toBe(true)
	surface.clear()
	expect(surface.hasEmber(id)).toBe(false)
	surface.setState(null)
	surface.pause()
	expect(surface.snapshot()).toEqual({ sparks: [] })
})

test('a hosted coal counts down to its next pop, and only if it has one', () => {
	const rings = []
	const g = new Proxy(
		{ arc: (x, y, r, from, to) => from === -Math.PI / 2 && rings.push((to - from) / (2 * Math.PI)) },
		{ get: (o, k) => o[k] ?? (() => {}), set: () => true },
	)
	const { surface, clock } = setup()
	const draw = (step, born) => {
		rings.length = 0
		surface.setState({ sparks: [{ ...SPARK, s: 32, born }] })
		clock.now = () => START + step * DUR
		clock.pos = () => step % 64
		surface.frame(g, 800, 400, clock, 'sheet')
		return rings
	}
	expect(draw(16, -1)).toEqual([0.25])
	expect(draw(48, -1)).toEqual([0.75])
	// life 4: its last pop has passed, so no ring
	expect(draw(4 * 64 + 48, 0)).toEqual([])
	clock.playing = false
	expect(draw(16, -1)).toEqual([])
})
