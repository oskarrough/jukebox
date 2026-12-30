// 01 Contour: draw a melody line across the loop. x is time, y is pitch.
// One gliding voice follows it; gaps are rests. Each stroke is inked in a wave (sine, triangle, saw, square)
// and drawn as that wave, so a line can go from a hum to a buzz mid-phrase.
//
// A host with its own sound can pass these, all optional; with playNote or previewNote nothing goes to ctx.out.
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
import { wave } from './lib/demo.js'
import { interpret, remainder } from './lib/contour-interpretation.js'

const WAVES = ['sine', 'triangle', 'sawtooth', 'square']
const INKS = [
	['sine', '<path d="M3 16C7 4 11 4 16 16S25 28 29 16"/>'],
	['triangle', '<path d="M3 16L9.5 6L22.5 26L29 16"/>'],
	['sawtooth', '<path d="M3 24L15 8V24L27 8V24"/>'],
	['square', '<path d="M3 24V8H16V24H29V8"/>'],
]
// the wave's shape over one period, -1..1, for drawing the line as that wave
const SHAPE = {
	sine: (u) => Math.sin(u * Math.PI * 2),
	triangle: (u) => 1 - 4 * Math.abs(((u + 0.25) % 1) - 0.5),
	sawtooth: (u) => 1 - 2 * (u % 1),
	square: (u) => (u % 1 < 0.5 ? 1 : -1),
}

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
	how: 'Draw a line left to right; height is pitch. Each ink under the sheet is a wave, from a soft sine to a buzzing square. Shift-drag erases.',
	demo: () => [wave(0.08, 0.62, 0.5, 0.22, 1.2, 26)],
	params: {
		range: { value: 12, min: 5, max: 20, step: 1 },
		octave: { value: 0, min: -2, max: 1, step: 1 },
		glide: { value: 0.05, min: 0, max: 0.4, step: 0.01 },
		wave: { value: 'triangle', options: ['sine', 'triangle', 'sawtooth', 'square'] },
		cutoff: { value: 2400, min: 200, max: 9000, step: 10 },
		articulate: { value: true },
	},
	inks: INKS,
	optional: ['w'], // older parts have no per-slot wave; they play params.wave
	generate: (steps, params) => gen(steps, params),
	sample: (steps) => gen(steps),
	create(ctx) {
		const { audio, out, params, clock } = ctx
		const engine = kit(audio)
		const th = theme(ctx)
		const size = [1, 1]
		const hosted = !!(ctx.playNote || ctx.previewNote)
		const state = { ys: Array(SLOTS).fill(null), w: Array(SLOTS).fill(null) } // w: wave index per slot, null = params.wave
		let ink = WAVES.includes(params.wave) ? params.wave : 'triangle'

		// one oscillator per wave, all on one pitch; the slot's wave gets the gain, so a switch lands on time
		const voice = () => {
			const filt = audio.createBiquadFilter()
			const amp = audio.createGain()
			filt.type = 'lowpass'
			amp.gain.value = 0
			filt.connect(amp).connect(out)
			const oscs = WAVES.map((type) => {
				const o = audio.createOscillator()
				const g = audio.createGain()
				o.type = type
				g.gain.value = 0
				o.connect(g).connect(filt)
				o.start()
				return { o, g }
			})
			return { filt, amp, oscs }
		}
		const { filt, amp, oscs } = hosted ? {} : voice()
		// measured level: sine and triangle match, saw and square sit a touch under (they're brighter, so they still read as loud)
		const TRIM = [0.74, 0.9, 0.82, 0.56]
		const waveAt = (s) => {
			const k = state.w[s]
			return k == null ? Math.max(0, WAVES.indexOf(params.wave)) : k
		}
		let lastWave = -1

		const toDeg = (y) => Math.round((1 - y) * params.range)
		const toMidi = (y) => engine.degree(toDeg(y), params.octave)
		let last = null
		let lastSlot = null

		// for a host: what the line means to its sound, and what it was last given, in slots since the jam began
		const VELOCITY = 0.6
		const interpretation = () => ctx.interpretation?.() ?? 'notes'
		const parts = (as) => interpret(state.ys, as, toMidi)
		let sounding = null // { as, from, end, notes: [{ at, len, midi }] }
		const pitchDue = (at) =>
			sounding && at >= sounding.from && at < sounding.end
				? sounding.notes.find((x) => at < sounding.from + x.at + x.len).midi
				: null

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

		// The line under a host's sound: plain, with what it plays marked on it. Slots sit where the playhead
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
			let from = lastSlot ?? s
			// Jam's own line writes over the slot you came from; under a host each keeps the height you gave it
			if (hosted) from += Math.sign(s - from)
			const a = Math.min(from, s),
				b = Math.max(from, s)
			for (let i = a; i <= b; i++) {
				state.ys[i] = erase ? null : clamp(y, 0, 1)
				state.w[i] = erase || hosted ? null : WAVES.indexOf(ink)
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
			step(i, time, dur) {
				if (hosted) return perform(i, time, dur)
				filt.frequency.setTargetAtTime(params.cutoff, time, 0.05)
				subSlots(i, time, dur, clock.steps, (s, t) => {
					const y = state.ys[s]
					if (y === null) {
						if (last !== null) amp.gain.setTargetAtTime(0, t, 0.03)
						last = null
						return
					}
					const m = toMidi(y)
					const f = 440 * Math.pow(2, (m - 69) / 12)
					const wv = waveAt(s)
					if (wv !== lastWave)
						oscs.forEach(({ g }, k) => g.gain.setTargetAtTime(k === wv ? TRIM[k] : 0, t, 0.006))
					lastWave = wv
					if (last === null) {
						oscs.forEach(({ o }) => o.frequency.setValueAtTime(f, t))
						amp.gain.setTargetAtTime(0.28, t, 0.01)
					} else if (m !== last) {
						oscs.forEach(({ o }) =>
							params.glide > 0
								? o.frequency.setTargetAtTime(f, t, params.glide / 3)
								: o.frequency.setValueAtTime(f, t),
						)
						if (params.articulate) {
							amp.gain.setTargetAtTime(0.08, t, 0.005)
							amp.gain.setTargetAtTime(0.28, t + 0.02, 0.015)
						}
					}
					last = m
				})
			},
			frame(g, w, h, clock) {
				size[0] = w
				size[1] = h
				if (hosted) return drawInterpreted(g, w, h, clock)
				const t = view(clock)
				g.strokeStyle = th.faint
				g.lineWidth = 1
				for (let d = 0; d <= params.range; d++) {
					const y = Math.round((1 - d / params.range) * (h - 1)) + 0.5
					g.beginPath()
					g.moveTo(0, y)
					g.lineTo(w, y)
					g.stroke()
				}
				g.fillStyle = th.dim
				const sw = w / SLOTS
				state.ys.forEach((y, s) => {
					if (y === null) return
					const qy = (1 - toDeg(y) / params.range) * h
					g.fillRect(s * sw, qy - 1.5, sw + 0.5, 3)
				})
				// the line is drawn as its wave: a ripple riding the contour, one period every few slots
				g.strokeStyle = th.fg
				g.lineWidth = Math.max(1, w / 400)
				g.lineJoin = 'round'
				const amp_ = Math.min(h * 0.025, sw * 0.9, 9)
				const period = sw * 3
				g.beginPath()
				let pen = false
				for (let s = 0; s < SLOTS; s++) {
					const y = state.ys[s]
					if (y === null) {
						pen = false
						continue
					}
					const next = state.ys[s + 1]
					const x0 = (s + 0.5) * sw
					const shape = SHAPE[WAVES[waveAt(s)]]
					if (!pen) g.moveTo(x0, y * h - shape(x0 / period) * amp_)
					pen = true
					if (next == null) continue
					const n = Math.max(2, Math.ceil(sw / 2))
					for (let j = 1; j <= n; j++) {
						const x = x0 + (j / n) * sw
						const yy = y + ((next - y) * j) / n
						g.lineTo(x, yy * h - shape(x / period) * amp_)
					}
				}
				g.stroke()
				const px = t.phase * w // host draws the playhead; we mark the note under it
				const y = state.ys[Math.floor(t.phase * SLOTS)]
				if (y !== null && t.playing) {
					g.fillStyle = th.accent
					g.beginPath()
					g.arc(px, (1 - toDeg(y) / params.range) * h, Math.max(2, w / 120), 0, Math.PI * 2)
					g.fill()
				}
			},
			get ink() {
				return ink
			},
			set ink(v) {
				ink = v
			},
			setState(s) {
				state.ys = s.ys.slice()
				state.w = Array.from({ length: SLOTS }, (_, i) => s.w?.[i] ?? null)
			},
			clear() {
				state.ys.fill(null)
				state.w.fill(null)
				if (hosted) return
				amp.gain.cancelScheduledValues(audio.currentTime)
				amp.gain.setTargetAtTime(0, audio.currentTime, 0.02)
			},
			// for a host to save: the waves are Jam's own voice's, so only the line
			snapshot: () => ({ ys: state.ys.slice() }),
			pause() {
				sounding = null
			},
			dispose() {
				if (hosted) return
				amp.gain.setTargetAtTime(0, audio.currentTime, 0.02)
				oscs.forEach(({ o }) => o.stop(audio.currentTime + 0.2))
			},
		}
	},
}
