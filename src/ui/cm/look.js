// How the score looks in CodeMirror: each voice in its roll colour, the bars,
// rests and comments as paint.js splits them; the beat ruler in the bar being
// written; numbers you can drag, drum steps as pads (class step); the rest of the likeliest
// suggestion faint after the caret; and a line's mistake told at its end,
// with a red edge on the line.
import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import { completionStatus, selectedCompletion } from '@codemirror/autocomplete'
import { forEachDiagnostic } from '@codemirror/lint'
import { HIT_STEP, hitVelocity, PART } from '../../score.js'
import { INSTRUMENTS, VOICE_OPTIONS } from '../../instruments.js'
import { paint } from '../paint.js'
import { ruler } from '../ruler.js'
import { suggest } from '../complete.js'
import { numbersIn } from './controls.js'
import { inherited, repeats } from './meaning.js'

// What the score needs to know of the song: its voices' names, their
// colours, which are drums, and its key.
export const setInfo = StateEffect.define()
export const info = StateField.define({
	create: () => ({ names: [], colors: {}, drums: new Set(), insts: {}, muted: new Set(), fresh: null, key: null }),
	update: (v, tr) => tr.effects.find((e) => e.is(setInfo))?.value ?? v,
})

const MUSIC = /^\s*(\w+)(@\d+)?\s*\|/
// The same three shades as the roll. A softened X needn't be an accent.
function shade(hit) {
	const vel = hitVelocity(hit)
	return vel == null ? hit : vel < 0.6 ? 'o' : vel >= 1 ? 'X' : 'x'
}
const marks = new Map()
// One mark per look, made once: `cls`, the voice colour `c`, a drum step's
// `hit`, for a voice's name the voice and its place `i` in the song, and the
// width `w` in letters a line's label is drawn to, so every bar starts in one column.
function markOf(cls, c, hit, voice, i, w) {
	const id = `${cls}|${c ?? ''}|${hit ?? ''}|${voice ?? ''}|${i ?? ''}|${w ?? ''}`
	let m = marks.get(id)
	if (!m) {
		const attributes = { style: w ? `--w: ${w}` : '' }
		if (c) attributes.style += `; --c: ${c}`
		if (hit) attributes['data-hit'] = hit
		if (voice) {
			attributes['data-voice'] = voice
			attributes['data-level'] = i
		}
		marks.set(id, (m = Decoration.mark({ class: cls, attributes })))
	}
	return m
}
// A die before a voice's line in a pattern: a click rolls it (editor.jsx).
class Die extends WidgetType {
	constructor(voice) {
		super()
		this.voice = voice
	}
	eq(o) {
		return o.voice === this.voice
	}
	toDOM() {
		const el = document.createElement('span')
		el.className = 'k die'
		el.innerHTML = `<button type="button" tabindex="-1"><svg viewBox="0 0 20 20"><rect x="3.5" y="3.5" width="13" height="13" rx="3" /><circle cx="7.3" cy="7.3" r="1.1" fill="currentColor" stroke="none" /><circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" /><circle cx="12.7" cy="12.7" r="1.1" fill="currentColor" stroke="none" /></svg></button>`
		el.firstChild.ariaLabel = `Vary ${this.voice} in this part`
		el.dataset.voice = this.voice
		return el
	}
	ignoreEvent() {
		return false
	}
}
const dies = new Map()
const dieOf = (voice) => dies.get(voice) ?? dies.set(voice, Decoration.widget({ widget: new Die(voice), side: -1 })).get(voice)

// The same margin key as a pattern's die, here to add a voice option.
class AddOption extends WidgetType {
	toDOM() {
		const el = document.createElement('span')
		el.className = 'k add-option'
		el.innerHTML = '<button type="button" tabindex="-1" aria-label="Add voice option" title="Add voice option">+</button>'
		return el
	}
	ignoreEvent() {
		return false
	}
}
const addOption = Decoration.widget({ widget: new AddOption(), side: -1 })

const LINE = Decoration.line({ class: 'line' })
const HERE = Decoration.line({ class: 'line here' })

const PART_LINE = new RegExp(`^\\s*${PART}\\s`, 'i')
// Whether line `ln` (from 1) is in a part, not before the first.
function inPattern(state, ln) {
	for (let i = ln - 1; i >= 1; i--) if (PART_LINE.test(state.doc.line(i).text)) return true
	return false
}

