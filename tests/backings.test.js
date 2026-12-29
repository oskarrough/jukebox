// What Flip can play over, checked against the real songs, silently.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { DRY } from '../src/effects.js'
import { AHEAD, cueAt, feed, synthFor } from '../src/player.js'
import { compile } from '../src/score.js'
import { backings, chordAtStep, drawingTime, loadBacking, nthSection, placeAt, playDry, stepDrawing, WHOLE } from '../tools/backings.js'
import { createTrack } from '../tools/instrument.js'
import { stringsFor, strumStrings } from '../tools/strum.js'

const dir = new URL('../music/', import.meta.url)
const texts = Object.fromEntries(
	readdirSync(dir)
		.filter((f) => f.endsWith('.song'))
		.map((f) => [f.slice(0, -5), readFileSync(new URL(f, dir), 'utf8')]),
)
const all = backings(texts)
const ready = all.flatMap(({ name, passages }) => passages.filter((p) => !p.why && p.name !== WHOLE).map((p) => [name, p.name]))
const wholes = all.filter(({ passages }) => passages.some((p) => p.name === WHOLE && !p.why)).map((s) => s.name)
const loaded = new Map()
function whole(name) {
	if (!loaded.has(name)) loaded.set(name, loadBacking(texts[name], WHOLE))
	return loaded.get(name)
}
const why = (song, passage) => all.find((s) => s.name === song).passages.find((p) => p.name === passage).why

test('every song except demos is listed, and one that does not fit says why', () => {
	const songs = Object.keys(texts).filter((name) => compile(texts[name]).tags[0] !== 'demo')
	expect(all.map((s) => s.name).sort()).toEqual(songs.sort())
	expect(
		backings(texts, 'sax')
			.map((s) => s.name)
			.sort(),
	).toEqual([...songs, 'sax'].sort())
	for (const { why, passages } of all) expect(why === null).toBe(passages.some((p) => !p.why))
	expect(why('midnight-octet', 'groove')).toBeNull()
	expect(why('close-shave', 'intro')).toBe('2 bars')
	expect(why('flagfall', 'A')).toBeNull()
	expect(why('nocturne-in-g-minor', 'A')).toBeNull()
	expect(why('altamesa', 'intro')).toBe('2 steps a beat')
	expect(why('konvoi', 'A')).toBe('no key set')
	expect(why('doble-fila', 'debajo')).toBeNull()
})

// Worked out from the scores alone, so a new song is checked as soon as it's in music/.
test('every song and passage that fits is on offer, and nothing else', () => {
	const fits = (song, s) => !song.errors.length && !!song.key && [3, 4].includes(s.beats) && s.steps === 4 && s.bars % 4 === 0
	for (const { name, passages } of all) {
		const song = compile(texts[name])
		const sections = [...song.intro.sections, ...song.loop.sections]
		const offered = passages.filter((p) => !p.why).map((p) => p.name)
		const expected = [...new Set(sections.filter((s) => fits(song, s)).map((s) => s.name))]
		const steady = sections.every((s) => fits(song, s) && s.tempo === sections[0].tempo && s.beats === sections[0].beats && !s.trans)
		if (sections.length && steady && song.loop.dur) expected.unshift(WHOLE)
		expect([name, ...offered]).toEqual([name, ...expected])
	}
})

test('every passage on offer is a whole number of drawings long, at its own tempo', () => {
	expect(ready.length).toBeGreaterThan(0)
	for (const [name, passage] of ready) {
		const { song, sections } = loadBacking(texts[name], passage)
		const [groove] = sections
		expect(song.errors).toEqual([])
		expect(groove.name).toBe(passage)
		const steps = groove.bars * groove.beats * groove.steps
		expect(steps % (4 * groove.beats * groove.steps)).toBe(0)
		expect(song.loop.dur).toBeCloseTo((steps * 60) / groove.tempo / 4)
		expect(song.loop.events.every((e) => e.t < song.loop.dur)).toBe(true)
	}
})

test('a passage has the notes, sounds and levels Jukebox plays there', () => {
	for (const [name, passage] of ready) {
		const full = compile(texts[name])
		const { song } = loadBacking(texts[name], passage)
		const line = [full.intro, full.loop].find((l) => l.sections.some((s) => s.name === passage))
		const at = line.sections.findIndex((s) => s.name === passage)
		const { start, trans } = line.sections[at]
		// Not `g`: a slide into the first note starts from whatever came before.
		const plain = (events, from, up) =>
			events.map(({ t, d, v, m, vel }) => [(t - from).toFixed(6), d.toFixed(6), v, m?.map((n) => n - up), vel])
		const there = line.events.filter((e) => e.s === at)
		expect(plain(song.loop.events, 0, 0)).toEqual(plain(there, start, trans))
		expect(song.voices).toEqual(full.voices)
		expect(song.reverb).toBe(full.reverb)
	}
})

