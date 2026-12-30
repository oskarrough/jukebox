// The beat ruler: while the caret is in a bar, where each beat starts and
// whether the bar is full, as marks on the painted line. Works from the text
// in the box, which is ahead of the compiled song while you type.
import { parse, FOLLOW_BAR, HIT_STEP, HOLD_TOKEN, NOTE_TOKEN, REST_TOKEN } from '../score.js'
import { caretAt } from './link.js'

// The steps and beats a pattern's bar has: its own settings, else those of
// the pattern it builds on, else the song's.
export function barSize(song, pattern) {
	let beats, steps
	const seen = new Set()
	for (let p = song.patterns[pattern]; p && !seen.has(p); p = p.from && song.patterns[p.from]) {
		seen.add(p)
		beats ??= p.opts?.beats
		steps ??= p.opts?.steps
	}
	return { beats: beats ?? song.beats, steps: steps ?? song.steps }
}

// Where each step of a bar's text is written: [{ start, end }] in columns of
// the bar, or null for a bar that repeats, holds or is silent.
export function stepsOf(bar, drum) {
	const out = []
	const step = (start, end) => out.push({ start, end })
	if (/^\s*[%_=]\s*$/.test(bar)) return null
	if (drum || FOLLOW_BAR.test(bar)) {
		for (const m of bar.matchAll(HIT_STEP)) step(m.index, m.index + m[0].length)
		return out
	}
	for (const m of bar.matchAll(/\S+/g)) {
		const [tok, at] = [m[0], m.index]
		let p
		if ((p = HOLD_TOKEN.exec(tok))) {
			const lead = p[1].length
			for (let i = 0; i < p[2].length; i++) {
				const a = at + (i === 0 ? 0 : lead + i)
				const z = at + (i === p[2].length - 1 ? tok.length : lead + i + 1)
				step(a, z)
			}
		} else if (REST_TOKEN.test(tok)) {
			for (let i = 0; i < tok.length; i++) step(at + i, at + i + 1)
		} else if ((p = NOTE_TOKEN.exec(tok))) {
			const head = p[1].length + p[2].length + p[3].length
			const dash = p[4].length
			step(at, at + (dash ? head : tok.length))
			for (let i = 0; i < dash; i++) {
				const z = at + (i === dash - 1 ? tok.length : head + i + 1)
				step(at + head + i, z)
			}
		}
	}
	return out
}

// The ruler for the bar at `pos` in `text`: { ln, marks }, the marks as
// { start, end, cls } in columns of its line. A tick on the step that starts
// each beat, `long` on the steps past the end of the bar and on its closing |,
// `short` on that | when the bar ends early. Null when the caret isn't in a bar.
export function ruler(text, pos) {
	const at = caretAt(text, pos)
	if (at.k < 0) return null
	const lines = text.split('\n')
	const line = lines[at.ln - 1]
	const hash = line.match(/(^|\s)#/)
	const body = hash ? line.slice(0, hash.index + hash[1].length) : line
	if (pos - text.lastIndexOf('\n', pos - 1) - 1 > body.length) return null
	// This bar: from the | before it to the next one, or the end of the line.
	const bars = [...body.matchAll(/\|/g)].map((m) => m.index)
	const start = bars[at.k] + 1
	const close = bars[at.k + 1] ?? -1
	const bar = body.slice(start, close < 0 ? body.length : close)
	const { song } = parse(text)
	const found = stepsOf(bar, song.voiceMap[at.voice]?.drum)
	if (!found?.length) return null
	const { beats, steps } = barSize(song, at.pattern)
	const need = beats * steps
	const marks = []
	found.forEach((s, i) => {
		if (i % steps === 0 && i < need) marks.push({ start: start + s.start, end: start + s.end, cls: 'tick' })
		if (i >= need) marks.push({ start: start + s.start, end: start + s.end, cls: 'long' })
	})
	if (close >= 0 && found.length !== need) marks.push({ start: close, end: close + 1, cls: found.length > need ? 'long' : 'short' })
	return { ln: at.ln, marks }
}
