import { compile, parse } from '../src/score.js'
import { passageTime } from '../src/tempo.js'
import { playingScore } from '../src/ui/playing-score.js'
import { onGrid, pageFor } from './steps.js'

// Grid surfaces use the written steps; Swarm still flies 64 slices. Use the smallest
// common clock so neither is rounded (e.g. 40 steps and 64 slices meet in 320 ticks).
const gcd = (a, b) => (b ? gcd(b, a % b) : a)
export function drawingTime(section, { sections = [section], loopAt = 0 } = {}) {
	const { tempo, beats, steps: beatSteps = 4, barDur } = section
	const map = sections.some((s) => s.bend) ? passageTime(sections, loopAt) : null
	const steps = 64
	const page = pageFor(beats, beatSteps)
	const gridSteps = 4 * beats * beatSteps
	const ticks = (gridSteps * steps) / gcd(gridSteps, steps)
	const duration = 4 * (barDur ?? (60 * beats) / tempo)
	return {
		bpm: tempo,
		map,
		// The scheduler counts ticks, a surface counts steps, the table counts turns.
		turns: (t) => (map ? map.step(t) / gridSteps : t / duration),
		tickAt: (t) => (map ? (map.step(t) * ticks) / gridSteps : t / (duration / ticks)),
		tickTime: (n) => (map ? map.time((n * gridSteps) / ticks) : n * (duration / ticks)),
		// Jam surfaces ask for audio times, including the host's start offset.
		stepAt:
			map &&
			function (time) {
				return (map.step(time - this.startTime) * steps) / gridSteps
			},
		timeAt:
			map &&
			function (step) {
				return this.startTime + map.time((step * gridSteps) / steps)
			},
		abs:
			map &&
			function () {
				return this.turns(this.elapsed()) * steps
			},
		page,
		beats,
		steps,
		stepDur: duration / steps,
		gridSteps,
		gridDur: duration / gridSteps,
		ticks,
		tickDur: duration / ticks,
		fits: (id) => !page || id === 'swarm' || onGrid(id),
	}
}

export function stepDrawing(clock, tick, { id, surface }, bars = 4) {
	const grid = onGrid(id)
	const steps = grid ? clock.gridSteps : clock.steps
	const stride = clock.ticks / steps
	if (bars === 8) {
		const slow = stride * 2
		if (tick % slow) return
		const step = tick / slow
		const dur = (grid ? clock.gridDur : clock.stepDur) * 2
		surface.step(step % steps, clock.startTime + step * dur, dur)
		return
	}
	if (tick % stride) return
	const step = tick / stride
	if (clock.map) {
		const time = clock.tickTime(tick)
		surface.step(step % steps, clock.startTime + time, clock.tickTime(tick + stride) - time)
		return
	}
	const dur = grid ? clock.gridDur : clock.stepDur
	const loopSteps = bars === 1 || bars === 2 ? Math.max(1, Math.round((steps * bars) / 4)) : steps
	surface.step(step % loopSteps, clock.startTime + step * dur, dur)
}

function songProblem(song) {
	if (song.errors.length) return 'has mistakes'
	if (!song.key && !(song.game === 'demo' && song.voices.every((v) => v.drum))) return 'no key set'
}

// A passage a drawing can play over. A lone pattern has to fit on its own.
function whyNot(song, { beats, steps, bars }, whole = false) {
	const problem = songProblem(song)
	if (problem) return problem
	if (!(song.game === 'demo' && pageFor(beats, steps))) {
		if (beats !== 4 && beats !== 3) return `${beats} beats a bar`
		if (steps !== 4) return `${steps} steps a beat`
	}
	if (!whole && bars % 4) return `${bars} bars`
	return null
}

// The passage that is the whole saved arrangement, intro and then loop, as Jukebox plays it. No
// pattern can be called this.
export const WHOLE = ''