// The painted lines in view.
function paintView(view) {
	const { state } = view
	const { names, colors, drums, muted, fresh } = state.field(info)
	const head = state.selection.main.head
	const caretLine = state.doc.lineAt(head).number
	const ruled = view.hasFocus && state.selection.main.empty ? ruler(state.doc.toString(), head) : null
	const w = Math.max(6, ...names.map((n) => n.length))
	const out = []
	for (const { from, to } of view.visibleRanges) {
		for (let pos = from; pos <= to;) {
			const line = state.doc.lineAt(pos)
			const at = line.from
			out.push((line.number === caretLine ? HERE : LINE).range(at))
			const drum = drums.has(MUSIC.exec(line.text)?.[1])
			let col = 0
			let label = false
			let sound, choice
			for (const [kind, text, voice] of paint(line.text, names)) {
				if (kind === 'inst') {
					sound = INSTRUMENTS.find((i) => i.name === text.toLowerCase())
					if (sound) out.push(addOption.range(at))
				}
				if (kind === 'opt' && sound) {
					const written = text.slice(0, -1).toLowerCase()
					const name = written === 'part' ? 'tones' : written
					choice = sound.options.includes(name) && VOICE_OPTIONS[name].choices
				} else if (kind === 'value' && choice) out.push(markOf('choice').range(at + col, at + col + text.length))
				else choice = null
				// the spaces after a label, however many were typed, take one letter
				if (label && kind === 'space') out.push(markOf('gap').range(at + col, at + col + text.length))
				label = kind === 'name' || (kind === 'word' && text === 'chords')
				const c = voice ? colors[voice] : null
				if (drum && col > line.text.indexOf('|') && (kind === 'note' || kind === 'rest')) {
					for (const m of text.matchAll(HIT_STEP)) {
						const start = at + col + m.index
						const end = start + m[0].length
						out.push(markOf(`${kind} step`, c, shade(m[0])).range(start, end))
						if (end > start + 1) out.push(markOf('touch').range(start + 1, end))
					}
				} else if (kind === 'name' && c) {
					if (!line.text.slice(0, col).trim() && inPattern(state, line.number)) out.push(dieOf(voice).range(at))
					const cls = `name chip${muted.has(voice) ? ' off' : ''}${fresh === voice ? ' fresh' : ''}`
					out.push(markOf(`${cls} wide`, c, null, voice, names.indexOf(voice), w).range(at + col, at + col + text.length))
				} else if (kind === 'word' && text === 'chords' && col === line.text.indexOf('chords')) {
					out.push(markOf('word wide', null, null, null, null, w).range(at + col, at + col + text.length))
				} else if (kind !== 'space') out.push(markOf(kind, c).range(at + col, at + col + text.length))
				col += text.length
			}
			for (const n of numbersIn(line.text)) out.push(markOf('num').range(at + n.start, at + n.end))
			if (ruled?.ln === line.number) for (const m of ruled.marks) out.push(markOf(m.cls).range(at + m.start, at + m.end))
			pos = line.to + 1
		}
	}
	return Decoration.set(out, true)
}

export const painted = ViewPlugin.fromClass(
	class {
		constructor(view) {
			this.decorations = paintView(view)
		}
		update(u) {
			if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || u.startState.field(info) !== u.state.field(info))
				this.decorations = paintView(u.view)
		}
	},
	{ decorations: (v) => v.decorations },
)

// The rest of the likeliest suggestion at the caret, at the end of its line:
// { from, to, insert, rest }, the suggestion going in over from…to; or null.
export function ghostAt(state) {
	const sel = state.selection.main
	if (!sel.empty) return null
	const line = state.doc.lineAt(sel.head)
	if (line.text.slice(sel.head - line.from).trim()) return null
	const s = suggest(state.doc.toString(), sel.head, state.field(info).key ?? undefined)
	if (!s) return null
	const picked = completionStatus(state) === 'active' && selectedCompletion(state)
	const item = picked ? s.items.find((i) => i.word === picked.label) : s.free && !s.likely ? null : s.items[0]
	const rest = item?.insert.slice(s.end - s.start)
	return rest ? { from: s.start, to: s.end, insert: item.insert, choice: item.choice, rest } : null
}

class Ghost extends WidgetType {
	constructor(text) {
		super()
		this.text = text
	}
	eq(o) {
		return o.text === this.text
	}
	toDOM() {
		const el = document.createElement('span')
		el.className = 'ghost'
		el.textContent = this.text
		return el
	}
	ignoreEvent() {
		return false
	}
}

export const ghost = ViewPlugin.fromClass(
	class {
		constructor() {
			this.decorations = Decoration.none
		}
		update(u) {
			const g = u.view.hasFocus && u.state.field(info).key ? ghostAt(u.state) : null
			const at = u.state.selection.main.head
			this.decorations = g ? Decoration.set([Decoration.widget({ widget: new Ghost(g.rest), side: 1 }).range(at)]) : Decoration.none
		}
	},
	{ decorations: (v) => v.decorations },
)

// A line's mistake, told at its end: the first it can fix, else the first;
// a click on its fix puts it in. The line gets a red edge.
const WRONG = Decoration.line({ class: 'wrong' })
class Note extends WidgetType {
	constructor(d) {
		super()
		this.d = d
	}
	eq(o) {
		return o.d.message === this.d.message && o.d.actions?.[0]?.name === this.d.actions?.[0]?.name
	}
	toDOM(view) {
		const el = document.createElement('span')
		el.className = 'note-end'
		el.textContent = this.d.message
		const fix = this.d.actions?.[0]
		if (fix) {
			const ins = document.createElement('ins')
			ins.textContent = fix.name
			ins.title = `Write ${fix.name} here`
			ins.onmousedown = (e) => {
				e.preventDefault()
				let from = null
				forEachDiagnostic(view.state, (d, f) => {
					if (d === this.d) from = f
				})
				if (from != null) fix.apply(view, from, from)
			}
			el.append(ins)
		}
		return el
	}
	ignoreEvent() {
		return true
	}
}

