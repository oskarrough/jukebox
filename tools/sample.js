import Steps from '../jam/src/instruments/steps.js'
import { kit } from '../jam/src/instruments/lib/kit.js'
import { SEAT_COLORS } from '../jam/src/palette.js'
import { loadSample } from './sample-sound.js'

const $ = (selector) => document.querySelector(selector)
const canvas = $('canvas')
const g = canvas.getContext('2d')
const play = $('#play')
const choose = $('#choose')
const input = $('input')
const status = $('output')
const hint = status.textContent
const error = $('[role=alert]')
let audio, sound, steps, press, frame, next
const clock = { steps: 16, stepDur: 0.15, startTime: 0, playing: false, pos: () => 0, now: () => audio.currentTime }

function sheet() {
	Object.assign(kit(audio).key, { root: 'C', scale: 'minor' })
	const surface = Steps.create({
		audio,
		clock,
		params: { octave: -1, swing: 0 },
		color: SEAT_COLORS[5],
		playNote: (note) => sound.play(audio.destination, note),
	})
	// Play compares the original speed with double speed before you draw anything.
	surface.state.s[0] = [7, 8, 7, 9]
	surface.state.s[8] = [14, 8, 7, 9]
	return surface
}

function draw() {
	cancelAnimationFrame(frame)
	if (!steps) return
	if (clock.playing) {
		const now = clock.now()
		next = Math.max(next, Math.floor((now - clock.startTime) / clock.stepDur))
		while (clock.startTime + next * clock.stepDur < now + 0.06) {
			steps.step(next % clock.steps, clock.startTime + next * clock.stepDur, clock.stepDur)
			next++
		}
	}
	const w = canvas.clientWidth,
		h = canvas.clientHeight,
		r = devicePixelRatio
	if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
		canvas.width = Math.round(w * r)
		canvas.height = Math.round(h * r)
		g.setTransform(r, 0, 0, r, 0, 0)
	}
	g.clearRect(0, 0, w, h)
	steps.frame(g, w, h, clock, 'sheet')
	if (clock.playing || press) frame = requestAnimationFrame(draw)
}
new ResizeObserver(draw).observe(canvas)

function stop() {
	clock.playing = false
	play.textContent = 'Play'
	sound?.stop()
	draw()
}
play.onclick = () => {
	if (clock.playing) return stop()
	audio.resume()
	sound.stop()
	next = 0
	clock.startTime = clock.now() + 0.02
	clock.playing = true
	play.textContent = 'Stop'
	draw()
}
$('#clear').onclick = () => {
	steps.clear()
	stop()
}

function point(e, type) {
	const { left, top, width, height } = canvas.getBoundingClientRect()
	steps.pointer({
		type,
		shape: 'sheet',
		x: (e.clientX - left) / width,
		y: (e.clientY - top) / height,
		w: width,
		h: height,
		alt: press.erase,
	})
}
canvas.onpointerdown = (e) => {
	if (press || e.button !== 0) return
	press = { id: e.pointerId, erase: e.shiftKey, before: steps.state.s.map(String) }
	canvas.setPointerCapture(e.pointerId)
	point(e, 'down')
	draw()
}
canvas.onpointermove = (e) => {
	if (press?.id === e.pointerId) point(e, 'move')
}
canvas.onpointerup = (e) => {
	if (press?.id !== e.pointerId) return
	point(e, 'move')
	point(e, 'up')
	// Preview the edited step through Steps itself, including its length and velocity.
	const k = steps.state.s.findIndex((cell, i) => cell && String(cell) !== press.before[i])
	press = null
	if (!clock.playing && k >= 0) {
		audio.resume()
		sound.stop()
		const time = clock.now() + 0.005
		clock.startTime = time - k * clock.stepDur
		steps.step(k, time, clock.stepDur)
	}
	draw()
}
canvas.onlostpointercapture = (e) => {
	if (press?.id !== e.pointerId) return
	steps.pointer({ type: 'cancel' })
	press = null
}

async function load(files) {
	if (choose.disabled || !files.length) return
	choose.disabled = true
	error.hidden = true
	try {
		if (files.length !== 1) throw new Error('Pick one audio clip.')
		audio ??= new AudioContext()
		const clip = await loadSample(audio, files[0])
		if (!audio) return clip.dispose()
		stop()
		sound?.dispose()
		sound = clip
		steps ??= sheet()
		$('section').hidden = false
		status.textContent = files[0].name
		draw()
	} catch (e) {
		error.textContent = e.message
		error.hidden = false
		if (!sound) {
			audio?.close()
			audio = null
		}
	} finally {
		choose.disabled = false
	}
}
choose.onclick = () => input.click()
input.onchange = () => {
	load([...input.files])
	input.value = ''
}
window.ondragover = (e) => e.preventDefault()
window.ondrop = (e) => {
	e.preventDefault()
	load([...e.dataTransfer.files])
}
document.onvisibilitychange = () => {
	if (document.hidden) stop()
}
window.onpagehide = () => {
	cancelAnimationFrame(frame)
	steps?.dispose()
	sound?.dispose()
	audio?.close()
	steps = sound = audio = press = null
	$('section').hidden = true
	status.textContent = hint
}