// The whole song keeps one meter and key under your drawings, with a fresh drawing at each loop turn.
function whyNotWhole(song, sections) {
	const problem = songProblem(song)
	if (problem) return problem
	const odd = sections.find((s) => whyNot(song, s, true))
	if (odd) return `${odd.name}: ${whyNot(song, odd, true)}`
	// Don't start playing saved drawings over an older song that used to sit out.
	if (!sections.some((s) => s.bend) && sections.some((s) => s.tempo !== sections[0].tempo)) return 'changes tempo'
	if (sections.some((s) => s.beats !== sections[0].beats || s.steps !== sections[0].steps)) return 'changes meter'
	if (sections.some((s) => s.trans)) return 'changes key'
	for (const part of ['intro', 'loop']) {
		const bars = song[part].sections.reduce((sum, s) => sum + s.bars, 0)
		if (bars % 4) return `${part}: ${bars} bars`
	}
	if (!song.loop.dur) return 'never repeats'
	return null
}

// Why your drawings can't play over what loadBacking loaded for `passage`, or null if they can.
export function whyNotLoaded({ song, sections }, passage) {
	if (!sections.length) return song.errors.length && song.errors[0].kind !== 'nothing' ? 'has mistakes' : 'nothing written'
	return passage === WHOLE ? whyNotWhole(song, sections) : whyNot(song, sections[0])
}

// Every song by title, with what you can play over: the whole song, then its patterns in the order
// they're first played, each with why Flip can't play it. `start` is the first that fits.
// A demo only appears while it’s open. A pattern only used as a base for others isn't a passage.
export function backings(texts, current) {
	return Object.entries(texts)
		.flatMap(([name, text]) => {
			const score = compile(text)
			const playable = playingScore(text, score)
			const song = playable === text ? score : compile(playable)
			if (song.game === 'demo' && name !== current) return []
			const passages = new Map()
			const sections = [...song.intro.sections, ...song.loop.sections]
			for (const section of sections)
				if (!passages.has(section.name)) passages.set(section.name, { name: section.name, why: whyNot(song, section) })
			const list = [...passages.values()]
			const reason = list[0]?.why ?? 'nothing to play'
			if (list.length) list.unshift({ name: WHOLE, why: whyNotWhole(song, sections) })
			// Don’t offer a pattern the player hasn’t written.
			if (playable !== text) list.splice(1)
			const start = list.find((p) => !p.why)?.name
			return { name, title: song.title, why: start == null ? reason : null, start, passages: list }
		})
		.sort((a, b) => a.title.localeCompare(b.title))
}

// One passage looping, or the WHOLE song. `song` is what plays. Beside it, once through from the top:
// `sections`, each with its first step, and `events`, with `loopAt` the section the loop goes back to.
// Also the arrangement it came from, and its swing, which a pattern may take from the one it builds on.
export function loadBacking(text, passage) {
	let song = compile(text, passage)
	const playable = playingScore(text, song)
	if (playable !== text) song = compile(playable, passage)
	const original = parse(text).song
	let from = original.patterns[passage]
	while (from && from.opts.swing == null) from = original.patterns[from.from]
	const { intro, loop } = song
	const loopAt = intro.sections.length
	let step = 0
	const sections = [...intro.sections, ...loop.sections.map((s) => ({ ...s, start: s.start + intro.dur }))].map((s) => {
		const first = step
		step += s.bars * s.beats * s.steps
		return { ...s, step: first }
	})
	const events = [...intro.events, ...loop.events.map((e) => ({ ...e, t: e.t + intro.dur, s: e.s + loopAt }))]
	return { song, original, sections, events, loopAt, swing: from?.opts.swing ?? original.swing }
}

// Where `t` seconds from the start is: which section you hear, its number
// counted on through every repeat, how far into it, and how often the loop has come round. A hair late rather than early, as bars don't add up exactly.
export function placeAt({ song, sections, loopAt }, t) {
	t = Math.max(0, t) + 1e-6
	const { intro, loop } = song
	const turn = Math.max(0, Math.floor((t - intro.dur) / loop.dur))
	const once = t - turn * loop.dur
	const i = sections.findLastIndex((s) => s.start <= once)
	return { section: sections[i], n: i + turn * (sections.length - loopAt), at: once - sections[i].start, turn }
}

// The chord sounding at a step of the passage; undefined where none is written.
export const chordAtStep = (groove, step) => groove.chords.find((c) => c.step <= step && step < c.step + c.len)
