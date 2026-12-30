// Drums: kick, snare, hat in three rows. Tap a step for a hit, higher in the row for harder; drag up or down to change it,
// drag sideways to paint a dynamics curve. Shift or right-drag erases.
//
// state = { hits, vel }
//   hits[s]  bitmask per step: 1 kick, 2 snare, 4 hat
//   vel[s]   [kick, snare, hat] levels 1..9 (6 is a plain hit, 9 an accent, 2 a ghost)

import { fit, rgba, clamp, isStrip } from './lib/util.js'
import { INK } from '../palette.js'

const ROWS = 3
const LV = 6
// Same cells for drawing and inspection. The kick is row zero, at the bottom.
export const drumCell = (x, y, n) => ({
	step: clamp(Math.floor(x * n), 0, n - 1),
	row: clamp(Math.floor((1 - y) * ROWS), 0, ROWS - 1),
})
// A plain hit (6) is the score's x; accents (8 and 9) reach X.
const velocity = (lv) => 0.2 + lv / 10

// each row's hit has its own shape: kick a round, snare a square, hat a diamond
function hitShape(gx, r, x, y, size) {
	gx.beginPath()
	if (r === 1) gx.rect(x - size, y - size, size * 2, size * 2)
	else if (r === 2) {
		gx.moveTo(x, y - size * 1.3)
		gx.lineTo(x + size, y)
		gx.lineTo(x, y + size * 1.3)
		gx.lineTo(x - size, y)
		gx.closePath()
	} else gx.arc(x, y, size, 0, 6.283)
}
const blankVel = (n) => Array.from({ length: n }, () => [LV, LV, LV])

function drumSample() {
	const d = new Array(64).fill(0),
		v = blankVel(64)
	for (let b = 0; b < 4; b++) {
		const o = b * 16
		d[o] |= 1
		d[o + 6] |= 1
		d[o + 8] |= 1
		v[o][0] = 9
		v[o + 6][0] = 5
		d[o + 4] |= 2
		d[o + 12] |= 2
		v[o + 12][1] = 8
		for (const h of [2, 6, 10, 14]) {
			d[o + h] |= 4
			v[o + h][2] = h % 4 === 2 ? 7 : 4
		}
	}
	d[30] |= 1
	d[62] |= 1
	d[63] |= 2
	d[61] |= 2
	v[61][1] = 3
	v[63][1] = 5
	return { d, v }
}

