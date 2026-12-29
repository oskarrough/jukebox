import { drawRoll, hitRoll, voiceColors } from '../src/roll.js'
import { chordAtStep } from './backings.js'
import { madeBy } from './surfaces.js'

// A projection only: these notes never go back to the scheduler. Keep one lap
// of your part on the page even when you flip just after a loop boundary.
// Each backing has its own, so the take you played over one waits while you try another.
export function liveScore(song, channels, rows, canvas, inspect) {
	const { loop } = song
	const section = loop.sections[0]
	// Only three drum lanes, one per row, even if the sound changes mid-take.
	// The original event keeps its actual synth channel for inspection.
	const voices = channels.filter((v, i) => i < song.voices.length || !v.drum).concat(rows.toReversed())
	const lane = (n) => (n.surface === 'drums' ? voices.length - 1 - n.row : voices.indexOf(channels[n.event.v]))
	const colors = voiceColors({ voices })
	const notes = []
	const cells = Array.from({ length: section.bars }, (_, i) => {
		const bar = document.createElement('div')
		const label = document.createElement('strong')
		const from = i * section.beats * section.steps
		const steps = Array.from({ length: section.beats * section.steps }, (_, k) => chordAtStep(section, from + k))
		label.textContent = [i + 1, [...new Set(steps)].flatMap((c) => c?.sym ?? []).join(' ')].filter(Boolean).join(' · ')
		bar.append(label)
		return bar
	})
	let roll, lap, drawnAt
	function trim(at) {
		while (notes.length && notes[0].note.event.t <= at - loop.dur) {
			notes.shift().el.remove()
			roll = null
		}
	}
	function add(n) {
		const { event } = n
		trim(event.t)
		const el = document.createElement('button')
		el.onclick = () => inspect('Note', n)
		el.textContent = n.label
		el.style.setProperty('--tone', colors[lane(n)])
		el.style.order = Math.round((event.t % loop.dur) * 1000)
		el.title = `${n.inst} · ${madeBy(n).full} · ${(event.t % loop.dur).toFixed(2)} s`
		cells[Math.floor((event.t % loop.dur) / section.barDur)].append(el)
		notes.push({ el, note: n })
		roll = null
	}
	function draw(at, muted) {
		trim(at)
		if (canvas.hidden) return
		// Unfold the backing around the playhead. Only the backing repeats;
		// drawing a take as a loop would show future crossings that never happened.
		const turn = Math.floor(at / loop.dur)
		if (!roll || lap !== turn) {
			lap = turn
			const intro = { events: [], sections: [], dur: (lap + 2) * loop.dur }
			for (let i = Math.max(0, lap - 1); i <= lap + 1; i++) {
				const start = i * loop.dur
				intro.sections.push({ ...section, start })
				for (const e of loop.events) intro.events.push({ ...e, t: start + e.t, source: { event: e } })
			}
			for (const { note } of notes) intro.events.push({ ...note.event, v: lane(note), source: note })
			roll = { voices, intro, loop: song.intro }
		}
		drawnAt = at
		drawRoll(canvas, roll, at, muted)
		const bar = Math.floor((at % loop.dur) / section.barDur)
		cells.forEach((cell, i) => cell.classList.toggle('here', i === bar))
	}
	function pick(e) {
		if (!roll) return
		const { event, bar, tape } = hitRoll(canvas, roll, drawnAt, e.offsetX, e.offsetY)
		if (event) inspect('Note', event.source)
		else inspect(bar ? 'Harmony' : tape ? 'Pattern' : 'Score')
	}
	function show(bars) {
		bars.replaceChildren(...cells)
		canvas.onclick = pick
	}
	return { add, reset: () => trim(Infinity), draw, show }
}
