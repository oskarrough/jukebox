// 05 Drift: place up to five stones in a pond, each a drone voice.
// x is pitch, y is colour (low dark and still, high bright and beating).
// A host with its own sound can pass these, all optional; with any of the note ones nothing goes to ctx.out.
//   interpretation()   how its sound takes a stone, asked as it goes; 'held' if there's a holdNote, else 'struck'
//     'held'    one note for as long as the stone lies there, bent when you drag it
//     'struck'  a note at the crest of the stone's breath, once a loop, left to ring; a drag is heard at the next
//     'hits'    a drum has no pitch: x is where in the loop the crest falls, to the step
//   holdNote({ time, midi, glide, tone, pan, level }) → { set(changes, time), end(time) }, see lib/held.js. With the
//     clock stopped you hear the stone under your finger until you let go.
//   playNote({ interpretation, midi, time, duration, velocity, tone, pan, step, x, y })   a strike or hit; a crest can
//     fall between steps, so go by time. A hit has no midi, and stones on one step are one hit, the hardest.
//   previewNote(note)   the same for a stone as you drop it, or press it with the clock stopped
//   midi    the scale note nearest the stone, slid to in about `glide` seconds
//   tone    0 dark and still … 1 bright and beating; a strike is harder the brighter it is
//   level   0..1, the stone's breath, sent a step ahead
// For a host: pause() lets go of everything, for Stop or a change of sound; the next step takes the stones up again.
import { rub } from './lib/erase.js'
import { heldNotes, sameMarks } from './lib/held.js'
import { kit } from './lib/kit.js'
import { withPointer, view, absOf, absNow, theme, clamp, dist, TAU, tint } from './lib/util.js'
import { tap, line } from './lib/demo.js'

const MAX = 5

function gen() {
	return {
		stones: Array.from({ length: 3 + Math.floor(Math.random() * 2) }, () => ({
			x: +Math.random().toFixed(3),
			y: +(0.3 + Math.random() * 0.6).toFixed(3),
		})),
	}
}

