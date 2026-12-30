// 10 Embers: tap the dark to throw a spark; it pops on the next step as a tuned crackle.
// Sparks keep popping each loop until they burn out. Blow on the fire (a fast upward drag)
// and the sparks near your stroke flare up and live again.
//
// A host with its own sound can pass these, all optional; with any of them set nothing goes to ctx.out.
//   playNote(note)     each scheduled pop: { midi, time, duration, velocity, ember, x, y, step }
//   previewNote(note)  a throw while the clock is stopped, to be heard at once
//   playFire(noise)    the fire's own sound beside the notes, kind 'pop' | 'crackle' | 'gust'. Sound it
//                      with fireSound into the same gain as the notes, so mute and fader reach both.
// A blank hosted fire is silent. `ember` names one spark, and is kept by snapshot() as `id`.
// For a host:
//   snapshot()    { sparks } to save: `born` counts from the next loop played, so ages survive a restart
//   pause()       the same, in place. Call it on stop, seek and switching away.
//   hasEmber(id)  false once a spark is erased or cleared: drop its pending notes
// A hosted setState takes what snapshot() gave.
import { GROUNDS, SEAT_COLORS } from '../palette.js'
import { rub } from './lib/erase.js'
import { kit } from './lib/kit.js'
import {
	withPointer,
	view,
	absNow,
	absOf,
	theme,
	SLOTS,
	clamp,
	dist,
	TAU,
	isStrip,
	mtof,
} from './lib/util.js'
import { tap, line } from './lib/demo.js'

const MAX = 48
const FLIGHT = 0.45 // seconds a spark takes to rise

// A broad pull of ink, tapered on one edge and cut straight on the other.
const pigments = [
	GROUNDS.vallotton.sky[0],
	GROUNDS.flamingo.near,
	GROUNDS.vallotton.field,
	SEAT_COLORS[3],
	GROUNDS.flamingo.sun,
]

function print(g, marks, r, ink) {
	// Two passes so the translucent washes mix, but never bury a sharp edge.
	g.save()
	for (const wash of [true, false]) {
		g.globalCompositeOperation = wash ? 'multiply' : 'source-over'
		for (const { x, y, size, pressure, angle, color, repeats, life, hit } of marks) {
			g.save()
			g.translate(x, y)
			g.rotate(angle)
			g.scale(size, size * pressure)
			g.fillStyle = color
			// The last three pulls fan out from the finger as each new one lands.
			const copies = wash ? repeats : 0
			for (let i = 0; i <= copies; i++) {
				if (i) g.rotate(-0.38 * (i === 1 ? 1 - hit : 1))
				g.beginPath()
				g.moveTo(-0.4, 0.02)
				if (wash) {
					g.globalAlpha = (i ? 0.18 / i : 0.31 + hit * 0.39) * life
					g.bezierCurveTo(-0.29, -0.41, 0.28, -0.4, 0.68, -0.2)
					g.lineTo(0.39, 0.18)
				} else {
					g.globalAlpha = 0.94 * life
					g.quadraticCurveTo(-0.05, -0.21 - hit * 0.2, 0.39, 0.18)
				}
				g.quadraticCurveTo(0.18, 0.02, -0.4, 0.02)
				g.fill()
			}
			g.restore()
		}
	}
	// Keep the exact touch points and their countdowns readable even over other notes.
	g.fillStyle = g.strokeStyle = ink
	g.lineWidth = Math.max(1, r * 0.18)
	for (const { x, y, life, hit, wait } of marks) {
		g.globalAlpha = 0.45 + 0.55 * life
		g.beginPath()
		g.arc(x, y, r * (1 + hit), 0, TAU)
		g.fill()
		if (wait > 0) {
			g.beginPath()
			g.arc(x, y, 2.4 * r, -TAU / 4, -TAU / 4 + TAU * Math.min(1, wait))
			g.stroke()
		}
	}
	g.restore()
}

export const fireSound = (audio, dest, noise) => kit(audio).voices.noise(dest, noise)

// born null = lit just now; setState stamps it
function gen(steps = 16) {
	const per = SLOTS / steps
	return {
		sparks: Array.from({ length: 7 }, () => ({
			s: Math.floor(Math.random() * steps) * per,
			x: +(0.15 + Math.random() * 0.7).toFixed(3),
			y: +(0.1 + Math.random() * 0.7).toFixed(3),
			born: null,
		})),
	}
}

