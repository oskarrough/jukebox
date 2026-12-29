import { drawRoll, voiceColors } from '../src/roll.js'

// A projection only: these notes never go back to the scheduler. Keep one lap
// of Swarm on the page even when you flip just after a loop boundary.
export function liveScore(song, voices, canvas, bars) {
	const { loop } = song
	const section = loop.sections[0]
	const colors = voiceColors({ voices })
	const notes = []
	const cells = Array.from({ length: section.bars }, (_, i) => {
		const bar = document.createElement('div')
		const label = document.createElement('strong')
		const chords = section.chords.filter((c) => Math.floor(c.step / (section.beats * section.steps)) === i)
		label.textContent = `${i + 1} · ${chords.map((c) => c.sym).join(' ')}`
		bar.append(label)
		bars.append(bar)
		return bar
	})
	let roll, lap
	function trim(at) {
		while (notes.length && notes[0].event.t <= at - loop.dur) {
			notes.shift().el.remove()
			roll = null
		}
	}
	function add(n) {
		const { event } = n
		trim(event.t)
		const el = document.createElement('span')
		el.textContent = n.pitch
		el.style.setProperty('--tone', colors[event.v])
		el.style.order = Math.round((event.t % loop.dur) * 1000)
		el.title = `${n.inst} · wire ${n.wire + 1} · ${(event.t % loop.dur).toFixed(2)} s`
		cells[Math.floor((event.t % loop.dur) / section.barDur)].append(el)
		notes.push({ event, el })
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
				for (const e of loop.events) intro.events.push({ ...e, t: start + e.t })
			}
			for (const n of notes) intro.events.push(n.event)
			roll = { voices, intro, loop: song.intro }
		}
		drawRoll(canvas, roll, at, muted)
		const bar = Math.floor((at % loop.dur) / section.barDur)
		cells.forEach((cell, i) => cell.classList.toggle('here', i === bar))
	}
	return { add, reset: () => trim(Infinity), draw }
}
