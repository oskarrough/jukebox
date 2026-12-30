// A note held from one pattern into the next: dashes at the start of the next pattern. Offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { ensureDspReady, renderPhysical } from '../src/dsp.js'
import { begin, feed, ringingAt, synthFor } from '../src/player.js'
import { hitRoll } from '../src/roll.js'
import { addNote, editBar } from '../src/ui/draw.js'
import { measure, render } from '../scripts/render.js'

const RATE = 44100
const head = (sound = 'sine') => `tempo 120\nreverb 0\nvoice a ${sound} rev=0\n`
const msgs = (song) => song.errors.map((e) => e.msg)
const level = ([x], from, to) => measure([x], from * RATE, to * RATE).rms
// Everything the player hears about each note, slurs too.
const heard = (song) => song.loop.events.map(({ t, d, m, vel, g, breath, slur }) => ({ t, d, m, vel, g, breath, slur: slur?.i }))

test('dashes that open a pattern hold the last note, in the new pattern’s time', () => {
	const song = compile(`${head()}pattern A
a | C4 .... .... .... D4-- |
pattern B tempo=60
a | ---- E4--- .... .... |
loop A B`)
	expect(song.errors).toEqual([])
	expect(song.loop.events.map((e) => [e.t, e.d])).toEqual([
		[0, 0.125],
		[1.625, 0.375 + 1],
		[3, 1],
	])
})

test('split over two patterns, a note is the note it would be in one', () => {
	const same = [
		['sine', 'C4 D4-------------- ', '------ ~E4--------- '],
		['flute', 'C5---- ~D5<----- -----:vib', '----:flutter ~E5>--- ~D5--- ....'],
		['flute', 'C5!--------------- ', '-------- <------- - '],
		['cello', 'C3--------------- ', '<------- >------- -- '],
		['cello', 'C3<------- -------- ', '---- >--- D3-------- '],
		['eguitar near=0.75', '[C5]!!- <--- ----------- ', '--------- >--- ....'],
		['eguitar', '[C5]!!--------------- ', '------- <--- ------ '],
		['guitar', 'A4:picado--- ~Bb4----------- ', '---- E4:picado----------- '],
	]
	for (const [sound, one, two] of same) {
		const joined = compile(`${head(sound)}pattern A\na | ${one}| ${two}|\nloop A`)
		const split = compile(`${head(sound)}pattern A\na | ${one}|\npattern B\na | ${two}|\nloop A B`)
		expect(msgs(joined)).toEqual([])
		expect(msgs(split)).toEqual([])
		expect(heard(split)).toEqual(heard(joined))
		expect(split.loop.events.map((e) => e.hand)).toEqual(joined.loop.events.map((e) => e.hand))
	}
})

test('it runs on through whole patterns, and gate shortens the whole note', () => {
	const song = compile(`${head('sine gate=0.5')}pattern A
a | C4--------------- |
pattern B
a | = | ---------------- |
pattern C
a | ---- ............ |
loop A B C`)
	expect(song.errors).toEqual([])
	expect(song.loop.events.map((e) => e.d)).toEqual([(3 * 2 + 0.5) / 2])
})

test('round the loop: from the intro, from its own end, and from a repeat', () => {
	const song = compile(`${head()}pattern I
a | C4--------------- |
pattern A
a | ---- ........ D4--- |
play I
loop A*2`)
	expect(song.errors).toEqual([])
	expect(song.intro.events.map((e) => e.d)).toEqual([2.5])
	expect(song.loop.events.map((e) => [e.t, e.d])).toEqual([
		[1.5, 1],
		[3.5, 1],
	])
	// A transposed pattern moves the notes it strikes, never the one it is handed.
	const up = compile(`${head()}pattern A\na | ---- ........ D4--- |\nloop A A+5`)
	expect(up.loop.events.map((e) => e.m)).toEqual([[62], [67]])
	// Nothing but dashes ends after a turn, instead of ringing for ever.
	expect(compile(`${head()}pattern I\na | C4--------------- |\npattern A\na | = |\nplay I\nloop A`).intro.events[0].d).toBe(4)
})

test('after a rest the dashes are silent, and with nothing to hold anywhere they are a mistake', () => {
	const rest = 'pattern R\na | E4--- ............ |\n'
	const held = 'pattern H\na | C4--------------- |\n'
	const next = 'pattern N\na | ---- D4--- ........ |\n'
	expect(msgs(compile(`${head()}${rest}${next}loop R N`))[0]).toContain('No note to hold')
	expect(msgs(compile(`${head()}${rest}${held}${next}loop R N`))).toEqual([])
	expect(msgs(compile(`${head()}${next}${held}loop N H`))).toEqual([])
	// looping that one pattern to work on it is no mistake
	expect(msgs(compile(`${head()}${rest}${next}loop R N`, 'N'))).toEqual([])
	expect(msgs(compile(`${head()}pattern A\na | C4--- .... .... .... | ---- ............ |`))[0]).toContain('No note to hold')
})

const across = (sound, one, two) => `${head(sound)}pattern A\na | ${one}|\npattern B tempo=60\na | ${two}|\nloop A B`