test('a song opens whole if it fits, and says why if not', () => {
	expect(wholes).toEqual(expect.arrayContaining(['midnight-octet', 'schiller-amapiano', 'cello-prelude']))
	for (const { name, start, passages } of all) if (passages.length) expect(start === WHOLE).toBe(wholes.includes(name))
	expect(why('close-shave', WHOLE)).toBe('intro: 2 bars')
	expect(all.find((s) => s.name === 'close-shave').start).toBe('A')
	const odd = (lines) =>
		backings({ t: `title T\nkey C\nvoice k kick\npattern A\nk | x... x... x... x... |${' % |'.repeat(3)}\n${lines}` })[0].passages[0].why
	expect(odd('pattern B from A tempo=90\nloop A B')).toBe('changes tempo')
	expect(odd('pattern B beats=3\nk | x... x... x... | % | % | % |\nloop A B')).toBe('changes meter')
	expect(odd('loop A A+5')).toBe('changes key')
	expect(odd('play A')).toBe('never repeats')
	expect(odd('loop A')).toBeNull()
})

test('the whole song schedules what Jukebox does, from the intro through two turns of the loop', () => {
	const schedule = (song) => {
		const heard = []
		const band = { song, session: { play: (e, t) => heard.push([t, e]) }, start: 0, cue: cueAt(song, 0) }
		for (let now = 0; now < song.intro.dur + 2.1 * song.loop.dur; now += 0.25) feed(band, now + AHEAD, now)
		return heard
	}
	for (const name of wholes) {
		const { song, sections, events } = loadBacking(texts[name], WHOLE)
		const heard = schedule(song)
		expect(heard).toEqual(schedule(compile(texts[name])))
		// What the score and inspector show is what's heard, at the same moment, in the same section.
		events.forEach((e, i) => {
			expect(heard[i][1].v).toBe(e.v)
			expect(heard[i][0]).toBeCloseTo(Math.max(e.t, 0.005))
			expect(placeAt(whole(name), e.t).section.name).toBe(sections[e.s].name)
		})
	}
})

test('every bar of a whole song has its place, on each turn', () => {
	for (const name of wholes) {
		const on = whole(name)
		let bar = 0
		for (let n = 0; n < on.sections.length * 3; n++) {
			const { section, start } = nthSection(on, n)
			// A drawing is four bars and starts with every section.
			expect(bar % 4).toBe(0)
			for (let b = 0; b < section.bars; b++) {
				const t = start + b * section.barDur
				expect(t).toBeCloseTo(bar++ * section.barDur, 6)
				const place = placeAt(on, t)
				expect([place.n, Math.floor(place.at / section.barDur)]).toEqual([n, b])
			}
		}
	}
})

test('Swarm flies the same wire every twelve beats through the Nocturne intro, A, B and back to A', () => {
	const on = whole('nocturne-in-g-minor')
	expect(why('nocturne-in-g-minor', WHOLE)).toBeNull()
	expect(on.sections.map((s) => s.step)).toEqual([0, 48, 96])
	const clock = { ...drawingTime(on.sections[0]), startTime: 0 }
	const beat = 60 / 68
	const flight = 12 * beat
	expect(clock.steps * clock.stepDur).toBeCloseTo(flight, 8)
	const heard = []
	const track = createTrack('Your track', 'swarm', { audio: new OfflineAudioContext(1, 1, 22050), clock, playNote: (n) => heard.push(n) })
	track.active.example()
	const [wire] = track.active.surface.state.wires
	expect(Object.keys(track.surfaces).filter(clock.fits)).toEqual(['swarm', 'steps', 'drums', 'strum', 'bass'])
	let first
	for (const [lap, name] of ['intro', 'A', 'B', 'A'].entries()) {
		const start = lap * flight
		for (let bar = 0; bar < 4; bar++) {
			const { section, at } = placeAt(on, start + bar * 3 * beat)
			expect(section.name).toBe(name)
			expect(at / section.barDur).toBeCloseTo(bar, 5)
		}
		heard.length = 0
		for (let i = 0; i < clock.ticks; i++) stepDrawing(clock, lap * clock.ticks + i, track.active)
		expect(heard.length).toBeGreaterThan(0)
		const crossings = heard.map((n) => {
			expect(n.track).toBe(track)
			expect(n.line).toBe(wire)
			const { event } = track.note(n, on.song.key, 0)
			expect(placeAt(on, event.t).n).toBe(lap)
			return [n.fly, (event.t - start).toFixed(7)]
		})
		first ??= crossings
		expect(crossings).toEqual(first)
	}
	Object.assign(clock, drawingTime(whole('midnight-octet').sections[0]))
	expect(clock.stepDur).toBe(60 / 96 / 4)
	expect(Object.keys(track.surfaces).every(clock.fits)).toBe(true)
	expect(track.surfaces.drums.surface.state.hits).toHaveLength(64)
	expect(track.surfaces.steps.surface.state.s).toHaveLength(16)
})

