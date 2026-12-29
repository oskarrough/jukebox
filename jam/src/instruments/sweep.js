// 04 Sweep: a held chord pad you play only through its filter.
// Height is cutoff, left/right is resonance; the gesture records and loops.
// A host with its own sound can pass holdNote(note); then we make no sound, only the filter its chord goes through.
//   holdNote({ time, midi, glide, velocity, tone, through }) → { set(changes, time), end(time) }, see lib/held.js.
//     Three held notes, the chord's, for as long as there's a finger down or moves to replay: a move is only ever the
//     filter, and a new chord bends them. tone is 1, wide open, so our filter is the one you hear.
//     through   { input, output }: play the note into input, and connect output to where the note would have gone
//   chord(absStep)     the host's harmony, { tones: [root, third, fifth, …] } in midi, or null for a rest
//   interpretation()   anything but 'held', the default, holds nothing: there's no filter to sweep over a struck sound yet
// For a host: pause() lets go of everything, for Stop or a change of sound; the next step takes it up again.
import { heldNotes } from './lib/held.js'
import { kit } from './lib/kit.js'
import { withPointer, absOf, absNow, theme, SLOTS, clamp, subSlots } from './lib/util.js'

const cutoffOf = (y) => 60 * Math.pow(2, (1 - y) * 7.5)
const qOf = (x) => 0.4 + x * 16

function gen() {
	const a = Math.random(),
		b = Math.floor(Math.random() * 3) + 1
	const auto = []
	for (let s = 0; s < SLOTS; s++)
		auto.push([
			+(0.5 + 0.4 * Math.sin((s / SLOTS) * Math.PI * 2 * b + a * 6)).toFixed(3),
			+(Math.random() * 0.5).toFixed(3),
		])
	return { auto }
}

