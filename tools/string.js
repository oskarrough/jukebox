// One live string under your hands. The sound is the Blood guitar running in an
// AudioWorklet; the picture is drawn from the samples it is putting out.
import { createLiveGuitar } from './live-blood/host.js'

const HZ = 110
const RING = 3 // an open string sings longer than a written note
const FINGER = 0.75 // how firmly a fingertip that reports no pressure touches
const LIGHT = 0.3 // the graze that leaves a harmonic ringing
const EDGE = 28 // px from the panel's side to the nut and the bridge
const NODES = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4] // where a harmonic hides
const DOTS = 56 // px from the string down to their dots
const REACH = 30 // px from the string that counts as touching it
const SLIP = 130 // px of pull before the string escapes the finger
const STILL = 0.002 // peak level under which the string counts as at rest

const el = document.querySelector('#string')
const canvas = el.querySelector('canvas')
const felt = document.querySelector('#felt')
const how = document.querySelector('#how')
const hint = how.innerHTML
const g = canvas.getContext('2d')
const calm = matchMedia('(prefers-reduced-motion: reduce)')

let ctx, guitar, analyser, samples, starting
let waiting = null // a pluck made before the sound was ready
const fingers = new Map() // pointerId → { on, x, y, pressure, at }
let keyDamp = false
let keyTouch = null // the place a held number key touches

function start() {
	ctx ??= new AudioContext({ latencyHint: 'interactive' })
	if (ctx.state !== 'running') ctx.resume().then(flush, () => {})
	starting ??= createLiveGuitar(ctx).then((made) => {
		guitar = made
		guitar.onprocessorerror = broke
		analyser = new AnalyserNode(ctx, { fftSize: 2048, smoothingTimeConstant: 0 })
		samples = new Float32Array(analyser.fftSize)
		guitar.connect(analyser)
		analyser.connect(new GainNode(ctx, { gain: 2.5 })).connect(ctx.destination)
		how.innerHTML = hint
		damp()
		flush()
	}, broke)
}

// Forget the string that failed, so the next touch strings a new one.
function broke(error) {
	guitar?.disconnect()
	analyser?.disconnect()
	guitar = analyser = starting = waiting = null
	how.textContent = 'The string broke. Touch it to try again.'
	console.error(error)
}

function flush() {
	if (!guitar || ctx.state !== 'running' || !waiting) return
	guitar.pluck(HZ, waiting.strength, { pos: waiting.pos })
	waiting = null
	look()
}

function pluck(strength, at = 0.175) {
	// Plucked as far from the nut as from the bridge, a string sounds the same.
	waiting = { strength: Math.min(1, Math.max(0.08, strength)), pos: Math.min(at, 1 - at) }
	start()
	flush()
}

// Felt lies along the whole string; a finger rests on one point of it.
function damp() {
	const finger = [...fingers.values()].findLast((f) => f.on || f.node) ?? (keyTouch && { pressure: LIGHT, x: across(keyTouch) })
	guitar?.set({
		ring: RING,
		damping: keyDamp ? 1 : felt.value ** 3,
		touch: finger ? finger.pressure : 0,
		...(finger && { touchPos: along(finger.x) }),
	})
	look()
}

function silence() {
	waiting = null
	guitar?.reset()
	look()
}

// ── Hands ────────────────────────────────────────────────────────────────────
// Places on the string count from the bridge, on the right, to the nut.
const along = (x) => Math.min(1, Math.max(0, (el.clientWidth - EDGE - x) / (el.clientWidth - 2 * EDGE)))
const across = (at) => el.clientWidth - EDGE - at * (el.clientWidth - 2 * EDGE)
const middle = () => el.clientHeight / 2
const pressure = (e) => (e.pointerType === 'pen' && e.pressure ? 0.2 + 0.8 * e.pressure : FINGER)
const place = (e) => {
	const box = el.getBoundingClientRect()
	return { x: e.clientX - box.left, y: e.clientY - box.top - middle() }
}
const pull = (f) => Math.abs(f.y - f.from)

function letGo(f) {
	f.on = false
	damp()
	pluck((pull(f) / SLIP) ** 0.8, along(f.x))
}

el.addEventListener('pointerdown', (e) => {
	if (e.button) return
	el.setPointerCapture(e.pointerId)
	el.classList.add('held')
	start()
	const { x, y } = place(e)
	const node = Math.abs(y - DOTS) < 24 && NODES.find((at) => Math.abs(x - across(at)) < 13)
	if (node) fingers.set(e.pointerId, { node, x: across(node), pressure: LIGHT })
	else fingers.set(e.pointerId, { x, y, from: y, on: Math.abs(y) < REACH, pressure: pressure(e), at: e.timeStamp, still: level() < STILL })
	damp()
})
el.addEventListener('pointermove', (e) => {
	const f = fingers.get(e.pointerId)
	if (!f || f.node) return
	const { x, y } = place(e)
	const before = f.y
	const took = Math.max(1, e.timeStamp - (f.moved ?? f.at))
	Object.assign(f, { x, y, pressure: pressure(e), moved: e.timeStamp })
	if (f.on) {
		if (pull(f) > SLIP) letGo(f)
		else damp()
	} else if (before * y < 0) {
		// Swept across: a faster hand plucks harder.
		pluck(0.2 + Math.abs(y - before) / took / 3, along(x))
	}
})
function lift(e) {
	const f = fingers.get(e.pointerId)
	if (!f) return
	fingers.delete(e.pointerId)
	if (!fingers.size) el.classList.remove('held')
	start()
	if (f.on && e.type === 'pointerup') {
		if (pull(f) > 6) return letGo(f)
		// A tap on a string at rest sets it going; on a ringing one it only damps.
		if (f.still && e.timeStamp - f.at < 250) pluck(0.45, along(f.x))
	}
	damp()
}
el.addEventListener('pointerup', lift)
el.addEventListener('pointercancel', lift)
felt.addEventListener('input', damp)
document.querySelector('#stop').addEventListener('click', silence)

