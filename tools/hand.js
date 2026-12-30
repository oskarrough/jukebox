// The rest of the player's hand over Strum's guitar. One finger swiping is the surface's own strum, and never comes here.
// - Roll the wheel, or drag two fingers on a trackpad: a rasgueado (rasgueado.js).
// - More fingers on a touchscreen: each drags its own nail, so a real rasgueado works.
// - A hand that rests on the strings stops them until it lifts: hold still between two strings, put a second finger down, or hold the right
//   mouse button, the mouse's second finger. Strum under it for a dry chuck.
// - The wood below the strings: a knock, nail or fingertip. Drag up from it to knock and strum in one stroke.
// All of it is live, like the palm on the blue strip: nothing here is drawn.
import { clamp } from '../jam/src/instruments/lib/util.js'
import { createRasgueado } from './rasgueado.js'

const STRINGS = 6
const STILL = 5 // pixels a resting finger may tremble before it's a swipe
const LEAVE = 14 // and how far a hand that lies on the strings slides before it lifts
const REST = 90 // ms of stillness that make it a hand
const GLOW = 0.35 // seconds a nail or a knock stays in view

const wood = (h) => Math.min(80, Math.max(44, h * 0.11))

// `host` is the player (play.js): `enabled()`, `press()`, the swipe under way if any, `begin(e)`, `takeOver()`, which
// ends that swipe as if it never landed, `end(e)`, `strike(hit, x)`, `knock(spot)` and `now()`, the audio clock.
export function createHand(canvas, palm, host) {
	const fingers = new Map() // by pointer: { on: 'wood' | 'strings', x, y, x0, y0, at }
	const marks = []
	const knocks = []
	let right = false
	let timer = null
	let lastX = 0
	const roll = createRasgueado((hit) => strike(hit, lastX))

	function strike(hit, x) {
		marks.push({ ...hit, x })
		if (marks.length > 60) marks.shift()
		host.strike(hit, clamp(x, 0, 0.9999))
	}
	const wait = (fn, ms) => {
		clearTimeout(timer)
		timer = fn && setTimeout(fn, ms)
	}
	function lay(x) {
		wait(null)
		lastX = x
		roll.halt()
		palm.lay(true)
	}
	function lift() {
		wait(null)
		if (!right) palm.lay(false)
	}
	function place(e) {
		const box = canvas.getBoundingClientRect()
		const h = box.height - wood(box.height)
		const px = e.clientX - box.left
		const py = e.clientY - box.top
		const w = palm.span(box.width)
		return { x: px / w, y: py / h, px, py, h, onWood: py >= h, onPalm: py < h && px >= w, edge: box.top + h, box }
	}
	function rest() {
		if (!host.press()) return
		const { id, x, px, py } = host.takeOver()
		fingers.set(id, { on: 'strings', resting: true, x0: px, y0: py })
		lay(x)
	}
	function knock({ px, py, h, box }) {
		// Close to the strings the fingertip, further down the nail: the same finger, harder.
		const deep = clamp((py - h) / wood(box.height), 0, 1)
		const along = clamp(px / box.width, 0, 1)
		knocks.push({ px, py, deep, at: host.now() })
		if (knocks.length > 12) knocks.shift()
		host.knock({ x: 0.15 + 0.6 * along, y: 0.22 + 0.18 * deep, force: 0.45 + 0.5 * deep })
	}
	// The strings a finger passed on its way from `y0`, spread over the time since it was last seen.
	function drag(f, p, time) {
		const [a, b] = [Math.min(f.y, p.y), Math.max(f.y, p.y)]
		const crossed = Array.from({ length: STRINGS }, (_, j) => j).filter((j) => (j + 0.5) / STRINGS > a && (j + 0.5) / STRINGS <= b)
		if (!crossed.length) return
		const down = p.y > f.y
		if (!down) crossed.reverse()
		const ms = Math.max(1, time - f.at)
		const force = clamp(0.45 + ((b - a) / ms) * 60, 0.45, 1) * (down ? 1 : 0.87)
		lift()
		const from = host.now()
		for (const string of crossed) {
			const way = Math.abs((string + 0.5) / STRINGS - f.y) / (b - a)
			strike({ string, force, time: from + (way * Math.min(ms, 16)) / 1000, stroke: down ? 'down' : 'up', along: 0, finger: 3 }, p.x)
		}
	}
	function up(e) {
		if (host.press()?.id === e.pointerId) wait(null)
		if (e.pointerType === 'mouse' && right) {
			right = false
			palm.lay(false)
		}
		if (!fingers.delete(e.pointerId)) return false
		if (![...fingers.values()].some((f) => f.on === 'strings')) lift()
		return true
	}
	function release() {
		wait(null)
		fingers.clear()
		right = false
		roll.halt()
		palm.release()
	}

	const listeners = new AbortController()
	const { signal } = listeners
	canvas.addEventListener('contextmenu', (e) => host.enabled() && e.preventDefault(), { signal })
	canvas.addEventListener(
		'wheel',
		(e) => {
			if (!host.enabled() || e.ctrlKey || !e.deltaY) return
			const p = place(e)
			if (p.onWood || p.onPalm) return
			e.preventDefault()
			lastX = p.x
			roll.roll(e, host.now())
		},
		{ passive: false, signal },
	)

	return {
		release,
		dispose() {
			release()
			listeners.abort()
		},
		// How high the strings are, with the wood below them.
		height: (h) => (host.enabled() ? h - wood(h) : h),
		// These answer whether the pointer was the hand's. The rest are the surface's.
		down(e) {
			if (!host.enabled()) return false
			const p = place(e)
			const mouse = e.pointerType === 'mouse'
			if (p.onWood) {
				if (e.button !== 0) return false
				canvas.setPointerCapture(e.pointerId)
				fingers.set(e.pointerId, { on: 'wood' })
				knock(p)
				return true
			}
			if (p.onPalm) return false
			if (mouse) {
				if (e.button !== 2) return false
				canvas.setPointerCapture(e.pointerId)
				right = true
				lay(p.x)
				return true
			}
			const press = host.press()
			if (press?.alt || (!press && !fingers.size)) return false
			canvas.setPointerCapture(e.pointerId)
			fingers.set(e.pointerId, { on: 'strings', x0: p.px, y0: p.py, x: p.x, y: p.y, at: e.timeStamp })
			// Two fingers put down and not yet moving are a hand. One landing while another swipes is the next in the roll.
			if (press && !press.moved) {
				const first = host.takeOver()
				fingers.set(first.id, { on: 'strings', x0: first.px, y0: first.py, x: first.x, y: first.y, at: e.timeStamp })
				lay(p.x)
			} else wait(() => lay(p.x), REST)
			return true
		},
		// The surface has begun a swipe. A string it plucked as it landed rings for as long as it's held, as ever; between two
		// strings, a finger that stays is a hand.
		began(plucked) {
			if (host.enabled() && !plucked && !host.press().alt) wait(rest, REST)
		},
		move(e) {
			if (!host.enabled()) return false
			const p = place(e)
			let f = fingers.get(e.pointerId)
			if (e.pointerType === 'mouse' && f?.on !== 'wood') {
				// Pressing one mouse button while the other is down arrives as a move.
				const held = !!(e.buttons & 2)
				if (held && !right && !p.onWood && !p.onPalm) {
					right = true
					lay(p.x)
				} else if (!held && right) {
					right = false
					if (!f) lift()
				}
				if (right) lastX = p.x
				if (right && e.buttons & 1 && !host.press() && !f && !p.onWood) host.begin(e)
				else if (host.press()?.id === e.pointerId && !(e.buttons & 1)) host.end(e)
			}
			const press = host.press()
			if (press?.id === e.pointerId) {
				if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) {
					press.moved = true
					wait(null)
				}
				return false
			}
			if (!f) return false
			if (f.on === 'wood') {
				if (p.onWood || p.onPalm) return true
				fingers.delete(e.pointerId)
				if (!press) {
					host.begin({ pointerId: e.pointerId, clientX: e.clientX, clientY: p.edge, shiftKey: e.shiftKey })
					host.press().moved = true
					wait(null)
					return false
				}
				f = { on: 'strings', x0: p.px, y0: p.h, x: p.x, y: 1, at: e.timeStamp - 16 }
				fingers.set(e.pointerId, f)
			}
			const slid = Math.hypot(p.px - f.x0, p.py - f.y0)
			if (f.resting) {
				if (slid < LEAVE) return true
				// The hand comes off as a swipe.
				fingers.delete(e.pointerId)
				lift()
				host.begin(e)
				host.press().moved = true
				wait(null)
				return false
			}
			if (palm.laid && slid < LEAVE) return true
			drag(f, p, e.timeStamp)
			Object.assign(f, { x: p.x, y: p.y, at: e.timeStamp })
			return true
		},
		up,
		draw(g, w, full, h, theme) {
			const now = host.now()
			const top = h - wood(h)
			// The wood, and its grain.
			g.fillStyle = theme.wood
			g.fillRect(0, top, full, h - top)
			g.strokeStyle = theme.grain
			g.lineWidth = 1
			for (let i = 1; i < 5; i++) {
				const y = top + ((i - 0.5) * (h - top)) / 4
				g.beginPath()
				g.moveTo(0, y)
				for (let x = 0; x < full + 40; x += 40) g.lineTo(x, y + 2 * Math.sin(x / (170 + 23 * i) + i * 2))
				g.stroke()
			}
			g.lineWidth = 2
			g.strokeStyle = g.fillStyle = theme.ink
			g.font = 'bold 12px monospace'
			g.textAlign = 'center'
			g.textBaseline = 'middle'
			g.fillText('Knock', w / 2, top + (h - top) / 2)
			g.fillRect(0, top - 1, full, 2)
			for (const { px, py, deep, at } of knocks) {
				const age = (now - at) / GLOW
				if (age < 0 || age > 1) continue
				g.globalAlpha = 1 - age
				g.beginPath()
				g.arc(px, py, 6 + (14 + 16 * deep) * Math.sqrt(age), 0, 2 * Math.PI)
				g.stroke()
			}
			// Each nail leaves a scratch on the strings it crossed, the fingers side by side.
			g.lineCap = 'round'
			g.strokeStyle = theme.nail
			for (const { string, stroke, finger, force, time, x } of marks) {
				const age = (now - time) / GLOW
				if (age < 0 || age > 1) continue
				const y = ((string + 0.5) * top) / STRINGS
				const px = x * w + (finger - 3) * 13
				const lean = stroke === 'down' ? 7 : -7
				g.globalAlpha = 1 - age
				g.lineWidth = 2 + 3 * force * (1 - age)
				g.beginPath()
				g.moveTo(px - lean / 2, y - 14)
				g.lineTo(px + lean / 2, y + 14)
				g.stroke()
			}
			g.globalAlpha = 1
			if (!palm.laid) return
			const x = clamp(lastX, 0, 1) * w
			for (let j = 0; j < STRINGS; j++) {
				g.lineWidth = 2
				g.strokeStyle = theme.paper
				g.fillStyle = theme.hand
				g.beginPath()
				g.arc(x, ((j + 0.5) * top) / STRINGS, 11, 0, 2 * Math.PI)
				g.fill()
				g.stroke()
			}
		},
	}
}
