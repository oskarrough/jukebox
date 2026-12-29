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
import { GROUNDS, INK, PAPER } from '../palette.js'
import { rub } from './lib/erase.js'
import { kit, mtof } from './lib/kit.js'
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
	tint,
	isStrip,
} from './lib/util.js'
import { tap, line } from './lib/demo.js'

const MAX = 48
const FLIGHT = 0.45 // seconds a spark takes to rise

// A little print, 100 units across. The cuts in the charcoal let the fire show through.
const red = GROUNDS.flamingo.sun
const gold = GROUNDS.flamingo.sky[0]
const coals = [
	[-40, 0, -37, -5, -31, -6, -29, -2, -33, 1],
	[-31, -7, -27, -12, -20, -13, -17, -8, -24, -6, -21, -6, -27, 0],
	[-18, -14, -12, -18, -5, -16, -9, -12, -6, -13, -7, -9, -14, -8],
	[5, -10, 10, -16, 19, -14, 16, -11, 18, -11, 12, -6],
	[19, -8, 24, -11, 29, -8, 31, -4, 25, -5, 28, -3, 21, -2],
	[33, -5, 39, -3, 40, 0, 32, 1, 30, -1],
	[-31, 2, -23, -4, -15, -6, -20, -2, -15, -4, -12, 1, -23, 4],
	[-12, -6, -7, -8, -2, -5, -5, 0, -10, 1],
	[-10, 4, -1, -4, 6, -5, 3, -1, 8, -3, 10, 3, 2, 6, 3, 3, 0, 5],
	[11, 1, 15, -5, 19, -6, 23, 1, 17, 4],
	[24, 3, 24, 0, 29, -2, 32, 2],
	[-49, 1, -45, -1, -44, 1],
	[-38, 4, -34, 3, -35, 5],
	[43, -1, 46, -3, 50, 0, 44, 1],
	[34, 4, 36, 2, 40, 3],
]

function cut(g, points) {
	g.beginPath()
	for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
	g.fill()
}