addEventListener('keydown', (e) => {
	if (e.metaKey || e.ctrlKey || e.altKey) return
	if (e.key === 'Escape') return silence()
	if (e.key === 'd' || e.key === 'D') {
		keyDamp = true
		return damp()
	}
	if (!e.repeat && ['2', '3', '4'].includes(e.key)) {
		keyTouch = 1 / Number(e.key)
		return damp()
	}
	const pluckKey = e.key === ' ' || (e.key === 'Enter' && e.target === el)
	if (!pluckKey || e.target.closest?.('button')) return
	e.preventDefault()
	if (!e.repeat) pluck(e.shiftKey ? 1 : 0.6)
})
function liftKey() {
	keyDamp = false
	keyTouch = null
	damp()
}
addEventListener('keyup', (e) => {
	if (['d', 'D', '2', '3', '4'].includes(e.key)) liftKey()
})
addEventListener('blur', () => {
	fingers.clear()
	el.classList.remove('held')
	liftKey()
})
addEventListener('pagehide', (e) => {
	if (!e.persisted) ctx?.close()
})

// ── Eyes ─────────────────────────────────────────────────────────────────────
function level() {
	if (!analyser) return 0
	analyser.getFloatTimeDomainData(samples)
	let peak = 0
	for (const s of samples) peak = Math.max(peak, Math.abs(s))
	return peak
}

let frame = 0
let quietSince = 0
function look() {
	quietSince = performance.now()
	frame ||= requestAnimationFrame(draw)
}

const css = getComputedStyle(document.documentElement)
const ink = (name) => css.getPropertyValue(name).trim()

// What leaves the bridge is the wave that ran along the string, so the string's
// shape comes back out of it: two copies travelling opposite ways, added up.
const PHASES = 24
const POINTS = 160
function wave(phase, x, period) {
	const mid = samples.length - period * 1.5 - 2 + phase * period
	const at = (i) => {
		const n = Math.floor(i)
		return samples[n] + (samples[n + 1] - samples[n]) * (i - n)
	}
	return at(mid + (x * period) / 2) - at(mid - (x * period) / 2)
}

function draw() {
	frame = 0
	const w = el.clientWidth
	const h = el.clientHeight
	const dpr = devicePixelRatio
	if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
		canvas.width = Math.round(w * dpr)
		canvas.height = Math.round(h * dpr)
	}
	g.setTransform(dpr, 0, 0, dpr, 0, 0)
	g.clearRect(0, 0, w, h)

	const nut = EDGE
	const bridge = w - EDGE
	const mid = h / 2
	const peak = level()

	g.lineCap = 'round'
	g.strokeStyle = ink('--c-raw-umber')
	g.lineWidth = 8
	for (const x of [nut, bridge]) {
		g.beginPath()
		g.moveTo(x, mid - 34)
		g.lineTo(x, mid + 34)
		g.stroke()
	}

	g.fillStyle = ink('--faint')
	for (const at of NODES) {
		g.beginPath()
		g.arc(across(at), mid + DOTS, 5, 0, 7)
		g.fill()
	}

	const held = [...fingers.values()].filter((f) => f.on).sort((a, b) => a.x - b.x)
	const line = (y) => {
		g.beginPath()
		for (let i = 0; i <= POINTS; i++) g.lineTo(bridge - ((bridge - nut) * i) / POINTS, mid + y(i))
		g.stroke()
	}

	g.strokeStyle = ink('--c-b-black')
	g.lineWidth = 5
	g.lineJoin = 'round'
	if (held.some((f) => pull(f) > 6)) {
		// Under the finger the string goes where the finger takes it.
		g.beginPath()
		g.moveTo(nut, mid)
		for (const f of held) g.lineTo(Math.min(bridge - 12, Math.max(nut + 12, f.x)), mid + f.y - f.from)
		g.lineTo(bridge, mid)
		g.stroke()
	} else if (peak > STILL) {
		const period = ctx.sampleRate / HZ
		const size = h * 1.6
		const shapes = Array.from({ length: PHASES }, (_, p) =>
			Array.from({ length: POINTS + 1 }, (_, i) => Math.max(-mid + 8, Math.min(mid - 8, wave(p / PHASES, i / POINTS, period) * size))),
		)
		g.fillStyle = ink('--c-vermilion')
		g.globalAlpha = 0.3
		g.beginPath()
		const x = (i) => bridge - ((bridge - nut) * i) / POINTS
		for (let i = 0; i <= POINTS; i++) g.lineTo(x(i), mid + Math.min(...shapes.map((s) => s[i])))
		for (let i = POINTS; i >= 0; i--) g.lineTo(x(i), mid + Math.max(...shapes.map((s) => s[i])))
		g.fill()
		g.globalAlpha = 1
		line(calm.matches ? () => 0 : (i) => shapes[0][i])
	} else line(() => 0)

	// Rest once nothing moves; a pluck, a touch or a resize looks again.
	if (peak > STILL) quietSince = performance.now()
	if (fingers.size || performance.now() - quietSince < 500) frame = requestAnimationFrame(draw)
}
new ResizeObserver(look).observe(el)
