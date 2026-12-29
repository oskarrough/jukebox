import { DRY } from '../src/effects.js'
import { begin } from '../src/player.js'
import { compile, parse } from '../src/score.js'
import { onGrid } from './steps.js'

// In 3/4 a drawing spans 48 sixteenths but Swarm still flies 64 slices. Their boundaries
// meet on a grid of 192 ticks: four per sixteenth, three per slice. In 4/4 all three coincide.
export function drawingTime({ tempo, beats, barDur }) {
	const steps = 64
	const gridSteps = 4 * beats * 4
	const ticks = beats === 3 ? 192 : steps
	const duration = 4 * barDur
	return {
		bpm: tempo,
		beats,
		steps,
		stepDur: duration / steps,
		gridSteps,
		gridDur: duration / gridSteps,
		ticks,
		tickDur: duration / ticks,
		fits: (id) => beats === 4 || (beats === 3 && (id === 'swarm' || onGrid(id))),
	}
}

export function stepDrawing(clock, tick, { id, surface }) {
	const grid = onGrid(id)
	const steps = grid ? clock.gridSteps : clock.steps
	const stride = clock.ticks / steps
	if (tick % stride) return
	const step = tick / stride
	const dur = grid ? clock.gridDur : clock.stepDur
	surface.step(step % steps, clock.startTime + step * dur, dur)
}

// A passage a drawing can play over. Every section starts on a drawing boundary.
function whyNot(song, { bars, beats, steps }) {
	if (song.errors.length) return 'has mistakes'
	if (!song.key) return 'no key set'
	if (beats !== 4 && beats !== 3) return `${beats} beats a bar`
	if (steps !== 4) return `${steps} steps a beat`
	if (bars % 4) return `${bars} bars`
	return null
}

// The passage that is the whole saved arrangement, intro and then loop, as Jukebox plays it. No
// pattern can be called this.
export const WHOLE = ''

// The whole song keeps one tempo and key under your drawings, and every section starts a drawing.
function whyNotWhole(song, sections) {
	if (song.errors.length || !song.key) return whyNot(song, {})
	const odd = sections.find((s) => whyNot(song, s))
	if (odd) return `${odd.name}: ${whyNot(song, odd)}`
	if (sections.some((s) => s.tempo !== sections[0].tempo)) return 'changes tempo'
	if (sections.some((s) => s.beats !== sections[0].beats)) return 'changes meter'
	if (sections.some((s) => s.trans)) return 'changes key'
	if (!song.loop.dur) return 'never repeats'
	return null
}

// Why your drawings can't play over what loadBacking loaded for `passage`, or null if they can.
export function whyNotLoaded({ song, sections }, passage) {
	if (!sections.length) return song.errors.length && !song.empty ? 'has mistakes' : 'nothing written'
	return passage === WHOLE ? whyNotWhole(song, sections) : whyNot(song, sections[0])
}

// Every song by title, with what you can play over: the whole song, then its patterns in the order
// they're first played, each with why Flip can't play it. `start` is the first that fits.
// A demo only appears while it’s open. A pattern only used as a base for others isn't a passage.
export function backings(texts, current) {
	return Object.entries(texts)
		.flatMap(([name, text]) => {
			const song = compile(text)
			if (song.game === 'demo' && name !== current) return []
			const passages = new Map()
			const sections = [...song.intro.sections, ...song.loop.sections]
			for (const section of sections)
				if (!passages.has(section.name)) passages.set(section.name, { name: section.name, why: whyNot(song, section) })
			const list = [...passages.values()]
			const why = list.some((p) => !p.why) ? null : (list[0]?.why ?? 'nothing to play')
			if (list.length) list.unshift({ name: WHOLE, why: whyNotWhole(song, sections) })
			const start = list.find((p) => !p.why)?.name
			return { name, title: song.title, why, start, passages: list }
		})
		.sort((a, b) => a.title.localeCompare(b.title))
}

// One passage looping, or the WHOLE song. `song` is what plays. Beside it, once through from the top:
// `sections`, each with its first step, and `events`, with `loopAt` the section the loop goes back to.
// Also the arrangement it came from, and its swing, which a pattern may take from the one it builds on.
export function loadBacking(text, passage) {
	const song = compile(text, passage)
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

// The `n`th section you hear, counted on through every repeat, and when it starts.
export function nthSection({ song, sections, loopAt }, n) {
	const turn = n < sections.length ? 0 : Math.floor((n - loopAt) / (sections.length - loopAt))
	const section = sections[n - turn * (sections.length - loopAt)]
	return { section, start: section.start + turn * song.loop.dur }
}

// Where `t` seconds from the start is: which section you hear, its number for nthSection, how far into
// it, and how often the loop has come round. A hair late rather than early, as bars don't add up exactly.
export function placeAt({ song, sections, loopAt }, t) {
	t = Math.max(0, t) + 1e-6
	const { intro, loop } = song
	const turn = Math.max(0, Math.floor((t - intro.dur) / loop.dur))
	const once = t - turn * loop.dur
	const i = sections.findLastIndex((s) => s.start <= once)
	return { section: sections[i], n: i + turn * (sections.length - loopAt), at: once - sections[i].start, turn }
}

// Plays `song` from `start` on the audio clock the way Jukebox does outside a game: the same level,
// tone and reverb. Jukebox fades in; here it's at full level at once, so your first note isn't lost.
export function playDry(synth, audio, song, start) {
	const playing = begin(synth, audio, { kind: 'radio', since: -start }, song)
	playing.level.gain.value = DRY.level
	playing.wet.gain.value = DRY.wet
	playing.tone.frequency.value = DRY.cutoff
	return playing
}

// The chord sounding at a step of the passage; undefined where none is written.
export const chordAtStep = (groove, step) => groove.chords.find((c) => c.step <= step && step < c.step + c.len)