function firebed(g, th, blaze, flare) {
	// Let the coals breathe even before the audio clock starts.
	const now = performance.now() / 1000
	const breath = 0.5 + 0.5 * Math.sin(now * 2.5)
	const glow = Math.min(1, 0.27 + 0.4 * breath + blaze)
	g.fillStyle = th.faint
	cut(g, [-47, 2, -29, -2, 36, -2, 46, 1, 9, 6, -21, 5])
	g.fillStyle = red
	cut(g, [-37, -2, -23, -12, -9, -15, 3, -11, 14, -14, 27, -7, 36, 0, 3, 4, -20, 2])

	// The narrow tips curl away faster than the foot of the flame.
	if (blaze > 0) {
		for (let i = -1; i <= 1; i++) {
			const x = i * 13
			const lean = 7 * Math.sin(now * 5 + i * 2) - i * 2
			const top = -10 - blaze * (i ? 12 + i * 3 : 23) * (1 + 0.24 * Math.sin(now * 9 + i * 4))
			g.beginPath()
			g.moveTo(x - 9, -5)
			g.bezierCurveTo(x - 10, top * 0.64, x + lean + 3, top * 0.63, x + lean, top)
			g.bezierCurveTo(x + lean + 10, top * 0.52, x + 5, top * 0.55, x + 10, -5)
			g.fill()
		}
	}
	// A gust peels off a few flecks, deliberately unlike the round playable sparks.
	if (flare > 0) {
		g.globalAlpha = flare
		for (let i = -1; i <= 1; i++) {
			const x = 20 * i + 6 * Math.sin(i + now * 7)
			const y = -14 - (1 - flare) * (i ? 50 + i * 9 : 77)
			cut(g, [x, y, x + 1, y - 4, x + 3, y - 6, x + 2, y - 1])
		}
	}
	g.fillStyle = gold
	g.globalAlpha = glow
	const tip = -10 - breath * 2 - blaze * 11
	const side = tip * 0.7
	cut(g, [-29, -1, -8, side, -5, -9, 2, tip, 4, -8, 12, side, 12, -6, 24, 0, 0, 3])
	g.fillStyle = PAPER
	cut(g, [-6, -4, 1, tip * 0.65, 0, -5, 6, -7, 3, 1])
	g.globalAlpha = 1
	g.fillStyle = INK
	for (const chip of coals) cut(g, chip)
	g.fillStyle = PAPER
	g.globalAlpha = 0.34
	cut(g, [-30, -7, -27, -11, -21, -12])
	cut(g, [-16, -14, -12, -17, -8, -16])
	cut(g, [-1, -3, 4, -4, -5, 1])
	cut(g, [21, -8, 24, -10, 28, -8])
	g.fillStyle = gold
	g.globalAlpha = glow
	cut(g, [-22, -4, -17, -4, -21, -2])
	cut(g, [17, -5, 16, -1, 15, -2])
	cut(g, [2, 0, 6, -2, 4, 0])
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
			const a = absNow(clock) + FLIGHT / 2 / clock.stepDur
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
				pop(sp, clock.startTime + target * clock.stepDur, step, ctx.playNote)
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
				const t = view(clock)
				const loopDur = clock.stepDur * clock.steps
				// everything scales with the sheet, so sparks read as sparks when zoomed in
				const k = clamp(Math.min(w, h) / 150, 1, 4)
				const strip = isStrip(w, h, shape)
				const fx = w / 2,
					fy = h * (strip ? 0.92 : 0.96)
				const heat = Math.min(1, state.sparks.length / 12)
				const flare = gust >= 0 ? Math.max(0, 1 - (audio.currentTime - gust) / 0.8) : 0
				g.lineCap = 'round'
				const loop = loopNow()
				// A negative age means the first pop is still ahead.
				const sincePop = (sp) => {
					const phase = t.phase - sp.s / SLOTS
					const age = loop - sp.born + phase
					return (age < 0 ? age : (phase + 1) % 1) * loopDur
				}
				let pulse = 0
				if (t.playing) {
					for (const sp of state.sparks) {
						const since = sincePop(sp)
						if (since >= 0) pulse = Math.max(pulse, 1 - since / 0.22)
					}
				}
				const scale = strip ? h * 0.008 : Math.min(w * 0.004, h * 0.003)
				g.save()
				g.translate(fx, fy)
				g.scale(scale, scale)
				firebed(g, th, heat + flare + pulse * 0.3, flare)
				g.restore()
				for (const sp of state.sparks) {
					const life = params.life > 0 ? 1 - Math.max(0, loop - sp.born) / (params.life + 1) : 1
					const tx = sp.x * w,
						ty = sp.y * h
					const since = sincePop(sp)
					const until = since < 0 ? -since : loopDur - since
					// A live throw gets only half a flight's notice (see throwAt).
					const flight = since < 0 ? FLIGHT / 2 : FLIGHT
					// for a host, a ring round each waiting coal unwinds to nothing as it pops
					const wait = hosted && t.playing ? due(sp, loop, t.phase) : undefined
					if (t.playing && until < flight && until > 0 && wait !== null) {
						const u = 1 - until / flight
						const x = fx + (tx - fx) * u + Math.sin(u * 9 + sp.x * 20) * 4 * k * (1 - u)
						const y = fy + (ty - fy) * (1 - (1 - u) * (1 - u))
						// A taper along the flight tangent distinguishes it from a waiting note.
						g.save()
						g.translate(x, y)
						g.rotate(Math.atan2(2 * (ty - fy) * (1 - u), tx - fx))
						g.fillStyle = th.accent
						g.beginPath()
						g.moveTo(-10 * k * Math.sin(Math.PI * u), 0)
						g.arc(0, 0, 2 * k, -0.28 * TAU, 0.28 * TAU)
						g.fill()
						g.restore()
					}
					if (t.playing && since >= 0 && since < 0.5) {
						const u = since / 0.5
						g.strokeStyle = tint(th.accent, (1 - u) * life)
						g.lineWidth = 1.2 * k
						for (let j = 0; j < 6; j++) {
							const a = (j / 6) * TAU + sp.x * 10
							const r1 = (3 + u * 16) * k,
								r2 = r1 + 4 * k
							g.beginPath()
							g.moveTo(tx + Math.cos(a) * r1, ty + Math.sin(a) * r1)
							g.lineTo(tx + Math.cos(a) * r2, ty + Math.sin(a) * r2)
							g.stroke()
						}
					}
					// a live spark is a coal: accent heart, ink rim; it greys and shrinks as it dies
					const r = (1.4 + life * 2.2) * k
					g.fillStyle = life > 0.5 ? th.accent : tint(th.fg, 0.25 + 0.5 * life)
					g.beginPath()
					g.arc(tx, ty, r, 0, TAU)
					g.fill()
					g.strokeStyle = tint(th.fg, 0.3 + 0.6 * life)
					g.lineWidth = Math.max(1, k * 0.6)
					g.stroke()
					if (wait > 0) {
						g.strokeStyle = tint(th.fg, 0.35)
						g.beginPath()
						g.arc(tx, ty, r + 3 * k, -TAU / 4, -TAU / 4 + TAU * Math.min(1, wait))
						g.stroke()
					}
				}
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
			randomize() {
				this.setState(gen(clock.steps, params))
			},
		}
	},
}
