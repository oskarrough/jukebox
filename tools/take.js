import { drawRoll, hitRoll, voiceColors } from '../src/roll.js'
import { chordAtStep, nthSection, placeAt } from './backings.js'
import { madeBy } from './surfaces.js'

const NOTHING = { events: [], sections: [], dur: 0 }

// A projection only: these notes never go back to the scheduler. A note stays on the page until its bar
// comes round again, so what you played just before a loop boundary is still there; an intro's stay.
// Each backing has its own, so the take you played over one waits while you try another.
export function liveScore(on, rows, canvas, inspect) {
	const { song, voices: channels, sections, events } = on
	// Only three drum lanes, one per row, even if the sound changes mid-take.
	// The original event keeps its actual synth channel for inspection.
	const voices = channels.filter((v, i) => i < song.voices.length || !v.drum).concat(rows.toReversed())
	const lane = (n) => (n.surface === 'drums' ? voices.length - 1 - n.row : voices.indexOf(channels[n.event.v]))
	const colors = voiceColors({ voices })
	const notes = []
	const heard = sections.map((_, i) => events.filter((e) => e.s === i))
	const bars = sections.flatMap((section) => Array.from({ length: section.bars }, (_, i) => ({ section, i })))
	const cells = bars.map(({ section, i }) => {
		const bar = document.createElement('div')
		const label = document.createElement('strong')
		const from = i * section.beats * section.steps
		const steps = Array.from({ length: section.beats * section.steps }, (_, k) => chordAtStep(section, from + k))
		label.textContent = [sections.length > 1 && !i ? section.name : i + 1, [...new Set(steps)].flatMap((c) => c?.sym ?? []).join(' ')]
			.filter(Boolean)
			.join(' · ')
		bar.append(label)
		return bar
	})
	function cellAt(t) {
		const { section, at } = placeAt(on, t)
		return cells[section.step / (section.beats * section.steps) + Math.floor(at / section.barDur)]
	}
	let roll, frame, near, drawnAt, here
	function trim(at) {
		const first = notes.findIndex((n) => n.note.event.t >= song.intro.dur)
		while (first >= 0 && notes[first]?.note.event.t <= at - song.loop.dur) {
			notes.splice(first, 1)[0].el.remove()
			roll = null
		}
	}
	function reset() {
		for (const { el } of notes.splice(0)) el.remove()
		roll = null
	}
	function add(n) {
		const { event } = n
		trim(event.t)
		const el = document.createElement('button')
		el.onclick = () => inspect('Note', n)
		el.textContent = n.label
		el.style.setProperty('--tone', colors[lane(n)])
		const { at } = placeAt(on, event.t)
		el.style.order = Math.round(at * 1000)
		el.title = `${n.inst} · ${madeBy(n).full} · ${at.toFixed(2)} s`
		cellAt(event.t).append(el)
		notes.push({ el, note: n })
		roll = null
	}
	function draw(at, muted) {
		trim(at)
		if (canvas.hidden) return
		// Unfold the backing around the playhead. Only the backing repeats;
		// drawing a take as a loop would show future crossings that never happened.
		// The sections either side of this one are all the roll has room for.
		const { n } = placeAt(on, at)
		if (!roll || near !== n) {
			near = n
			const yours = notes.map(({ note }) => ({ ...note.event, v: lane(note), source: note }))
			const intro = { events: [], sections: [], dur: 0 }
			for (let i = Math.max(0, n - 1); i <= n + 1; i++) {
				const { section, start } = nthSection(on, i)
				intro.sections.push({ ...section, start })
				intro.dur = start + section.dur
				for (const e of heard[sections.indexOf(section)]) intro.events.push({ ...e, t: start + e.t - section.start, source: { event: e } })
			}
			intro.events.push(...yours)
			roll = { voices, intro, loop: NOTHING }
			// Pitches and lanes hold still from one section to the next.
			frame = { voices, intro: { events: [...events, ...yours], sections, dur: 0 }, loop: NOTHING }
		}
		drawnAt = at
		drawRoll(canvas, roll, at, muted, undefined, undefined, frame)
		const cell = cellAt(at)
		if (cell === here && cell.classList.contains('here')) return
		for (const c of cells) c.classList.toggle('here', c === cell)
		// Keep the row you're in under the one you just played; rows are four bars.
		if (here?.offsetTop !== cell.offsetTop) {
			const above = cells[Math.max(0, cells.indexOf(cell) - 4)]
			cell.parentElement.scrollTop = above.offsetTop - cell.parentElement.offsetTop
		}
		here = cell
	}
	function pick(e) {
		if (!roll) return
		const { event, bar, tape } = hitRoll(canvas, roll, drawnAt, e.offsetX, e.offsetY, frame)
		if (event) inspect('Note', event.source)
		else inspect(bar ? 'Harmony' : tape ? 'Pattern' : 'Score')
	}
	function show(root) {
		root.replaceChildren(...cells)
		here = null
		canvas.onclick = pick
	}
	return { add, reset, draw, show }
}