export const notes = ViewPlugin.fromClass(
	class {
		constructor(view) {
			this.decorations = this.build(view.state)
		}
		update(u) {
			this.decorations = this.build(u.state)
		}
		build(state) {
			const told = new Map()
			forEachDiagnostic(state, (d, from) => {
				const ln = state.doc.lineAt(from).number
				const was = told.get(ln)
				if (!was || (!was.actions?.length && d.actions?.length)) told.set(ln, d)
			})
			// The menu covers the slot being written: its line's note waits.
			const open = completionStatus(state) === 'active' ? state.doc.lineAt(state.selection.main.head).number : 0
			const out = [...told]
				.filter(([ln]) => ln !== open)
				.flatMap(([ln, d]) => {
					const line = state.doc.line(ln)
					return [WRONG.range(line.from), Decoration.widget({ widget: new Note(d), side: 2 }).range(line.to)]
				})
			return Decoration.set(out, true)
		}
	},
	{ decorations: (v) => v.decorations },
)

// What the shorthand stands for, drawn over the text and never in it: a
// pattern built on another shows the lines it gets from it in faded ink
// under its own; a % is the bar before it, faint; a _ is an empty bar.
// A click on a faded line makes it a real one (editor.jsx).
function pad(hit, col) {
	const el = document.createElement('span')
	el.className = 'step'
	el.dataset.hit = shade(hit)
	el.dataset.col = col
	el.textContent = hit[0]
	if (hit.length > 1) {
		const touch = document.createElement('span')
		touch.className = 'touch'
		touch.textContent = hit.slice(1)
		el.append(touch)
	}
	return el
}
function pieces(line, names, colors, drum) {
	const out = []
	let col = 0
	const inBars = line.indexOf('|')
	for (const [kind, text, voice] of paint(line, names)) {
		const c = voice ? colors[voice] : null
		if (drum && col > inBars && (kind === 'note' || kind === 'rest')) {
			for (const m of text.matchAll(HIT_STEP)) {
				const el = pad(m[0], col + m.index)
				el.classList.add(kind)
				if (c) el.style.setProperty('--c', c)
				out.push(el)
			}
		} else {
			const el = document.createElement('span')
			el.className = kind
			el.textContent = text
			el.dataset.col = col
			if (c) el.style.setProperty('--c', c)
			out.push(el)
		}
		col += text.length
	}
	return out
}
class Inherited extends WidgetType {
	constructor(lines, names, colors, drums) {
		super()
		this.lines = lines
		this.names = names
		this.colors = colors
		this.drums = drums
	}
	eq(o) {
		return (
			JSON.stringify([o.lines, o.names, o.colors, [...o.drums]]) === JSON.stringify([this.lines, this.names, this.colors, [...this.drums]])
		)
	}
	toDOM() {
		const el = document.createElement('div')
		el.className = 'inherited'
		this.lines.forEach((l, i) => {
			const row = document.createElement('div')
			row.className = 'line'
			row.dataset.i = i
			row.append(...pieces(l.text, this.names, this.colors, this.drums.has(l.voice)))
			el.append(row)
		})
		return el
	}
	ignoreEvent() {
		return false
	}
}
// A % or _ bar, as the bar it means.
class Again extends WidgetType {
	constructor(r, color, drum) {
		super()
		this.r = r
		this.color = color
		this.drum = drum
	}
	eq(o) {
		return o.r.bar === this.r.bar && o.r.silent === this.r.silent && o.color === this.color && o.drum === this.drum
	}
	toDOM() {
		const el = document.createElement('span')
		el.className = `again${this.r.silent ? ' silent' : ''}`
		if (this.color) el.style.setProperty('--c', this.color)
		const bar = this.r.bar || '    '
		if (this.drum) {
			const src = this.r.silent ? bar.replace(HIT_STEP, '.') : bar
			let at = 0
			for (const m of src.matchAll(HIT_STEP)) {
				el.append(src.slice(at, m.index), pad(m[0], m.index))
				at = m.index + m[0].length
			}
			el.append(src.slice(at))
		} else {
			el.textContent = this.r.silent ? ' '.repeat(bar.length) : bar
		}
		return el
	}
	ignoreEvent() {
		return !this.drum
	}
}

function meant(state) {
	const text = state.doc.toString()
	const { names, colors, drums } = state.field(info)
	const out = []
	for (const b of inherited(text))
		out.push(Decoration.widget({ widget: new Inherited(b.lines, names, colors, drums), block: true, side: 1 }).range(b.at))
	for (const r of repeats(text))
		out.push(Decoration.replace({ widget: new Again(r, colors[r.voice], drums.has(r.voice)) }).range(r.from, r.to))
	return Decoration.set(out, true)
}
export const meaning = StateField.define({
	create: meant,
	update: (v, tr) => (tr.docChanged || tr.startState.field(info) !== tr.state.field(info) ? meant(tr.state) : v),
	provide: (f) => EditorView.decorations.from(f),
})
