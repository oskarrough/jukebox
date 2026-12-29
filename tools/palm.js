// /tools/string.html#palm: where a finger lands decides its job until it lifts.
// A second swipe is still a swipe. Only a finger starting on the felt damps.
import { createLiveGuitar } from './live-blood/host.js'
import { comparePalm, rest, strike, stroke, trial } from './live-blood/palm.js'

const panel = document.querySelector('#string')
const canvas = panel.querySelector('canvas')
const g = canvas.getContext('2d')
const how = document.querySelector('#how')
document.querySelector('.felt').remove()
panel.ariaLabel = 'Strum six strings'
canvas.style.borderRadius = 'inherit'
const hint =
	'Swipe the strings. Rest another finger on the blue strip, light on the left, firm on the right. Space strums, D damps, A compares.'
how.textContent = hint

const hands = new Map()
let key = false
let ctx, guitar, loading, example, began
let comparing = false
let take = 0
const picked = stroke.map(() => -1)

async function ready() {
	ctx ??= new AudioContext({ latencyHint: 'interactive' })
	const running = ctx.resume()
	loading ??= createLiveGuitar(ctx, { strings: 6 }).then((node) => {
		guitar = node
		node.onprocessorerror = failed
		node.connect(ctx.destination)
		update(true)
	})
	await Promise.all([running, loading])
}

function failed(error) {
	stop()
	guitar?.dispose()
	guitar = loading = null
	how.textContent = 'The strings could not start. Touch to try again.'
	console.error(error)
}

function play(strings, hand) {
	const id = take
	ready().then(() => {
		if (id !== take || hand?.cancelled) return
		const time = ctx.currentTime + 0.005
		strike(guitar, strings, time)
		strings.forEach((s, i) => (picked[s] = time + i * 0.011))
		look()
	}, failed)
}

// Only the listening test uses a rendered buffer. Under the fingers the same
// six voices keep running, even when a new pluck lands on a moving string.
async function compare() {
	stop()
	comparing = true
	const id = take
	await ready()
	if (id !== take) return
	const buffer = await comparePalm(ctx.sampleRate)
	if (id !== take) return
	example = new AudioBufferSourceNode(ctx, { buffer })
	example.connect(ctx.destination)
	example.onended = () => {
		if (take === id) stop()
	}
	began = ctx.currentTime
	example.start(began)
	look()
}

function stop() {
	take++
	comparing = false
	example?.stop()
	example = null
	picked.fill(-1)
	hands.clear()
	key = false
	guitar?.reset()
	update(true)
}

let depth = null
function update(force = false) {
	const previous = depth
	depth = key ? 1 : null
	for (const hand of hands.values()) if (hand.depth != null) depth = Math.max(depth ?? 0, hand.depth)
	if (guitar && (force || depth !== previous)) rest(guitar, depth)
	panel.classList.toggle('held', !!hands.size)
	how.textContent = hint
	look()
}

const felt = (width) => Math.min(148, Math.max(84, width * 0.16))
const unit = (value) => Math.min(1, Math.max(0, value))
function point(e) {
	const box = panel.getBoundingClientRect()
	const depth = 1 - (box.right - e.clientX) / felt(box.width)
	const string = Math.min(5, Math.floor(6 * unit((e.clientY - box.top) / box.height)))
	return { depth, string }
}

panel.onpointerdown = (e) => {
	if (e.button) return
	if (comparing) stop()
	panel.setPointerCapture(e.pointerId)
	const { string, depth } = point(e)
	const hand = depth >= 0 ? { depth } : { string }
	hands.set(e.pointerId, hand)
	if (depth < 0) play([string], hand)
	update()
}
panel.onpointermove = (e) => {
	const hand = hands.get(e.pointerId)
	if (!hand) return
	if (!panel.hasPointerCapture(e.pointerId)) return lift(e)
	const { string, depth } = point(e)
	if (hand.depth != null) {
		hand.depth = unit(depth)
		update()
	} else if (string !== hand.string) {
		const crossed = []
		while (hand.string !== string) crossed.push((hand.string += Math.sign(string - hand.string)))
		play(crossed, hand)
	}
}
function lift(e) {
	const hand = hands.get(e.pointerId)
	if (!hand) return
	hands.delete(e.pointerId)
	hand.cancelled = e.type !== 'pointerup'
	// Touch browsers may grant audio only at the end of the first swipe.
	if (e.type === 'pointerup' && ctx?.state === 'suspended') ctx.resume().catch(failed)
	update()
}
panel.onpointerup = panel.onpointercancel = panel.onlostpointercapture = lift
panel.onpointerleave = (e) => {
	if (!panel.hasPointerCapture(e.pointerId)) lift(e)
}
addEventListener('keydown', (e) => {
	if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
	const k = e.key.toLowerCase()
	if (k === 'escape') stop()
	if (k === 'a') compare().catch(failed)
	if (k === 'd') {
		if (comparing) stop()
		key = true
		update()
	}
	if ((k === ' ' || k === 'enter') && !e.target.closest('button')) {
		e.preventDefault()
		if (comparing) stop()
		play(stroke)
	}
})
addEventListener('keyup', (e) => {
	if (e.key.toLowerCase() !== 'd') return
	key = false
	update()
})
document.querySelector('#stop').onclick = stop
addEventListener('blur', stop)
addEventListener('pagehide', (e) => {
	stop()
	if (!e.persisted) ctx?.close()
})

// Mark the attack, not a guessed duration. Each dot is a string under the felt.
const colors = getComputedStyle(document.documentElement)
const paint = (name) => colors.getPropertyValue(`--c-${name}`).trim()
let frame
function look() {
	frame ||= requestAnimationFrame(draw)
}
function draw() {
	frame = 0
	const w = panel.clientWidth,
		h = panel.clientHeight,
		r = devicePixelRatio
	if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
		canvas.width = Math.round(w * r)
		canvas.height = Math.round(h * r)
	}
	g.setTransform(r, 0, 0, r, 0, 0)
	g.clearRect(0, 0, w, h)
	const left = w - felt(w)
	const shade = g.createLinearGradient(left, 0, w, 0)
	shade.addColorStop(0, paint('light-blue'))
	shade.addColorStop(1, paint('cobalt-blue'))
	g.fillStyle = shade
	g.fillRect(left, 0, w - left, h)
	const now = ctx?.currentTime ?? 0
	let palm = depth
	if (example) {
		const t = now - began
		const cue = t < trial.length ? 'A · Open strings' : 'B · Light touch, then lift'
		if (how.textContent !== cue) how.textContent = cue
		palm = t >= trial.length + trial.down && t < trial.length + trial.up ? trial.depth : null
		look()
	}
	g.lineCap = 'round'
	for (const i of stroke) {
		const y = ((i + 0.5) * h) / 6
		const flash = now - picked[i] < 0.14
		if (flash) look()
		g.strokeStyle = paint(flash && now >= picked[i] ? 'vermilion' : 'b-black')
		g.lineWidth = 5 - i * 0.6
		g.beginPath()
		g.moveTo(20, y)
		g.lineTo(w - 12, y)
		g.stroke()
		if (palm == null) continue
		g.fillStyle = paint('vermilion')
		g.strokeStyle = paint('snow-white')
		g.lineWidth = 2
		g.beginPath()
		g.arc(left + 12 + (w - left - 24) * palm, y, 6 + palm * 5, 0, 2 * Math.PI)
		g.fill()
		g.stroke()
	}
}
new ResizeObserver(look).observe(panel)