export default {
	id: 'drums',
	glyph: '<circle cx="11" cy="18" r="6"/><path class="f" d="M20 11h8v8h-8z"/><circle class="f" cx="23" cy="25" r="1.6"/>',
	name: 'Drums',
	trim: -3,
	how: 'Kick, snare and hat in three rows. Tap a step for a hit: higher in the row hits harder. Drag up or down to adjust, sideways to paint. Shift-drag erases.',
	optional: ['vel', 'k'],
	params: { decay: { value: 0.045, min: 0.01, max: 0.3, step: 0.005 } },
	sample: (steps) => {
		const { d, v } = drumSample()
		const k = d.map((m, i) => (i >= 32 ? m : 0))
		return { hits: fit(d, steps, 0), vel: fit(v, steps, [LV, LV, LV]), k: fit(k, steps, 0) }
	},
	create(ctx) {
		const { clock } = ctx
		let hits = new Array(clock.steps).fill(0)
		let vel = blankVel(clock.steps)
		// bitmask like hits: which of them a part saved with the 808 ink; drawing over a hit clears it
		let k8 = new Array(clock.steps).fill(0)
		let g = null
		const ensure = () => {
			if (hits.length !== clock.steps) hits = fit(hits, clock.steps, 0)
			if (k8.length !== hits.length) k8 = fit(k8, hits.length, 0)
			if (vel.length !== hits.length) vel = fit(vel, hits.length, [LV, LV, LV]).map((x) => x.slice())
		}
		const has = (s, row) => !!(hits[s] & (1 << row))
		const put = (s, row, on, lv, inked = true) => {
			const b = 1 << row
			hits[s] = on ? hits[s] | b : hits[s] & ~b
			if (on && lv) vel[s][row] = lv
			if (on && inked) k8[s] &= ~b
		}
		const is808 = (s, row) => !!(k8[s] & (1 << row))
		const lvOf = (s, row) => vel[s]?.[row] || LV
		// the pen sits where the stem's top would (see frame)
		const lvAt = (y, row) => clamp(Math.round((((1 - y) * ROWS - row - 0.1) / 0.68) * 9), 1, 9)
		// play the hit you're placing, just for you, once per change of level
		const hear = (row, lv) => {
			if (g.heard === lv) return
			g.heard = lv
			ctx.previewHit?.(row, velocity(lv))
		}
		// "soft" and "hard" at the bottom and top of the row you're pressing in, fading after you let go
		let scale = null
		return {
			get state() {
				return { hits, vel, k: k8 }
			},
			setState(s) {
				hits = s?.hits ? s.hits.slice() : new Array(clock.steps).fill(0)
				vel =
					Array.isArray(s?.vel) && s.vel.length === hits.length
						? s.vel.map((x) => [0, 1, 2].map((r) => clamp(Math.round(x?.[r] || LV), 1, 9)))
						: blankVel(hits.length)
				k8 = Array.isArray(s?.k) && s.k.length === hits.length ? s.k.map((x) => x | 0) : new Array(hits.length).fill(0)
			},
			clear() {
				hits = new Array(clock.steps).fill(0)
				vel = blankVel(clock.steps)
				k8 = new Array(clock.steps).fill(0)
			},
			pointer(e) {
				ensure()
				const n = hits.length
				const { step: s, row } = drumCell(e.x, e.y, n)
				if (e.type === 'down') {
					if (e.alt || e.button === 2) {
						put(s, row, false)
						g = { s, row, mode: 'erase' }
						return
					}
					// a new hit lands at the height you tapped; an old one keeps its level
					const had = has(s, row)
					if (!had) put(s, row, true, lvAt(e.y, row))
					g = { s, row, had, lv: lvOf(s, row), x0: e.x, y0: e.y, mode: null }
					scale = { row, off: 0 }
					// tapping an old hit again rubs it out, so only a new one sounds straight away
					if (!had) hear(row, g.lv)
				} else if (e.type === 'move' && g) {
					if (!g.mode) {
						if (Math.abs(e.x - g.x0) * n >= 0.7) g.mode = 'paint'
						else if (Math.abs(e.y - g.y0) > 0.025) g.mode = 'level'
						else return
					}
					if (g.mode === 'level') {
						// the dot follows the finger: same scale as lvAt
						const lv = clamp(Math.round(g.lv - ((e.y - g.y0) * ROWS * 9) / 0.68), 1, 9)
						put(g.s, g.row, true, lv, false)
						hear(g.row, lv)
						return
					}
					let d = s - g.s
					if (d > n / 2) d -= n
					if (d < -n / 2) d += n
					const lv = g.mode === 'paint' ? lvAt(e.y, g.row) : g.lv,
						from = g.paintLv ?? lv
					if (g.mode === 'paint' && !g.paintLv) put(g.s, g.row, true, lv)
					for (let j = 1; j <= Math.abs(d); j++)
						put((g.s + Math.sign(d) * j + n) % n, g.row, g.mode !== 'erase', Math.round(from + ((lv - from) * j) / Math.abs(d)))
					if (g.mode === 'paint') {
						g.paintLv = lv
						hear(g.row, lv)
					}
					g.s = s
				} else if ((e.type === 'up' || e.type === 'cancel') && g) {
					if (e.type === 'up' && !g.mode && g.had) put(g.s, g.row, false)
					g = null
					if (scale) scale.off = performance.now()
				}
			},
			step(i, time, duration) {
				const step = i % hits.length
				for (let row = 0; row < ROWS; row++) {
					if (!has(step, row)) continue
					const level = lvOf(step, row)
					ctx.playNote?.({ row, step, time, duration, level, velocity: velocity(level) })
				}
			},
			frame(gx, w, h, clock, shape) {
				ensure()
				const n = hits.length,
					pos = clock.pos(),
					color = ctx.color
				const strip = isStrip(w, h, shape),
					band = h / ROWS,
					cw = w / n
				const rowY = (r) => (1 - (r + 0.5) / ROWS) * h
				gx.fillStyle = rgba(INK, 0.22)
				for (let r = 1; r < ROWS; r++) gx.fillRect(0, (r / ROWS) * h - 0.5, w, 1)
				// each row's legend is its hit's shape, hollow, at the left
				gx.strokeStyle = rgba(INK, 0.5)
				gx.lineWidth = 1.2
				for (let r = 0; r < ROWS; r++) {
					const sz = strip ? Math.max(2.5, Math.min(5, band * 0.18)) : Math.max(4, Math.min(8, band * 0.05))
					hitShape(gx, r, cw + 4 + sz, strip ? rowY(r) : h - (r + 1) * band + 8 + sz * 1.3, sz)
					gx.stroke()
				}
				if (!strip) {
					for (let r = 0; r < ROWS; r++) {
						const base = h - r * band - band * 0.1
						gx.fillStyle = rgba(INK, 0.3)
						gx.fillRect(0, base, w, 1)
						for (let s = 0; s < n; s++) {
							const beat = s % (ctx.beatSteps ?? 4) === 0
							gx.fillRect((s + 0.5) * cw - 0.5, base - (beat ? 5 : 2), 1, beat ? 5 : 2)
						}
					}
				}
				if (scale && !strip) {
					const a = scale.off ? 1 - (performance.now() - scale.off) / 900 : 1
					if (a <= 0) scale = null
					else {
						// soft to hard, as the hit itself grows from small at the bottom to big at the top
						const base = h - scale.row * band - band * 0.1
						gx.strokeStyle = gx.fillStyle = rgba(INK, 0.5 * a)
						gx.lineWidth = 1
						for (let k = 0; k < 4; k++) {
							hitShape(gx, scale.row, w - 14, base - 6 - (k / 3) * (band * 0.68 - 6), 2 + k * 1.6)
							k === 3 ? gx.fill() : gx.stroke()
						}
					}
				}
				for (let s = 0; s < n; s++) {
					const m = hits[s]
					if (!m) continue
					const d = (pos - s + n) % n,
						f = d < 1.5 ? 1 - d / 1.5 : 0
					const x = (s + 0.5) * cw
					for (let r = 0; r < ROWS; r++) {
						if (!(m & (1 << r))) continue
						const lv = lvOf(s, r),
							k = lv / 9
						const full = Math.min(band * [0.17, 0.13, 0.09][r], [16, 12, 8][r])
						let y, size
						if (strip) {
							y = rowY(r)
							size = full * (0.45 + 0.55 * k) + f * 2
						} else {
							const base = h - r * band - band * 0.1
							y = base - k * band * 0.68
							size = Math.min(full, cw * 0.32) * (0.75 + 0.35 * k) + f * 2
							gx.strokeStyle = INK
							gx.lineWidth = 1 + k * 1.5
							gx.beginPath()
							gx.moveTo(x, base)
							gx.lineTo(x, y)
							gx.stroke()
						}
						const eight = is808(s, r)
						if (eight) size *= 1.5
						gx.fillStyle = eight ? 'rgba(0,0,0,0.55)' : f > 0.3 ? INK : lv >= 9 ? INK : color
						hitShape(gx, r, x, y, size)
						gx.fill()
						gx.strokeStyle = eight ? (f > 0.3 ? '#fff' : color) : INK
						gx.lineWidth = eight ? 3 + f * 3 : 1
						gx.stroke()
						if (eight) {
							gx.fillStyle = color
							gx.beginPath()
							gx.arc(x, y, size * 0.3, 0, 6.283)
							gx.fill()
						}
						if (lv >= 9) {
							gx.beginPath()
							gx.arc(x, y, size + 3.5, 0, 6.283)
							gx.stroke()
						}
					}
				}
			},
			dispose() {},
		}
	},
}
