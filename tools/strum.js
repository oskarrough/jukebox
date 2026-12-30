// What Strum's six strings are tuned to in Flip: the chord the backing plays on that step.
import { parseChord } from '../src/score.js'

// Steel is the same guitar picked brighter, lifted to nylon's loudness. A swipe on nylon stops at 0.6, a stroke that never
// reaches the frets, so on a flamenco guitar the same hand digs in up to 1.08 and `level` brings the loudness back.
export const INK = { nylon: { bright: 1, gain: 1 }, steel: { bright: 1.7, gain: 1.4 }, flamenco: { bright: 1, gain: 1.8, level: 0.6 } }

const above = (pc, lo) => lo + ((((pc - lo) % 12) + 12) % 12)

// Six pitches, low to high, for a chord symbol: the bass between G2 and F#3, every other tone of the
// chord once over it, 9ths, 11ths and 13ths above the octave, then more chord tones on top.
export function stringsFor(sym) {
	const c = parseChord(sym)
	const low = above(c.bass ?? c.root, 43)
	const tones = c.ivs.map((iv) => ({ iv, pc: (c.root + iv) % 12 })).filter((t) => t.pc !== low % 12)
	// Only a slash chord can ask for a seventh string: its plain fifth says least.
	if (tones.length > 5)
		tones.splice(
			tones.findIndex((t) => t.iv === 7),
			1,
		)
	const strings = [low, ...tones.map((t) => above(t.pc, low + (t.iv >= 12 ? 13 : 3)))].sort((a, b) => a - b)
	const plain = c.ivs.filter((iv) => iv < 12).map((iv) => (c.root + iv) % 12)
	while (strings.length < 6) strings.push(Math.min(...plain.map((pc) => above(pc, strings.at(-1) + 1))))
	return strings
}

// The lowest string of the chord a plucked one belongs to, whatever the section's transposition.
export function lowestOf({ chord, string, midi }) {
	const strings = stringsFor(chord)
	return midi - strings[string] + strings[0]
}

// The `strings` hook for Strum and Tide, for the sections of a compiled song, played once and then again from the one at
// `loopAt`. Give it a step counted from the start and
// it answers { chord, midi, left }: the six pitches and the steps until the chord changes. Null in a rest.
export function strumStrings(sections, loopAt = 0) {
	const rows = sections.map(({ chords, bars, beats, steps, trans = 0 }) =>
		Array.from({ length: bars * beats * steps }, (_, s) => {
			const chord = chords.find((c) => s >= c.step && s < c.step + c.len)?.sym
			return chord && { chord, trans }
		}),
	)
	const row = rows.flat()
	const total = row.length
	const from = rows.slice(0, loopAt).flat().length
	const fold = (s) => (s < total ? Math.max(0, s) : from + ((s - from) % (total - from)))
	const same = (a, b) => a?.chord === b.chord && a.trans === b.trans
	// Tide asks for the same chord hundreds of times per frame. Cache one answer per step of the score.
	const tuning = []
	return (abs) => {
		const at = fold(Math.floor(abs))
		if (!row[at]) return null
		if (tuning[at]) return tuning[at]
		const { chord, trans } = row[at]
		let left = 1
		while (left < total && same(row[fold(at + left)], row[at])) left++
		return (tuning[at] = { chord, midi: stringsFor(chord).map((m) => m + trans), left })
	}
}
