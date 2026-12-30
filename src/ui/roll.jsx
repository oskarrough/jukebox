// The black screen with the piano roll, redrawn every frame, the bars the
// score's caret is in lit. Which voices it finds sounding feeds the voices'
// activity edges. You draw on it: a click adds a note to the voice you're on
// (where it would go shows as an outline), a drag moves a note or, from its
// end, stretches it, a double-click deletes it, and a click on a drum lane
// switches that step. While you drag it shows the song as it will be, and
// you hear the note; letting go writes it into the score. A click on a note
// without dragging finds it in the score, and the tape holds still so a
// second click can delete it. The strip along the top is time: click it to
// jump there, drag it to pull the tape along, or scroll anywhere on the roll.
// A click on the chords under them picks that bar for the chord pad,
// which sits below the tape when it's open.
import { Show, onSettled } from 'solid-js'
import { across, drawRoll, hitRoll } from '../roll.js'
import { compile } from '../score.js'
import { prefersFlats, transposeToken } from '../key.js'
import { addNote, blocked, moveNote, nameOf, noteAt, placeAt, removeNote, setHit, snap, stretchNote, timeAt } from './draw.js'
import { jb } from './state.js'
import { ChordPad, holdChord } from './chord-pad.jsx'
import { Bricks } from './bricks.jsx'
import { yours } from '../../tools/take.js'
import { Piano } from './piano.jsx'

const TIPS = {
	note: 'Find this note in the score. Drag to move, double-click to delete.',
	end: 'Drag to change the note’s length',
	hit: 'Add or erase a hit. Drag across steps to change several.',
	jump: 'Jump here and find the pattern in the score',
	tape: 'Click to jump here or drag to scrub',
	chord: 'Open the chord pad. Drag up or down to change the chord.',
	broken: 'Fix this bar in the score to draw here',
	yours: 'See what on your surface played this',
	step: 'See what played this. Then ↑ and ↓ move its step on your sheet.',
}