export default {
	id: 'sweep',
	glyph:
		'<path d="M5 25A13 13 0 0 1 27 12"/><path d="M23 9l4 3-3 4"/><path d="M8 19h4M11 14h4" stroke-dasharray="1 2"/>',
	name: 'Sweep',
	how: 'Hold and move to sweep the filter: up is brighter, right is more resonant. It records as you play; the eraser or Shift rubs it out.',
	demo: () => [
		Array.from({ length: 24 }, (_, k) => [
			0.2 + k * 0.025,
			0.75 - 0.5 * Math.sin((k / 23) * Math.PI),
		]),
	],
	params: {
		record: { value: true },
		detune: { value: 9, min: 0, max: 40, step: 1 },
		pump: { value: 0.45, min: 0, max: 1, step: 0.01 },
		octave: { value: -1, min: -2, max: 1, step: 1 },
		level: { value: 0.11, min: 0, max: 0.3, step: 0.005 },
	},
	generate: (steps, params) => gen(steps, params),
	sample: (steps) => gen(steps),
	create(ctx) {
		const { audio, out, params, clock } = ctx
		const engine = kit(audio)
		const th = theme(ctx)
		const size = [1, 1]
		const state = { auto: Array(SLOTS).fill(null) }
		const held = ctx.holdNote && heldNotes(ctx.holdNote)
		function filter() {
			const filt = audio.createBiquadFilter()
			filt.type = 'lowpass'
			filt.frequency.value = 400
			filt.Q.value = 2
			const pump = audio.createGain()
			filt.connect(pump)
			return { filt, pump }
		}
		// under a host there's a filter only while there's a chord to go through it
		let chain = held ? null : filter()
		const amp = held ? null : audio.createGain()
		const oscs = []
		if (!held) {
			amp.gain.value = 0
			chain.pump.connect(amp).connect(out)
			for (let n = 0; n < 3; n++) {
				for (let d = 0; d < 2; d++) {
					const o = audio.createOscillator()
					o.type = 'sawtooth'
					o.start()
					o.connect(chain.filt)
					oscs.push({ o, n, d })
				}
			}
		}
		let live = null
		let lastRec = null

		function retune(abs, time) {
			const ch = engine.chord(abs, clock.steps)
			for (const { o, n, d } of oscs) {
				const f = 440 * Math.pow(2, (ch.notes[n] + 12 * params.octave - 69) / 12)
				o.frequency.setTargetAtTime(f, time, 0.04)
				o.detune.setTargetAtTime(d ? params.detune : -params.detune, time, 0.1)
			}
		}
		if (!held) retune(0, audio.currentTime)

		function sweepTo(y, x, time, tau) {
			if (!chain) return
			chain.filt.frequency.setTargetAtTime(cutoffOf(y), time, tau)
			chain.filt.Q.setTargetAtTime(qOf(x), time, 0.03)
		}

		// for a host: hold the chord while there's something to play, and let go of it when there isn't
		const PARTS = [0, 1, 2] // of the chord
		function hold(time = audio.currentTime, abs = Math.floor(absNow(clock))) {
			const wanted = live || ((clock.playing ?? true) && state.auto.some(Boolean))
			const as = ctx.interpretation?.() ?? 'held'
			const chord = ctx.chord ? ctx.chord(abs)?.tones : engine.chord(abs).notes
			if (!wanted || as !== 'held' || !chord) return letGo(time)
			if (!chain) {
				chain = filter()
				chain.through = { input: chain.filt, output: chain.pump }
				// start where the sweep is, not on the way there
				const slot = Math.floor(((abs % clock.steps) * SLOTS) / clock.steps)
				const [y, x] = live ? [live.y, live.x] : lastMove(slot)
				chain.filt.frequency.value = cutoffOf(y)
				chain.filt.Q.value = qOf(x)
			}
			const { through } = chain
			held.tend(
				PARTS,
				(n) => ({
					midi: chord[n] + 12 * params.octave,
					glide: 0.12,
					velocity: 0.6 / Math.sqrt(PARTS.length),
					tone: 1,
					through,
				}),
				time,
			)
		}
		// the move in force at a slot: the last one recorded, round the loop
		function lastMove(slot) {
			for (let back = 0; back < SLOTS; back++) {
				const a = state.auto[(slot - back + SLOTS) % SLOTS]
				if (a) return a
			}
		}
		// The old filter goes with the notes still fading through it.
		function letGo(time = audio.currentTime) {
			held.tend([], null, time)
			chain = null
		}

		function applyLive(e) {
			live = { x: clamp(e.x, 0, 1), y: clamp(e.y, 0, 1) }
			const now = audio.currentTime
			if (held) {
				hold(now)
				// your hand wins over moves already sent a step ahead
				chain?.filt.frequency.cancelScheduledValues(now)
				chain?.filt.Q.cancelScheduledValues(now)
			} else amp.gain.setTargetAtTime(params.level, now, 0.03)
			sweepTo(live.y, live.x, now, 0.015)
			if (params.record && clock.playing) {
				const s = Math.floor((clock.pos() / clock.steps) * SLOTS) % SLOTS
				const from = lastRec ?? s
				let i = from
				for (let guard = 0; guard < SLOTS; guard++) {
					state.auto[i] = [live.y, live.x]
					if (i === s) break
					i = (i + 1) % SLOTS
				}
				lastRec = s
			}
		}

		let lastRub = null
		function rub(e) {
			const s = clamp(Math.floor(e.x * SLOTS), 0, SLOTS - 1)
			const a = Math.min(lastRub ?? s, s),
				b = Math.max(lastRub ?? s, s)
			for (let i = a; i <= b; i++) state.auto[i] = null
			lastRub = s
		}

		return {
			state,
			pointer: withPointer(size, (e) => {
				if (e.alt) {
					if (e.type === 'down') {
						lastRub = null
						rub(e)
					} else if (e.type === 'move' && e.pressed) rub(e)
					else if (e.type === 'up') lastRub = null
					if (held) {
						live = lastRec = null
						hold()
					}
					return
				}
				if (e.type === 'down') {
					lastRec = null
					applyLive(e)
				} else if (e.type === 'move' && e.pressed && (live || !held)) applyLive(e)
				else if (e.type === 'up' || e.type === 'cancel') {
					live = null
					lastRec = null
					if (held) hold()
				}
			}),
			step(i, time, dur) {
				const abs = absOf(clock, time)
				// an empty sweep is silent: the pad only sounds while you play it or it has moves to replay
				if (held) {
					hold(time, abs)
					if (!chain) return
				} else {
					amp.gain.setTargetAtTime(live || state.auto.some(Boolean) ? params.level : 0, time, 0.05)
					if (i % engine.barSteps() === 0) retune(abs, time)
				}
				const { pump } = chain
				if (i % 4 === 0 && params.pump > 0) {
					pump.gain.setValueAtTime(1 - params.pump, time)
					pump.gain.setTargetAtTime(1, time + 0.01, dur * 0.9)
				}
				if (live) return
				subSlots(i, time, dur, clock.steps, (s, t) => {
					const a = state.auto[s]
					if (a) sweepTo(a[0], a[1], t, 0.02)
				})
			},
			frame(g, w, h, clock) {
				size[0] = w
				size[1] = h
				const sw = w / SLOTS
				state.auto.forEach((a, s) => {
					if (!a) return
					const y = a[0] * h
					g.fillStyle = th.faint
					g.fillRect(s * sw, y, sw - 1, h - y)
					g.fillStyle = th.dim
					g.fillRect(s * sw, y - 1, sw - 1, 2 + a[1] * 8)
				})
				if (!chain) return // under a host with nothing to sweep
				const { filt } = chain
				const fy = clamp(1 - Math.log2(filt.frequency.value / 60) / 7.5, 0, 1) * h
				g.strokeStyle = live ? th.accent : th.fg
				g.lineWidth = 1 + filt.Q.value / 4
				g.beginPath()
				g.moveTo(0, fy)
				g.lineTo(w, fy)
				g.stroke()
				g.lineWidth = 1
				if (live) {
					g.strokeStyle = th.accent
					g.beginPath()
					g.arc(live.x * w, live.y * h, 10, 0, Math.PI * 2)
					g.stroke()
				}
			},
			setState(s) {
				state.auto = s.auto.map((a) => (a ? a.slice() : null))
				if (held) hold()
			},
			clear() {
				state.auto.fill(null)
				if (held) this.pause()
				else if (!live) amp.gain.setTargetAtTime(0, audio.currentTime, 0.05)
			},
			randomize() {
				this.setState(gen(clock.steps, params))
			},
			// a finger still down has to press again
			pause() {
				live = lastRec = null
				if (held) letGo()
			},
			dispose() {
				if (held) {
					state.auto.fill(null)
					return this.pause()
				}
				amp.gain.setTargetAtTime(0, audio.currentTime, 0.05)
				oscs.forEach(({ o }) => o.stop(audio.currentTime + 0.4))
			},
		}
	},
}
