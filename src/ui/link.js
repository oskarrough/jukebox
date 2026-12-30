// What ties the score to the roll: where the caret is in the song's music,
// which bars on the roll that is, and where in the text a note on the roll
// was written.
import { barTime } from '../tempo.js'
import { musicLine, FOLLOW_BAR, HIT_STEP, HOLD_TOKEN, NOTE_TOKEN, REST_TOKEN, ORDER, PART } from '../score.js'

// Where `pos` in `text` is: its line `ln` (from 1), the pattern it's in, and
// on a music line its voice and bar `k` on that line (-1 left of the first |).
// On a play or order line, the pattern is the name under the caret.
export function caretAt(text, pos) {
	const before = text.slice(0, pos)
	const ln = before.split('\n').length
	const lines = text.split('\n')
	const line = lines[ln - 1]
	const col = pos - before.lastIndexOf('\n') - 1
	const music = musicLine(line)
	if (new RegExp(`^\\s*(play|${ORDER})\\b`, 'i').test(line)) {
		const word = /\S*$/.exec(line.slice(0, col))[0] + /^\S*/.exec(line.slice(col))[0]
		return { ln, k: -1, voice: null, pattern: word.replace(/[*+-]\d+$/, '') || null }
	}
	let pattern = null
	const head = new RegExp(`^\\s*${PART}\\s+(\\S+)`, 'i')
	for (let i = ln - 1; i >= 0 && !pattern; i--) pattern = head.exec(lines[i])?.[1] ?? null
	// Pedal moves have no notes on the roll and no note ruler.
	if (!music || music.lane) return { ln, k: -1, voice: null, pattern }
	const k = line.slice(0, col).split('|').length - 2
	return { ln, k, voice: music.name, pattern }
}

// The bars on the roll the caret is in: each `name:bar` of a pattern, or
// whole patterns, and the first moment either starts.
export function marksFor(song, at) {
	const bars = new Set()
	const whole = new Set()
	let first = null
	if (!song || !at) return { bars, whole, first }
	for (const [tl, off] of [
		[song.intro, 0],
		[song.loop, song.intro.dur],
	])
		for (const s of tl.sections) {
			const written = at.voice && at.k >= 0 ? (s.where?.[at.voice] ?? []) : []
			written.forEach((w, b) => {
				if (w.ln !== at.ln || w.k !== at.k) return
				bars.add(`${s.name}:${b}`)
				first ??= off + s.start + barTime(s, b)
			})
			if (!written.length && s.name === at.pattern) {
				whole.add(s.name)
				first ??= off + s.start
			}
		}
	return { bars, whole, first }
}

// The column in `line` where the note at `step` of bar `k` is written: a hit
// takes one step including its marks, a note its dashes, a rest its dots.
export function columnOf(line, k, step, drum) {
	const found = barAt(line, k)
	if (!found) return 0
	const { start, text: bar } = found
	let at = 0
	const hits = drum || FOLLOW_BAR.test(bar)
	for (const m of bar.matchAll(hits ? HIT_STEP : /\S+/g)) {
		const t = m[0]
		let len = 1
		let offset = 0
		if (!hits) {
			let p
			if ((p = HOLD_TOKEN.exec(t))) {
				len = p[2].length
				offset = p[1].length + (step - at)
			} else if (REST_TOKEN.test(t)) {
				len = t.length
				offset = step - at
			} else if ((p = NOTE_TOKEN.exec(t))) {
				len = 1 + p[4].length
			} else {
				len = 1 + /-*$/.exec(t.replace(/[!?]+$/, ''))[0].length
			}
		}
		if (step < at + len) return start + m.index + offset
		at += len
	}
	return start + bar.search(/\S|$/)
}

// Bar `k` (from 0) of a music line: where it starts and ends, and its text.
export function barAt(line, k) {
	let start = -1
	for (let bar = -1, i = 0; i < line.length; i++)
		if (line[i] === '|' && ++bar === k) {
			start = i + 1
			break
		}
	if (start < 0) return null
	const close = line.indexOf('|', start)
	const end = close < 0 ? line.length : close
	return { start, end, text: line.slice(start, end) }
}
