// 01 Contour: draw a melody line across the loop. x is time, y is pitch.
// Gaps are rests. The host has the sound, through these, all optional:
//   interpretation()   'breath' | 'notes' | 'landings', read live: how the sound it has now takes the line
//                      (lib/contour-interpretation.js); 'notes' without it
//   playNote(note)     { interpretation, time, duration, velocity, step, slot, y }, with midi unless it's a landing.
//                      A breath comes whole, with notes: [{ at, duration, midi, slot }] in seconds from time
//   stopNote({ time }) the breath or note still sounding ends there: the line changed under it. If the line goes
//                      on, a playNote at the same time follows
//   previewNote(note)  the press under your hand, to be heard at once
// For a host: snapshot() is { ys }, the line to save, and setState takes it. pause() forgets what's sounding.
// Call it on stop, seek and switching away: the next step picks the line up from where it is.
import { kit } from './lib/kit.js'
import { withPointer, view, theme, SLOTS, clamp, subSlots, absOf, stepSpan } from './lib/util.js'
import { interpret, remainder } from './lib/contour-interpretation.js'

function gen() {
	const ys = []
	let y = Math.random()
	for (let s = 0; s < SLOTS; s++) {
		if (s % 4 === 0) y = clamp(y + (Math.random() - 0.5) * 0.5, 0.05, 0.95)
		ys.push(Math.random() < 0.85 ? +y.toFixed(3) : null)
	}
	return { ys }
}

