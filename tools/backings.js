import { DRY } from '../src/effects.js'
import { begin } from '../src/player.js'
import { compile, parse } from '../src/score.js'

// What Flip can play over: sixteen steps a bar, in fours, since every drawing is four bars long and
// comes round again under a longer passage. The song has to say its key, as Swarm and Steps are tuned
// to it. Null if it fits, else what's in the way.
function whyNot(song, { bars, beats, steps }) {
	if (song.errors.length) return 'has mistakes'
	if (!song.key) return 'no key set'
	if (beats !== 4) return `${beats} beats a bar`
	if (steps !== 4) return `${steps} steps a beat`
	if (bars % 4) return `${bars} bars`
	return null
}

// Every song by title and its patterns in the order they're first played, each with why Flip can't
// play it. `start` is the one to begin with: from the loop, where the whole band plays, not the intro.
// `texts` is SONGS. A pattern only used as a base for others isn't a passage.
export function backings(texts) {
	return Object.entries(texts)
		.map(([name, text]) => {
			const song = compile(text)
			const passages = new Map()
			for (const section of [...song.intro.sections, ...song.loop.sections])
				if (!passages.has(section.name)) passages.set(section.name, { name: section.name, why: whyNot(song, section) })
			const list = [...passages.values()]
			const why = list.some((p) => !p.why) ? null : (list[0]?.why ?? 'nothing to play')
			const fits = list.filter((p) => !p.why).map((p) => p.name)
			const start = fits.find((p) => song.loop.sections.some((s) => s.name === p)) ?? fits[0]
			return { name, title: song.title, why, start, passages: list }
		})
		.sort((a, b) => a.title.localeCompare(b.title))
}

// One passage, looping, with what the compiled loop leaves out: the arrangement it came from and its
// own swing, which it may take from the pattern it builds on.
export function loadBacking(text, passage) {
	const song = compile(text, passage)
	const original = parse(text).song
	let from = original.patterns[passage]
	while (from && from.opts.swing == null) from = original.patterns[from.from]
	return { song, original, groove: song.loop.sections[0], swing: from?.opts.swing ?? original.swing }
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