test.each([
	['a howling chord', across('eguitar near=0.75', '[C5]!!- <--- ----------- ', '------------- >--- ')],
	['a synth', across('pad', 'C4--------------- ', '---------------- ')],
	['a cello', across('cello', 'C3--------------- ', '---------------- ')],
	['a flamenco stroke', across('guitar', '[A]:down--------------- ', '---------------- ')],
])('%s sounds across the seam, and is there when you start after it', async (_, text) => {
	const song = compile(text)
	expect(song.errors).toEqual([])
	const whole = await render(song, 6)
	const later = await render(song, 3, null, 2)
	expect(level(whole, 1.9, 2.1)).toBeGreaterThan(0.0002)
	for (const at of [0.5, 1, 2]) {
		const ratio = level(later, at, at + 0.4) / level(whole, 2 + at, 2.4 + at)
		expect(ratio).toBeGreaterThan(0.7)
		expect(ratio).toBeLessThan(1.4)
	}
})

test('the player picks a held note up in the middle, on every turn of the loop', async () => {
	const song = compile(`${head('cello')}pattern A\na | -------- .... C3--- |\nloop A`)
	expect(song.errors).toEqual([])
	expect(ringingAt(song, 0.5)).toEqual([]) // nothing has been struck yet
	expect(ringingAt(song, 2.5).map((r) => r.at)).toEqual([1.5])
	expect(ringingAt(song, 4.5).map((r) => r.at)).toEqual([3.5])
	expect(ringingAt(song, 3.2)).toEqual([])
	const context = new OfflineAudioContext(2, RATE, RATE)
	const synth = synthFor(context, context.destination)
	const p = begin(synth, context, { kind: 'radio', since: 2.4 }, song)
	p.level.gain.value = 1
	feed(p, 1, 0)
	const x = await context.startRendering()
	expect(level([x.getChannelData(0)], 0.1, 0.4)).toBeGreaterThan(0.001)
})

test('live, a held note is rendered in the worker and joins as far along as it has got', async () => {
	await ensureDspReady()
	const real = globalThis.Worker
	const jobs = []
	globalThis.Worker = class {
		postMessage(msg) {
			if (msg?.key) jobs.push([this, msg])
		}
		terminate() {}
	}
	try {
		const offline = new OfflineAudioContext(2, 2 * RATE, RATE)
		let now = 0
		const starts = []
		const context = new Proxy(offline, {
			get(t, k) {
				if (k === 'currentTime') return now
				if (k === 'startRendering') return undefined
				if (k !== 'createBufferSource') return typeof t[k] === 'function' ? t[k].bind(t) : t[k]
				return () => {
					const src = t.createBufferSource()
					const start = src.start.bind(src)
					src.start = (...args) => {
						starts.push(args)
						start(...args)
					}
					return src
				}
			},
		})
		const song = compile(across('eguitar near=0.75', '[C5]!!- <--- ----------- ', '------------- >--- '))
		const synth = synthFor(context, offline.destination)
		begin(synth, context, { kind: 'radio', since: 2.95 }, song)
		expect(starts).toEqual([])
		now = 0.4 // the worker took its time
		for (const [worker, { job, key, args }] of jobs) worker.onmessage({ data: { job, key, samples: renderPhysical(...args) } })
		await new Promise((done) => setTimeout(done))
		expect(starts).toHaveLength(1)
		expect(starts[0][0]).toBeCloseTo(0.405)
		expect(starts[0][1]).toBeCloseTo(3.355)
	} finally {
		globalThis.Worker = real
	}
})

test('on the roll it is one note, also over the start of the loop', () => {
	const song = compile(`${head()}pattern A\na | -------- .... C4--- |\nloop A`)
	const canvas = { clientWidth: 700, clientHeight: 300 }
	// 100 px a second, the playhead at 154; C4 is the middle of the only five rows.
	const at = (t, now) => {
		for (let y = 20; y < 300; y += 5) {
			const hit = hitRoll(canvas, song, now, 154 + (t - now) * 100, y)
			if (hit.event) return hit.event.m[0]
		}
	}
	expect(at(2.5, 2.5)).toBe(60)
	expect(at(2.9, 3.7)).toBe(60) // the turn it was struck in has scrolled away
	expect(at(3.2, 3.2)).toBeUndefined()
	expect(at(0.5, 0.5)).toBeUndefined()
})

test('drawing in the bar it rings into keeps the dashes, up to the new note', () => {
	const text = `${head()}pattern A\na | C4--------------- |\npattern B\na | -------- ........ |\nloop A B`
	const song = compile(text)
	const place = (st) => ({ tl: 'loop', i: 1, off: 0, b: 0, st })
	expect(addNote(text, song, place(12), 'a', 64, 4, null).text).toContain('a | -------- .... E4--- |')
	expect(addNote(text, song, place(4), 'a', 64, 4, null).text).toContain('a | ---- E4--- ........ |')
	expect(editBar(text, song, place(0), 'a', (bar) => bar, 0).text).toBe(text)
})