export default {
	id: 'contour',
	glyph: '<path d="M3 22l5-7 4 3 6-11 5 7 6-4"/>',
	name: 'Contour',
	how: 'Draw a line left to right; height is pitch. Shift-drag erases.',
	params: {
		range: { value: 12, min: 5, max: 20, step: 1 },
		octave: { value: 0, min: -2, max: 1, step: 1 },
		glide: { value: 0.05, min: 0, max: 0.4, step: 0.01 },
		wave: { value: 'triangle', options: ['sine', 'triangle', 'sawtooth', 'square'] },
		cutoff: { value: 2400, min: 200, max: 9000, step: 10 },
		articulate: { value: true },
	},
	optional: ['w'], // parts saved before per-slot waves have none
	sample: (steps) => gen(steps),
	create(ctx) {
		const { audio, params, clock } = ctx
		const engine = kit(audio)
		const th = theme(ctx)
		const size = [1, 1]
		// w: a wave per slot, from parts saved when Contour had a voice of its own; kept as it came, never heard
		const state = { ys: Array(SLOTS).fill(null), w: Array(SLOTS).fill(null) }

		const toDeg = (y) => Math.round((1 - y) * params.range)
		const toMidi = (y) => engine.degree(toDeg(y), params.octave)
		let lastSlot = null

		// what the line means to its sound, and what it was last given, in slots since the jam began
		const VELOCITY = 0.6
		const interpretation = () => ctx.interpretation?.() ?? 'notes'
		const parts = (as) => interpret(state.ys, as, toMidi)
		let sounding = null // { as, from, end, notes: [{ at, len, midi }] }
		const pitchDue = (at) =>
			sounding && at >= sounding.from && at < sounding.end ? sounding.notes.find((x) => at < sounding.from + x.at + x.len).midi : null

		function perform(i, time, dur) {
			const as = interpretation()
			const loop = Math.floor(absOf(clock, time) / clock.steps)
			const slotDur = (dur * clock.steps) / SLOTS
			const send = (part, t) => {
				const note = {
					interpretation: as,
					time: t,
					duration: stepSpan(clock, t, part.len, slotDur),
					velocity: VELOCITY,
					step: i,
					slot: part.slot,
					y: state.ys[part.slot],
				}
				if (as !== 'landings') note.midi = part.midi ?? part.notes[0].midi
				if (as === 'breath')
					note.notes = part.notes.map((x) => ({
						at: stepSpan(clock, t, x.at, slotDur),
						duration: stepSpan(clock, t + stepSpan(clock, t, x.at, slotDur), x.len, slotDur),
						midi: x.midi,
						slot: (part.slot + x.at) % SLOTS,
					}))
				ctx.playNote?.(note)
			}
			subSlots(i, time, dur, clock.steps, (s, t) => {
				const at = loop * SLOTS + s
				const due = pitchDue(at)
				if (as === 'landings') {
					if (due !== null) ctx.stopNote?.({ time: t })
					sounding = null
					const hit = parts(as).find((p) => p.slot === s)
					if (hit) send(hit, t)
					return
				}
				// What was handed over still fits the line here: nothing to do. Otherwise it was edited, retuned or
				// given to another kind of sound, or this is where something starts.
				const y = state.ys[s]
				const midi = y === null ? null : toMidi(y)
				if (midi === due && (due === null || sounding.as === as)) return
				if (due !== null) ctx.stopNote?.({ time: t })
				const part = remainder(parts(as), s, SLOTS)
				sounding = part && {
					as,
					from: at,
					end: at + part.len,
					notes: part.notes ?? [{ at: 0, len: part.len, midi: part.midi }],
				}
				if (part) send(part, t)
			})
		}

		// Your press, and for notes each new pitch you drag to. Dragging a breath or a landing makes no new one.
		let heard = null
		function hear(e) {
			if (!ctx.previewNote || e.alt) return
			const as = interpretation()
			const slot = clamp(Math.floor(e.x * SLOTS), 0, SLOTS - 1)
			const y = state.ys[slot]
			const midi = toMidi(y)
			if (e.type !== 'down' && (as !== 'notes' || midi === heard)) return
			heard = midi
			const duration = 2 * clock.stepDur
			const note = {
				interpretation: as,
				time: audio.currentTime,
				duration,
				velocity: VELOCITY,
				step: Math.floor((slot * clock.steps) / SLOTS),
				slot,
				y,
			}
			if (as !== 'landings') note.midi = midi
			if (as === 'breath') note.notes = [{ at: 0, duration, midi, slot }]
			ctx.previewNote(note)
		}

		// The line, plain, with what it plays marked on it. Slots sit where the playhead
		// reaches them, so a mark is under it as it sounds.
		function drawInterpreted(g, w, h, clock) {
			const as = interpretation()
			const t = view(clock)
			const sw = w / SLOTS
			const k = clamp(Math.min(w, h) / 150, 1, 3)
			const keyY = (slot) => (1 - toDeg(state.ys[slot]) / params.range) * h
			const marks = parts(as)
			if (as !== 'landings') {
				g.strokeStyle = th.faint
				g.lineWidth = 1
				for (let d = 0; d <= params.range; d++) {
					const y = Math.round((1 - d / params.range) * (h - 1)) + 0.5
					g.beginPath()
					g.moveTo(0, y)
					g.lineTo(w, y)
					g.stroke()
				}
			}
			g.strokeStyle = as === 'notes' ? th.dim : th.fg
			g.lineWidth = (as === 'breath' ? 2 : 1.2) * k
			g.lineJoin = g.lineCap = 'round'
			g.beginPath()
			state.ys.forEach((y, s) => {
				if (y === null) return
				if (s === 0 || state.ys[s - 1] === null) g.moveTo(s * sw, y * h)
				g.lineTo(s * sw, y * h)
				if (state.ys[s + 1] == null) g.lineTo((s + 1) * sw, y * h)
			})
			g.stroke()
			for (const p of marks) {
				// lit from when the playhead reaches it until it has gone by
				const past = (t.phase * SLOTS - p.slot + SLOTS) % SLOTS
				const lit = t.playing && past < Math.max(p.len, 2)
				const x = p.slot * sw
				g.fillStyle = lit ? th.accent : th.fg
				if (as === 'notes') {
					const y = keyY(p.slot)
					const width = p.len * sw - Math.min(2, sw * 0.25)
					// a key held over the seam comes in again at the left
					g.fillRect(x, y - 2 * k, width, 4 * k)
					if (x + width > w) g.fillRect(x - w, y - 2 * k, width, 4 * k)
					continue
				}
				const r = (as === 'breath' ? 3 : lit ? 6 : 4.5) * k
				g.beginPath()
				g.arc(Math.max(x, r), state.ys[p.slot] * h, r, 0, Math.PI * 2) // whole at the left edge
				g.fill()
			}
			// a breath is one long sound: a dot rides it
			const y = state.ys[Math.floor(t.phase * SLOTS)]
			if (as !== 'breath' || y == null || !t.playing) return
			g.fillStyle = th.accent
			g.beginPath()
			g.arc(t.phase * w, y * h, 3.5 * k, 0, Math.PI * 2)
			g.fill()
		}

		function paint(x, y, erase) {
			const s = clamp(Math.floor(x * SLOTS), 0, SLOTS - 1)
			// each slot keeps the height you gave it, so start past the one you came from
			const prev = lastSlot ?? s
			const from = prev + Math.sign(s - prev)
			const a = Math.min(from, s),
				b = Math.max(from, s)
			for (let i = a; i <= b; i++) {
				state.ys[i] = erase ? null : clamp(y, 0, 1)
				state.w[i] = null
			}
			lastSlot = s
		}

		return {
			state,
			pointer: withPointer(size, (e) => {
				if (e.type === 'down') {
					lastSlot = null
					paint(e.x, e.y, e.alt)
					hear(e)
				} else if (e.type === 'move' && e.pressed) {
					paint(e.x, e.y, e.alt)
					hear(e)
				} else if (e.type === 'up') lastSlot = null
			}),
			step: perform,
			frame(g, w, h, clock) {
				size[0] = w
				size[1] = h
				drawInterpreted(g, w, h, clock)
			},
			setState(s) {
				state.ys = s.ys.slice()
				state.w = Array.from({ length: SLOTS }, (_, i) => s.w?.[i] ?? null)
			},
			clear() {
				state.ys.fill(null)
				state.w.fill(null)
			},
			// to save: only the line
			snapshot: () => ({ ys: state.ys.slice() }),
			pause() {
				sounding = null
			},
			dispose() {},
		}
	},
}