test('Strum follows the chords from section to section and back to the loop', () => {
	const chorded = wholes.filter((name) => whole(name).sections.some((s) => s.chords.length))
	expect(chorded).toEqual(expect.arrayContaining(['midnight-octet', 'hermannstrasse-um-drei']))
	for (const name of chorded) {
		const on = whole(name)
		const strings = strumStrings(on.sections, on.loopAt)
		let step = 0
		for (let n = 0; n < on.sections.length * 2; n++) {
			const { section } = nthSection(on, n)
			for (let s = 0; s < section.bars * section.beats * section.steps; s++, step++) {
				const sym = chordAtStep(section, s)?.sym
				expect(strings(step)?.chord).toBe(sym)
				if (sym) expect(strings(step).midi).toEqual(stringsFor(sym))
			}
		}
	}
})

test('Flip goes through the level, tone and reverb Jukebox plays a song through', () => {
	const audio = new OfflineAudioContext(1, 1, 22050)
	const { song } = loadBacking(texts['schiller-amapiano'], 'street')
	const { level, wet, tone, start } = playDry(synthFor(audio, audio.destination), audio, song, 0.1)
	expect(level.gain.value).toBeCloseTo(DRY.level)
	expect(wet.gain.value).toBeCloseTo(DRY.wet)
	expect(tone.frequency.value).toBeCloseTo(Math.min(DRY.cutoff, 11025))
	expect(start).toBe(0.1)
})

test('a passage swings as its pattern says, or the one it builds on, or the song', () => {
	const text = `title T\nkey C\nswing 0.1\nvoice k kick\npattern A swing=0.3\nk | x... x... x... x... |\npattern B from A\npattern C\nk | x... x... x... x... |`
	expect(['A', 'B', 'C'].map((p) => loadBacking(text, p).swing)).toEqual([0.3, 0.3, 0.1])
})

test('a chord sounds only where one is written', () => {
	const [groove] = loadBacking(texts['midnight-octet'], 'groove').sections
	expect([0, 16, 63].map((s) => chordAtStep(groove, s).sym)).toEqual(['Dm9', 'Gm9', 'A7b9'])
	expect(chordAtStep(loadBacking(texts['same-hand'], 'A').sections[0], 0)).toBeUndefined()
	expect(chordAtStep({ chords: [{ step: 0, len: 4, sym: 'C' }] }, 8)).toBeUndefined()
})

test('every passage on offer is heard across the seam', async () => {
	const rate = 22050
	for (const [name, passage] of ready) {
		const { song } = loadBacking(texts[name], passage)
		// Join half a second before the seam and stay until the first note after it has sounded.
		const seam = 0.5
		const first = song.loop.events[0]?.t ?? 0
		const length = seam + first + 0.5
		const audio = new OfflineAudioContext(1, Math.ceil(rate * length), rate)
		const synth = synthFor(audio, audio.destination)
		const band = { song, session: synth.session(song), start: seam - song.loop.dur, cue: cueAt(song, song.loop.dur - seam) }
		feed(band, length, 0)
		expect(band.cue.offset).toBeCloseTo(song.loop.dur)
		const out = (await audio.startRendering()).getChannelData(0).slice()
		expect(out.every(Number.isFinite)).toBe(true)
		if (song.loop.events.length) {
			const peak = out.subarray(Math.floor(rate * (seam + first))).reduce((most, v) => Math.max(most, Math.abs(v)), 0)
			expect(peak, `${name} ${passage}`).toBeGreaterThan(0.001)
		}
	}
}, 60000)