export function Roll() {
	let canvas
	let brush
	// What a drag is doing, and the song as it will be: plain variables, read
	// by the frame as it draws, not signals.
	let drag = null
	let preview = null
	let ghost = null
	// How long the last note drawn was.
	let length = 0

	onSettled(() => {
		let frame = 0
		let levels = []
		let settled = false
		let last = null
		const size = { w: canvas.clientWidth, h: canvas.clientHeight }
		const ro =
			typeof ResizeObserver === 'function'
				? new ResizeObserver((entries) => {
						const r = entries[0]?.contentRect
						if (!r) return
						size.w = Math.round(r.width)
						size.h = Math.round(r.height)
						last = null
					})
				: null
		ro?.observe(canvas)
		const draw = () => {
			frame = requestAnimationFrame(draw)
			const song = jb.nowPlaying()
			if (!song) {
				if (last !== null) {
					canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
					last = null
				}
				return
			}
			const shown = preview ?? jb.previewSong() ?? song
			const at = jb.elapsed()
			const muted = jb.mutedSet()
			const marks = jb.marks()
			const bar = jb.padOpen() ? jb.target() : null
			const take = shownTake()
			const live = jb.live()
			// While stopped and idle with unchanged inputs, skip redrawing the identical frame.
			if (
				!live &&
				!drag &&
				settled &&
				last &&
				last.shown === shown &&
				last.at === at &&
				last.muted === muted &&
				last.marks === marks &&
				last.ghost === ghost &&
				last.bar === bar &&
				last.take === take &&
				last.takeLen === (take?.events?.length ?? 0) &&
				last.takePicked === take?.picked &&
				last.w === size.w &&
				last.h === size.h
			)
				return
			const sounding = drawRoll(canvas, shown, at, muted, marks, ghost, drag?.song, bar, take, size)
			last = {
				shown,
				at,
				muted,
				marks,
				ghost,
				bar,
				take,
				takeLen: take?.events?.length ?? 0,
				takePicked: take?.picked,
				w: size.w,
				h: size.h,
			}
			const next = song.voices.map((_, i) => (live && sounding.has(i) ? 1 : (levels[i] ?? 0) * 0.85))
			const quiet = (l) => (l < 0.01 ? 0 : l)
			const rounded = next.map(quiet)
			settled = !live && rounded.every((l) => l === 0)
			if (rounded.some((l, i) => Math.abs(l - quiet(levels[i] ?? 0)) > 0.01) || next.length !== levels.length) jb.setLevels(rounded)
			levels = next
		}
		draw()
		// Scrolling winds the tape; it plays on once you stop.
		let rest = 0
		const wind = (e) => {
			if (e.ctrlKey || e.metaKey || drag || !jb.nowPlaying()) return
			e.preventDefault()
			const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
			const px = e.deltaMode === 1 ? by * 16 : by
			ghost = null
			jb.scrub(Math.max(0, jb.elapsed() + px * perPixel()))
			clearTimeout(rest)
			rest = setTimeout(jb.letGo, 200)
		}
		canvas.addEventListener('wheel', wind, { passive: false })
		return () => {
			ro?.disconnect()
			cancelAnimationFrame(frame)
			clearTimeout(rest)
			canvas.removeEventListener('wheel', wind)
		}
	})

	// Your take, with the step in hand marked on it.
	const shownTake = () => {
		const take = yours.take
		if (take) take.picked = yours.picked
		return take
	}
	const perPixel = () => across(canvas.clientWidth) / canvas.clientWidth

	// The song and its text, when what's written is what plays: only then can
	// a change on the roll find its place in the score.
	const current = () => {
		const song = jb.nowPlaying()
		return song && !jb.parsed().errors.length && song.voices.length ? { song, text: jb.text() } : null
	}
	const hitAt = (e, song, frame) => {
		const box = canvas.getBoundingClientRect()
		return hitRoll(canvas, song, jb.elapsed(), e.clientX - box.left, e.clientY - box.top, frame, yours.take)
	}
	// The brush never silently follows the caret or a different voice's note.
	const voiceFor = (song) => song.voices.find((v) => v.name === jb.activeVoice() && !v.drum)
	const ownEvent = (song, hit) => hit.event && (song.voices[hit.event.v].drum || song.voices[hit.event.v].name === jb.activeVoice())
	// Another voice's note: clicking it picks that voice up as the brush.
	const otherVoice = (song, hit) => hit.event && !ownEvent(song, hit) && song.voices[hit.event.v]
	const sectionOf = (song, place) => song[place.tl].sections[place.i]
	const span = (cur, place, length = 1) => timeAt(cur.text, cur.song, place, place.st + length) - timeAt(cur.text, cur.song, place)
	const halfStep = (d, t) => span(d, placeAt(d.text, d.song, t) ?? d.from) / 2
	// Where an event on the roll is in the song, from the moment clicked.
	function placeOf(song, hit) {
		const e = hit.event
		const tl = song.intro.sections.includes(hit.section) ? 'intro' : 'loop'
		return { tl, i: e.s, off: hit.off, b: e.b, st: e.st }
	}
	// The pointer is over the performance. Write on the grid underneath it.
	const gridTime = (t, v) => Math.max(0, t - (v.offset ?? 0) / 1000)
	const attack = (cur, place, v) => Math.max(0, timeAt(cur.text, cur.song, place) + (v.offset ?? 0) / 1000)
	// The pitch to write for `m` on screen, and back: the voice's and the
	// section's transposition between them.
	const shift = (song, place, v) => v.trans + sectionOf(song, place).trans

	// How many steps from `from` reach the step under `t`, that one too:
	// to the end of the bar past it, one before it.
	function reach(cur, from, t) {
		const to = placeAt(cur.text, cur.song, t)
		if (!to) return 1
		const sec = sectionOf(cur.song, from)
		const at = (p) => [p.tl === 'loop' ? 1 : 0, p.i, p.b]
		const later =
			at(to)
				.map((n, k) => Math.sign(n - at(from)[k]))
				.find((n) => n) ?? 0
		if (later) return later > 0 ? sec.beats * sec.steps - from.st : 1
		return Math.max(1, to.st - from.st + 1)
	}

	// A note about to be added at `hit` by voice `v`: the edit and its
	// outline. Drawn from `from`, it reaches as far as the pointer.
	function adding(cur, hit, v, from = null) {
		const t = gridTime(hit.t, v)
		const place = from ?? placeAt(cur.text, cur.song, t)
		if (!place || hit.m == null) return null
		const sec = sectionOf(cur.song, place)
		const n = sec.beats * sec.steps
		const len = from ? reach(cur, from, t) : length || sec.steps
		const m = snap(cur.song, place, hit.m - shift(cur.song, place, v), jb.key())
		const out = addNote(cur.text, cur.song, place, v.name, m, Math.min(len, n - place.st), jb.key())
		if (!out) return { place, blocked: blocked(cur.text, cur.song, place, v.name) ?? 'broken' }
		const show = m + shift(cur.song, place, v)
		const i = cur.song.voices.indexOf(v)
		return { place, out, m, ghost: { t: attack(cur, place, v), d: span(cur, place, out.len), v: i, m: show } }
	}

	// Pointing: the cursor, the tooltip and the outline say what a click does.
	function hover(e) {
		if (drag) return
		const song = jb.nowPlaying()
		const cur = current()
		ghost = null
		if (!song) return say('default', '')
		const hit = hitAt(e, song)
		if (hit.tape) return say('grab', TIPS.tape)
		if (hit.yours) return say('pointer', hit.yours.surface === 'steps' ? TIPS.step : TIPS.yours)
		if (!cur) return say('pointer', hit.event ? 'Jump here and find the note in the score' : TIPS.jump)
		if (hit.bar) return say('pointer', TIPS.chord)
		const other = otherVoice(cur.song, hit)
		if (other) return say('copy', `Draw with ${other.name}`)
		if (ownEvent(cur.song, hit)) {
			if (cur.song.voices[hit.event.v].drum) return say('pointer', TIPS.hit)
			return hit.end ? say('ew-resize', TIPS.end) : say('grab', TIPS.note)
		}
		if (hit.lane != null) {
			const v = cur.song.voices[hit.lane]
			const place = placeAt(cur.text, cur.song, gridTime(hit.t, v))
			const can = place && (setHit(cur.text, cur.song, place, v.name, true) ?? setHit(cur.text, cur.song, place, v.name, false))
			if (!can) return refuse(cur, place, v)
			ghost = { t: attack(cur, place, v), d: span(cur, place), v: hit.lane }
			return say('pointer', TIPS.hit)
		}
		const v = voiceFor(cur.song)
		const add = v && adding(cur, hit, v)
		if (!add) return say('pointer', TIPS.jump)
		if (add.blocked) return refuse(cur, add.place, v)
		ghost = add.ghost
		say('crosshair', `Add a note to ${v.name}. Drag to set its length.`)
		brush.hidden = false
		brush.style.setProperty('--p', jb.colors()[cur.song.voices.indexOf(v)])
	}
	function refuse(cur, place, v) {
		const why = place && blocked(cur.text, cur.song, place, v.name)
		say('not-allowed', why === 'muted' ? `Unmute ${v.name} in this pattern to draw here` : TIPS.broken)
	}
	function say(cursor, tip) {
		brush.hidden = true
		canvas.style.cursor = cursor
		if (canvas.ariaDescription !== tip) canvas.ariaDescription = tip
	}

	// The old click: jump to the moment, and to the note or pattern in the score.
	function jump(hit) {
		jb.seek(hit.t)
		if (hit.event) jb.showNote(hit.event, hit.section)
		else if (hit.section) jb.reveal(hit.section.ln)
	}

	function press(e) {
		const song = jb.nowPlaying()
		if (e.button !== 0 || !song) return
		const cur = current()
		const hit = hitAt(e, song)
		if (hit.tape) {
			drag = { kind: 'tape', x: e.clientX, moved: false, hit }
			canvas.setPointerCapture(e.pointerId)
			return
		}
		// Anything else you press on the roll puts the step in hand down.
		if (!hit.yours) yours.letGo?.()
		if (hit.yours) {
			// Open the note where it was pressed. A Steps note still on its sheet is
			// in hand too: while the roll has the keyboard, ↑ and ↓ move its step.
			yours.pick?.(hit.yours, new DOMRect(e.clientX, e.clientY))
			if (yours.hold?.(hit.yours)) canvas.focus({ preventScroll: true })
			else yours.letGo?.()
			return
		}
		if (hit.bar) {
			const { section, b } = hit.bar
			const box = canvas.getBoundingClientRect()
			const pick = () => jb.pickBar(section.name, b)
			return cur ? holdChord(e, { pattern: section.name, bar: b, x: e.clientX, y: box.top + 26, click: pick }) : pick()
		}
		if (!cur) return jump(hit)
		const other = otherVoice(cur.song, hit)
		if (other) {
			jb.chooseVoice(other.name)
			jb.showNote(hit.event, hit.section)
			return
		}
		const start = { ...cur, x: e.clientX, y: e.clientY, moved: false, next: null, key: null }
		if (ownEvent(cur.song, hit)) {
			const v = cur.song.voices[hit.event.v]
			const place = placeOf(cur.song, hit)
			if (v.drum) drag = { ...start, kind: 'hits', v, from: place }
			else {
				const note = noteAt(cur.text, cur.song, place, v.name)
				if (!note) return jump(hit)
				const s = shift(cur.song, place, v)
				const at = timeAt(cur.text, cur.song, place)
				drag = {
					...start,
					kind: hit.end ? 'stretch' : 'move',
					v,
					from: place,
					note,
					hit,
					grab: hit.pitch - s,
					dt: hit.t - at,
					dm: hit.m - hit.pitch,
				}
			}
		} else if (hit.lane != null) drag = { ...start, kind: 'hits', v: cur.song.voices[hit.lane] }
		else {
			const v = voiceFor(cur.song)
			const add = v && adding(cur, hit, v)
			if (!add) return jump(hit)
			if (add.blocked) return
			drag = { ...start, kind: 'add', v, from: add.place }
		}
		ghost = null
		canvas.setPointerCapture(e.pointerId)
		move(e)
	}

	// Works out what the drag has got to, shows it and plays it.
	function move(e) {
		brush.style.left = `${e.clientX}px`
		brush.style.top = `${e.clientY}px`
		if (!drag) return hover(e)
		const d = drag
		if (d.kind === 'tape') {
			if (!d.moved) {
				if (Math.abs(e.clientX - d.x) < 4) return
				d.moved = true
				d.x = e.clientX
				d.from = jb.elapsed()
				say('grabbing', '')
			}
			return jb.scrub(Math.max(0, d.from - (e.clientX - d.x) * perPixel()))
		}
		if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3) d.moved = true
		const hit = hitAt(e, d.song, d.song)
		const key = jb.key()
		let next = null
		let token = null
		let id
		if (d.kind === 'add') {
			d.m = hit.m ?? d.m
			const add = adding(d, { ...hit, m: d.m }, d.v, d.from)
			if (!add?.out) return
			id = `${add.m}:${add.out.len}`
			next = add.out
			length = add.out.len
			token = nameOf(d.text, add.m + sectionOf(d.song, d.from).trans, key)
		} else if (d.kind === 'stretch') {
			const t = gridTime(hit.t, d.v)
			const len = reach(d, { ...d.from, st: d.note.st }, t - halfStep(d, t))
			id = `${len}`
			next = stretchNote(d.text, d.song, d.from, d.v.name, len) ?? { text: d.text, unchanged: true }
			length = len
		} else if (d.kind === 'move') {
			if (!d.moved) return
			const to = placeAt(d.text, d.song, Math.max(0, hit.t - d.dt + halfStep(d, hit.t - d.dt)))
			if (!to) return
			const trans = sectionOf(d.song, to).trans
			const by = hit.m == null ? 0 : snap(d.song, to, hit.m - d.dm - d.v.trans - trans, key) - d.grab
			id = `${to.tl}${to.i}:${to.b}:${to.st}:${by}`
			const home = id === `${d.from.tl}${d.from.i}:${d.from.b}:${d.note.st}:0`
			next = home ? { text: d.text, unchanged: true } : moveNote(d.text, d.song, d.from, to, d.v.name, by, key)
			const chord = /[[+]/.test(d.note.head)
			token = chord ? transposeToken(d.note.head, by + trans, prefersFlats(key)) : nameOf(d.text, d.grab + by + trans, key)
		} else {
			// a drum lane: each step crossed switches the way the first did
			const cur = d.cur ?? d
			const place = !d.moved && d.from ? d.from : placeAt(cur.text, cur.song, gridTime(hit.t, d.v))
			if (!place) return
			id = `${place.tl}${place.i}:${place.b}:${place.st}`
			if ((d.seen ??= new Set()).has(id)) return
			d.seen.add(id)
			d.on ??= !!setHit(cur.text, cur.song, place, d.v.name, true)
			next = setHit(cur.text, cur.song, place, d.v.name, d.on)
			if (!next) return
			d.cur = { text: next.text, song: compile(next.text) }
			token = d.on ? 'x' : null
		}
		if (id === d.key || !next) return
		d.key = id
		d.next = next
		preview = next.unchanged ? null : (d.cur?.song ?? compile(next.text))
		if (preview?.errors.length) preview = null
		if (token) jb.audition(next.text, d.v.name, token)
	}

	function release(e) {
		const d = drag
		if (!d) return
		drag = null
		preview = null
		if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
		if (d.kind === 'tape') {
			if (d.moved) jb.letGo()
			else jump(d.hit)
			return hover(e)
		}
		const click = !d.moved && (d.kind === 'move' || d.kind === 'stretch')
		if (click) jb.showNote(d.hit.event, d.hit.section)
		else if (d.next && !d.next.unchanged && d.next.text !== d.text) jb.draw(d.next.text, d.next.ln, d.next.col)
		hover(e)
	}

	// With a played step in hand the arrows are its pitch. The roll only has the keyboard after a
	// click on such a note, so every other shortcut is as it was.
	function nudge(e) {
		if (!yours.picked || e.altKey || e.ctrlKey || e.metaKey) return
		if (e.key === 'Escape') return yours.letGo()
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
		e.preventDefault()
		e.stopPropagation()
		yours.nudge(e.key === 'ArrowUp' ? 1 : -1)
	}

	// A double-click on a note deletes it.
	function remove(e) {
		const cur = current()
		if (!cur) return
		const hit = hitAt(e, cur.song)
		const v = hit.event && cur.song.voices[hit.event.v]
		if (!v || v.drum || v.name !== jb.activeVoice()) return
		const out = removeNote(cur.text, cur.song, placeOf(cur.song, hit), v.name)
		if (out) jb.draw(out.text, out.ln, out.col)
	}

	return (
		<section class="screen">
			<canvas
				id="roll"
				ref={canvas}
				aria-label="Piano roll"
				aria-description={TIPS.jump}
				tabIndex={-1}
				onKeyDown={nudge}
				onFocus={() => yours.keys?.(true)}
				onBlur={() => yours.keys?.(false)}
				onPointerDown={press}
				onPointerMove={move}
				onPointerUp={release}
				onPointerCancel={() => {
					if (drag?.kind === 'tape') jb.letGo()
					drag = preview = null
				}}
				onPointerLeave={() => {
					brush.hidden = true
					if (!drag) ghost = null
				}}
				onDblClick={remove}
			/>
			<span class="tape-brush" ref={brush} hidden aria-hidden="true" />
			<Show when={jb.piano()}>
				<Piano />
			</Show>
			<Show when={jb.padOpen()}>
				<ChordPad />
			</Show>
			<Show when={jb.bricksOpen()}>
				<Bricks />
			</Show>
		</section>
	)
}