export default {
	id: 'embers',
	glyph:
		'<path class="f" d="M16 22l2 3-2 3-2-3zM10 13l1.5 2.2L10 17.5 8.5 15.2zM21 7l1.5 2.2L21 11.5 19.5 9.2z"/><path d="M11 28c3-2 7-2 10 0"/>',
	name: 'Embers',
	trim: 14,
	how: 'Tap or drag in the dark above the fire to throw sparks. Each one pops on the grid and fades after a few loops; flick upward fast to blow on them and bring them back.',
	playhead: false, // across is where a spark flies, not when it pops
	demo: () => [tap(0.3, 0.3), tap(0.62, 0.5), tap(0.45, 0.18), line(0.2, 0.6, 0.7, 0.4, 8)],
	params: {
		life: { value: 4, min: 0, max: 16, step: 1 },
		range: { value: 10, min: 3, max: 16, step: 1 },
		crackle: { value: 0.35, min: 0, max: 1, step: 0.01 },
		tone: { value: 0.5, min: 0, max: 1, step: 0.01 },
	},
	generate: (steps, params) => gen(steps, params),
	sample: (steps) => gen(steps),
	create(ctx) {
		const { audio, out, params, clock } = ctx
		const engine = kit(audio)
		const th = theme(ctx)
		const size = [1, 1]
		const state = { sparks: [] } // {s: slot, x, y, born: loop}
		let lastThrow = null,
			lastMove = null,
			gust = -1 // gust: audio time of the last blow
		const hosted = !!(ctx.playNote || ctx.previewNote || ctx.playFire)
		const fire = (noise) => (hosted ? ctx.playFire?.(noise) : fireSound(audio, out, noise))
		let embers = 0 // the last ember number given out, hosted only
		const emberOf = (sp) => (hosted ? (sp.id ??= ++embers) : undefined)
		const burned = new Set() // embers that died of age: their last notes still play
		let lastLoop = null // the last loop stepped, to notice a host's clock jumping
		// born as counted from the next loop played: always before it, so every spark pops there
		const rebased = (sp) => Math.min(sp.born - (lastLoop ?? 0), -1)
		// a stopped host's clock reads zero: count on from the last loop it played, so sparks don't age
		const loopNow = () =>
			hosted && (clock.playing === false || !clock.now)
				? (lastLoop ?? -1) + 1
				: Math.floor(absNow(clock) / clock.steps)

		function pop(sp, time, step, send) {
			const deg = Math.round((1 - sp.y) * params.range)
			const pan = (sp.x - 0.5) * 1.6
			fire({
				kind: 'pop',
				ember: emberOf(sp),
				time,
				freq: 300 + (1 - sp.y) * 6000,
				q: 2.5,
				gain: 0.35,
				d: 0.03 + sp.y * 0.08,
				pan,
			})
			if (hosted) {
				send?.({
					midi: engine.degree(deg, 1),
					time,
					duration: 0.12,
					velocity: 0.7,
					ember: emberOf(sp),
					x: sp.x,
					y: sp.y,
					step,
				})
			} else if (params.tone > 0) {
				engine.voices.tone(out, {
					freq: mtof(engine.degree(deg, 1)),
					time,
					gain: 0.1 * params.tone,
					d: 0.12,
					type: 'sine',
				})
			}
		}

		function throwAt(x, y) {
			const stepsPerSlot = SLOTS / clock.steps
			// the first step boundary at least FLIGHT/2 ahead
			const a =
				clock.stepAt && clock.playing
					? clock.stepAt(clock.now() + FLIGHT / 2)
					: absNow(clock) + FLIGHT / 2 / clock.stepDur
			const target = Math.ceil(a)
			const sp = {
				s: (((target % clock.steps) + clock.steps) % clock.steps) * stepsPerSlot,
				x: +clamp(x, 0, 1).toFixed(3),
				y: +clamp(y, 0, 0.85).toFixed(3),
				born: Math.floor(target / clock.steps),
			}
			const step = ((target % clock.steps) + clock.steps) % clock.steps
			state.sparks.push(sp)
			if (state.sparks.length > MAX) state.sparks.shift()
			if (clock.playing ?? true)
				pop(
					sp,
					clock.timeAt ? clock.timeAt(target) : clock.startTime + target * clock.stepDur,
					step,
					ctx.playNote,
				)
			else if (hosted) {
				// heard now, and due in the first loop once the host plays
				sp.born = loopNow() - 1
				pop(sp, audio.currentTime, step, ctx.previewNote)
			}
		}

		// loops until this spark pops again, null if it burns out first
		function due(sp, loop, phase) {
			const at = Math.floor((sp.s * clock.steps) / SLOTS) / clock.steps
			const thrown = sp.born - loop + at - phase
			if (sp.born >= loop && thrown > 0) return thrown
			const next = phase < at ? loop : loop + 1
			return params.life > 0 && next - sp.born > params.life ? null : next - loop + at - phase
		}

		// sparks within reach of the stroke, or all of them under it, flare and start a fresh life
		function blow(x, y) {
			const loop = loopNow()
			let any = false
			for (const sp of state.sparks)
				if (Math.abs(sp.x - x) < 0.3 && sp.y < y + 0.2 && sp.born < loop - 1) {
					sp.born = loop - 1
					any = true
				}
			const now = audio.currentTime
			if (now - gust > 0.35) {
				gust = now
				fire({
					kind: 'gust',
					time: now,
					freq: 500 + (1 - y) * 900,
					q: 0.7,
					gain: any ? 0.22 : 0.12,
					d: 0.45,
					pan: (x - 0.5) * 1.2,
				})
			}
		}

		return {
			state,
			pointer: withPointer(size, (e) => {
				if (e.alt) {
					lastThrow = lastMove = null
					rub(e, state.sparks, (sp) => dist(sp.x * e.w, sp.y * e.h, e.px, e.py))
					return
				}
				const t = performance.now()
				if (e.type === 'down') {
					throwAt(e.x, e.y)
					lastThrow = [e.px, e.py]
					lastMove = { px: e.px, py: e.py, t, blowing: false }
				} else if (e.type === 'move' && e.pressed && lastThrow) {
					// fast and mostly upward: a blow, not a throw
					const m = Math.min(e.w, e.h),
						dt = Math.max(1, t - lastMove.t),
						up = (((lastMove.py - e.py) / dt) * 1000) / m
					if (up > 1.6 && Math.abs(e.px - lastMove.px) < (lastMove.py - e.py) * 1.2) {
						blow(e.x, e.y)
						lastMove.blowing = true
					} else if (!lastMove.blowing && dist(lastThrow[0], lastThrow[1], e.px, e.py) > m * 0.08) {
						throwAt(e.x, e.y)
						lastThrow = [e.px, e.py]
					}
					lastMove = { ...lastMove, px: e.px, py: e.py, t }
				} else if (e.type === 'up') {
					lastThrow = null
					lastMove = null
				}
			}),
			step(i, time) {
				const abs = absOf(clock, time)
				const loop = Math.floor(abs / clock.steps)
				// a new take, or a surface switched back to, jumps the count: sparks keep their age
				if (hosted && lastLoop === null) {
					// rebased sparks count from this loop; live throws already carry its number
					for (const sp of state.sparks) if (sp.born < 0) sp.born += loop
				} else if (hosted && loop !== lastLoop && loop !== lastLoop + 1)
					for (const sp of state.sparks)
						if (sp.born !== loop) sp.born = Math.min(sp.born + loop - lastLoop - 1, loop - 1)
				lastLoop = loop
				if (params.life > 0)
					state.sparks = state.sparks.filter((sp) => {
						const alive = loop - sp.born <= params.life
						if (!alive && hosted) burned.add(sp.id)
						return alive
					})
				const per = SLOTS / clock.steps
				for (const sp of state.sparks) {
					if (sp.born >= loop) continue // already popped live this loop
					if (Math.floor(sp.s / per) !== i) continue
					pop(sp, time, i, ctx.playNote)
				}
				if (hosted && !state.sparks.length) return
				const heat = Math.min(1, state.sparks.length / 12)
				if (Math.random() < params.crackle * (0.15 + heat * 0.6)) {
					fire({
						kind: 'crackle',
						time: time + Math.random() * 0.05,
						freq: 2500 + Math.random() * 4000,
						q: 4,
						gain: 0.08 * params.crackle,
						d: 0.012,
						pan: (Math.random() - 0.5) * 0.4,
					})
				}
			},
			frame(g, w, h, clock, shape) {
				size[0] = w
				size[1] = h
				if (!state.sparks.length) return
				const t = view(clock)
				const loopDur = clock.stepDur * clock.steps
				const m = Math.min(w, h)
				const strip = isStrip(w, h, shape)
				const loop = loopNow()
				const marks = state.sparks.map((sp) => {
					const at = Math.floor((sp.s * clock.steps) / SLOTS) / clock.steps
					const age = loop - sp.born + (t.playing ? t.phase - at : -1)
					const life = params.life > 0 ? 1 - clamp(age / (params.life + 1), 0, 1) : 1
					const since = (age % 1) * loopDur
					const hit = t.playing && age >= 0 ? Math.max(0, 1 - since / 0.34) ** 2 : 0
					const wait = hosted && t.playing ? due(sp, loop, t.phase) : undefined
					const pitch = Math.round((1 - sp.y) * params.range)
					const tilt = Math.sin(sp.x * 6 + sp.y * 3) * 1.1 + (0.5 - sp.y) * 2.3
					return {
						x: sp.x * w,
						y: sp.y * h,
						size: m * (0.5 + 0.14 * Math.sin(14 * sp.x + 5 * sp.y)),
						pressure: 0.82 + 0.24 * Math.cos(sp.y * 12 - sp.x * 4),
						angle: tilt + at * Math.PI,
						color: pigments[pitch % pigments.length],
						repeats: clamp(Math.floor(age), 0, 3),
						life,
						hit,
						wait,
					}
				})

				print(g, marks, Math.max(strip ? 2 : 4, m * 0.011), th.fg)
			},
			setState(s) {
				// a host's sparks count from the next loop, so it needs no clock here
				const loop = hosted ? 0 : loopNow()
				if (hosted) {
					lastLoop = null
					burned.clear()
				}
				state.sparks = (s?.sparks ?? []).map((p) => ({ ...p, born: p.born ?? loop - 1 }))
				for (const sp of state.sparks) embers = Math.max(embers, sp.id ?? 0)
			},
			clear() {
				state.sparks = []
				burned.clear()
			},
			snapshot: () => ({
				sparks: state.sparks.map((sp) => ({ ...sp, id: emberOf(sp), born: rebased(sp) })),
			}),
			pause() {
				for (const sp of state.sparks) sp.born = rebased(sp)
				lastLoop = null
			},
			hasEmber: (id) => burned.has(id) || state.sparks.some((sp) => sp.id === id),
		}
	},
}