export default {
	id: 'drift',
	glyph:
		'<circle class="f" cx="16" cy="16" r="2.6"/><circle cx="16" cy="16" r="7"/><circle cx="16" cy="16" r="12" stroke-dasharray="2 3"/>',
	name: 'Drift',
	trim: 3,
	playhead: false,
	how: 'Tap to drop a stone, drag it to bend, tap it again to lift it out.',
	demo: () => [tap(0.25, 0.6), tap(0.6, 0.35), line(0.6, 0.35, 0.72, 0.6, 10)],
	params: {
		range: { value: 10, min: 4, max: 16, step: 1 },
		octave: { value: -1, min: -2, max: 1, step: 1 },
		breathe: { value: 0.7, min: 0, max: 1, step: 0.01 },
		glide: { value: 0.25, min: 0.01, max: 2, step: 0.01 },
		level: { value: 0.09, min: 0, max: 0.25, step: 0.005 },
	},
	generate: (steps, params) => gen(steps, params),
	sample: (steps) => gen(steps),
	create(ctx) {
		const { audio, out, params, clock } = ctx
		const engine = kit(audio)
		const th = theme(ctx)
		const size = [1, 1]
		const state = { stones: [] }
		const voices = []
		let drag = null

		function voice() {
			const a = audio.createOscillator()
			const b = audio.createOscillator()
			a.type = 'sine'
			b.type = 'triangle'
			const f = audio.createBiquadFilter()
			f.type = 'lowpass'
			const g = audio.createGain()
			g.gain.value = 0
			const p = audio.createStereoPanner()
			a.connect(f)
			b.connect(f)
			f.connect(g).connect(p).connect(out)
			a.start()
			b.start()
			return { a, b, f, g, p, amp: 0 }
		}
		const midiOf = (s) => engine.degree(Math.round(s.x * params.range), params.octave)
		const freqOf = (s) => 440 * Math.pow(2, (midiOf(s) - 69) / 12)
		// for a host
		const hosted = !!(ctx.holdNote || ctx.playNote || ctx.previewNote)
		const interpretation = () =>
			hosted ? (ctx.interpretation?.() ?? (ctx.holdNote ? 'held' : 'struck')) : 'held'
		const held = hosted && heldNotes((note) => ctx.holdNote?.(note))

		// the step a hit falls on
		const hitStep = (s) => Math.min(clock.steps - 1, Math.round(s.x * clock.steps))
		// how far into the loop stone k of n's breath is fullest, in steps
		const crest = (s, k, n) =>
			interpretation() === 'hits' ? hitStep(s) : clock.steps * ((1.5 - k / n) % 1)
		// how full it is, 0..1, at a step counted from the start of the jam
		const breathAt = (abs, k, n) => {
			const ph =
				interpretation() === 'hits'
					? (abs - hitStep(state.stones[k])) / clock.steps + 0.5
					: abs / clock.steps + k / n
			return 1 - params.breathe * 0.5 * (1 + Math.cos(TAU * ph))
		}

		const struck = new WeakMap() // when each stone was last struck, in steps since the start of the jam
		function strikeOf(s, time, step, stepDur) {
			const as = interpretation()
			const note = {
				interpretation: as,
				time,
				duration: as === 'hits' ? stepDur : (stepDur * clock.steps) / 2,
				velocity: 0.35 + 0.55 * (1 - s.y),
				tone: 1 - s.y,
				pan: (s.x - 0.5) * 1.2,
				step,
				x: s.x,
				y: s.y,
			}
			if (as === 'struck') note.midi = midiOf(s)
			return note
		}
		function strike(i, time, dur) {
			const n = state.stones.length
			const due = []
			state.stones.forEach((s, k) => {
				const late = crest(s, k, n) - i
				if (late < -1e-6 || late >= 1 - 1e-6) return
				if (interpretation() === 'struck') {
					// another stone dropped or lifted moves the crests: not twice in half a loop
					const abs = absOf(clock, time) + late
					const since = abs - (struck.get(s) ?? -Infinity)
					if (since >= 0 && since < clock.steps / 2) return
					struck.set(s, abs)
				}
				due.push(strikeOf(s, time + Math.max(0, late) * dur, i, dur))
			})
			if (interpretation() === 'hits' && due.length)
				ctx.playNote?.(due.reduce((a, b) => (b.velocity > a.velocity ? b : a)))
			else due.forEach((note) => ctx.playNote?.(note))
		}
		function preview(s, fresh) {
			if (!hosted || interpretation() === 'held' || !(fresh || !clock.playing)) return
			const step = Math.floor(crest(s, state.stones.indexOf(s), state.stones.length))
			ctx.previewNote?.(strikeOf(s, audio.currentTime, step, clock.stepDur))
		}

		let pressed = null // the stone under your finger
		const levels = new WeakMap() // each stone's breath, as last sent
		// a step says it's playing; otherwise only the clock can
		function hold(time = audio.currentTime, playing = !!clock.playing) {
			const n = Math.max(1, state.stones.length)
			state.stones.forEach((s, k) => {
				if (playing && !levels.has(s)) levels.set(s, breathAt(absNow(clock), k, n))
			})
			const sounding = playing ? state.stones : state.stones.filter((s) => s === pressed)
			held.tend(
				interpretation() === 'held' ? sounding : [],
				(s) => ({
					midi: midiOf(s),
					glide: params.glide,
					tone: 1 - s.y,
					pan: (s.x - 0.5) * 1.2,
					level: playing ? levels.get(s) : 1,
				}),
				time,
			)
		}

		function sync(time = audio.currentTime) {
			if (held) return hold(time)
			while (voices.length < state.stones.length) voices.push(voice())
			while (voices.length > state.stones.length) {
				const v = voices.pop()
				v.g.gain.setTargetAtTime(0, time, 0.3)
				v.a.stop(time + 2)
				v.b.stop(time + 2)
			}
			state.stones.forEach((s, k) => {
				const v = voices[k]
				const f = freqOf(s)
				v.a.frequency.setTargetAtTime(f, time, params.glide / 3)
				v.b.frequency.setTargetAtTime(f * 2, time, params.glide / 3)
				v.b.detune.setTargetAtTime((1 - s.y) * 22, time, 0.2)
				v.f.frequency.setTargetAtTime(150 * Math.pow(2, (1 - s.y) * 5.5), time, 0.1)
				v.p.pan.setTargetAtTime((s.x - 0.5) * 1.2, time, 0.1)
			})
		}

		const near = (e) => {
			let best = -1,
				bd = Infinity
			state.stones.forEach((s, k) => {
				const d = dist(s.x * e.w, s.y * e.h, e.px, e.py)
				if (d < bd) {
					bd = d
					best = k
				}
			})
			return bd < Math.min(e.w, e.h) * 0.07 ? best : -1
		}

		return {
			state,
			pointer: withPointer(size, (e) => {
				if (e.alt) {
					drag = pressed = null
					if (rub(e, state.stones, (s) => dist(s.x * e.w, s.y * e.h, e.px, e.py)) || held) sync()
					return
				}
				if (e.type === 'down') {
					let k = near(e)
					let fresh = false
					if (k < 0) {
						if (state.stones.length >= MAX) state.stones.shift()
						state.stones.push({ x: clamp(e.x, 0, 1), y: clamp(e.y, 0, 1) })
						k = state.stones.length - 1
						fresh = true
					}
					drag = { k, moved: 0, x0: e.px, y0: e.py, fresh }
					pressed = state.stones[k]
					sync()
					preview(pressed, fresh)
				} else if (e.type === 'move' && drag) {
					const s = state.stones[drag.k]
					if (!s) return // cleared under your finger
					s.x = clamp(e.x, 0, 1)
					s.y = clamp(e.y, 0, 1)
					drag.moved = Math.max(drag.moved, dist(drag.x0, drag.y0, e.px, e.py))
					sync()
				} else if ((e.type === 'up' || e.type === 'cancel') && drag) {
					const lift = e.type === 'up' && !drag.fresh && drag.moved < 5
					if (lift) state.stones.splice(drag.k, 1)
					drag = pressed = null
					if (lift || held) sync()
				}
			}),
			step(i, time, dur = clock.stepDur) {
				const abs = absOf(clock, time)
				const n = Math.max(1, state.stones.length)
				if (held) {
					state.stones.forEach((s, k) => levels.set(s, breathAt(abs, k, n)))
					hold(time, true)
					if (interpretation() !== 'held') strike(i, time, dur)
					return
				}
				state.stones.forEach((s, k) => {
					const v = voices[k]
					if (!v) return
					const amp = params.level * breathAt(abs, k, n)
					v.amp = amp / params.level
					v.g.gain.setTargetAtTime(amp, time, clock.stepDur)
				})
			},
			frame(g, w, h, clock) {
				size[0] = w
				size[1] = h
				const t = view(clock)
				const m = Math.min(w, h)
				g.strokeStyle = th.faint
				// what x counts: scale notes, or beats for hits
				const hits = interpretation() === 'hits'
				const lines = hits ? t.steps / 4 : params.range
				for (let d = 0; d <= lines; d++) {
					const x = Math.round((d / lines) * (w - 1)) + 0.5
					g.beginPath()
					g.moveTo(x, 0)
					g.lineTo(x, h)
					g.stroke()
				}
				const n = Math.max(1, state.stones.length)
				state.stones.forEach((s, k) => {
					const x = s.x * w,
						y = s.y * h
					const amp = breathAt(t.abs, k, n)
					const gap = m * (0.03 + s.y * 0.05)
					const off = (t.now * 20 * (1.2 - s.y)) % gap
					for (let r = off; r < m * 0.35; r += gap) {
						g.strokeStyle = tint(th.fg, 0.35 * amp * (1 - r / (m * 0.35)))
						g.beginPath()
						g.arc(x, y, r, 0, TAU)
						g.stroke()
					}
					const qx =
						(hits ? hitStep(s) / t.steps : Math.round(s.x * params.range) / params.range) * w
					g.strokeStyle = th.dim
					g.beginPath()
					g.moveTo(qx, y - 6)
					g.lineTo(qx, y + 6)
					g.stroke()
					g.fillStyle = drag && drag.k === k ? th.accent : th.fg
					g.beginPath()
					g.arc(x, y, Math.max(3, m * 0.012 * (1 + amp)), 0, TAU)
					g.fill()
				})
			},
			setState(s) {
				state.stones = held ? sameMarks(state.stones, s.stones) : s.stones.map((p) => ({ ...p }))
				sync()
			},
			clear() {
				state.stones = []
				sync()
			},
			pause() {
				pressed = null
				state.stones.forEach((s) => struck.delete(s))
				if (held) held.tend([], null, audio.currentTime)
			},
			randomize() {
				this.setState(gen(clock.steps, params))
			},
			dispose() {
				state.stones = []
				sync()
			},
		}
	},
}
