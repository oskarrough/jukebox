import '@fontsource-variable/inter'
import '@fontsource/ia-writer-mono/400.css'
import '../src/App.css'
import '../src/ui/kit.css'
import '../src/ui/corners.css'
import './play.css'
import swarm from '../jam/src/instruments/swarm.js'
import { val, clamp } from '../jam/src/instruments/lib/util.js'
import { INK_THEME } from '../jam/src/palette.js'
import { kit, ROOTS } from '../jam/src/instruments/lib/kit.js'
import { fromMidi } from '../src/key.js'
import { pageKeydown } from '../src/ui/shortcuts.js'
import { compile, parse } from '../src/score.js'
import { AHEAD, cueAt, feed, synthFor } from '../src/player.js'
import score from '../music/midnight-octet.song?raw'
import { liveScore } from './take.js'
import { INSTRUMENTS } from '../src/instruments.js'

const $ = (id) => document.getElementById(id)
const canvas = $('swarm')
const g = canvas.getContext('2d')
const audio = new AudioContext()
const meter = audio.createAnalyser()
meter.connect(audio.destination)
const samples = new Float32Array(meter.fftSize)
const song = compile(score, 'groove')
const groove = song.loop.sections[0]
const live = parse('voice bars vibes\nvoice bow cello').song.voices
const voices = [...song.voices, ...live]
const take = liveScore(song, voices, $('roll'), $('bars'))
const muted = new Set()
let backing = true
const key = kit(audio).key
key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === song.key.pc)
key.scale = song.key.minor ? 'minor pent' : 'major pent'
$('title').textContent = song.title
$('tempo').textContent = `${song.key.name} · ${groove.tempo} bpm`
let sound = 0
let synth, band, timer, frame
let stoppedAt = 0
let next = 0
const historySize = 6
const pending = []
const recent = []
const clock = {
	bpm: groove.tempo,
	steps: groove.bars * groove.beats * groove.steps,
	stepDur: groove.barDur / (groove.beats * groove.steps),
	startTime: 0,
	playing: false,
	now: () => audio.currentTime,
	elapsed: () => (clock.playing ? Math.max(0, audio.currentTime - clock.startTime) : stoppedAt),
	pos: () => (clock.elapsed() / clock.stepDur) % clock.steps,
}
const params = Object.fromEntries(Object.entries(swarm.params).map(([name, spec]) => [name, val(spec)]))
Object.assign(params, { seed: 1, count: 6 })
const surface = swarm.create({
	audio,
	clock,
	params,
	theme: INK_THEME,
	playNote(note) {
		if (note.time < audio.currentTime - 0.02) return
		const event = { v: song.voices.length + sound, t: note.time - clock.startTime, m: [note.midi], vel: note.velocity, d: note.duration }
		band.session.play(event, note.time)
		pending.push({ ...note, event, line: surface.state.wires[note.wire], pitch: fromMidi(note.midi), inst: live[sound].inst })
	},
})
const { state } = surface
surface.setState({ wires: [[0.19, 0.67, 0.81, 0.39]] })

// One monotonically increasing step, even at the seam. Never replay a hidden tab's backlog.
function schedule() {
	const now = audio.currentTime
	feed(band, now + AHEAD, now)
	next = Math.max(next, Math.floor((now - clock.startTime) / clock.stepDur))
	while (clock.startTime + next * clock.stepDur < now + 0.06) {
		surface.step(next % clock.steps, clock.startTime + next * clock.stepDur, clock.stepDur)
		next++
	}
	pending.sort((a, b) => a.time - b.time)
	// Drain here too: animation frames pause in background tabs.
	crossings(now)
}
function mix() {
	muted.clear()
	song.voices.forEach((v, i) => {
		if (!backing) muted.add(v.name)
		if (clock.playing) {
			const { input, def } = band.session.ch[i]
			input.gain.setTargetAtTime(backing ? v.vol * def.level : 0, audio.currentTime, 0.01)
		}
	})
}
$('backing').onclick = () => {
	backing = !backing
	$('backing').setAttribute('aria-pressed', String(backing))
	mix()
}
function start() {
	audio.resume()
	synth ??= synthFor(audio, meter)
	synth.warm(song)
	take.reset()
	recent.length = 0
	$('notes').textContent = ''
	$('event').textContent = 'No crossings yet'
	next = 0
	clock.startTime = audio.currentTime + 0.1
	band = { song, session: synth.session({ voices, reverb: song.reverb }), start: clock.startTime, cue: cueAt(song, 0) }
	clock.playing = true
	mix()
	schedule()
	timer = setInterval(schedule, 25)
	$('transport').textContent = '■ Stop'
}
function stop() {
	if (!clock.playing) return
	crossings(clock.now())
	stoppedAt = clock.elapsed()
	clock.playing = false
	clearInterval(timer)
	band.session.stop(0.005)
	synth.cut()
	pending.length = 0
	$('level').value = 0
	$('transport').textContent = '▶ Play'
}
const toggle = () => (clock.playing ? stop() : start())
$('transport').onclick = toggle
document.addEventListener('keydown', (e) => {
	if (!e.repeat) pageKeydown(e, toggle)
})
window.addEventListener('pagehide', (e) => {
	stop()
	if (!e.persisted) {
		cancelAnimationFrame(frame)
		audio.close()
	}
})

// Show crossings when the ear reaches them, not when the scheduler finds them.
function crossings(now) {
	while (pending.length && pending[0].time <= now) showNote(pending.shift())
}
function showNote(note) {
	take.add(note)
	recent.unshift(note)
	recent.length = Math.min(historySize, recent.length)
	$('notes').replaceChildren(
		...recent.map((n) => {
			const el = document.createElement('span')
			el.textContent = n.pitch
			const wire = document.createElement('small')
			wire.textContent = `W${n.wire + 1}`
			el.append(wire)
			el.title = `Fly ${n.fly + 1} · Wire ${n.wire + 1} · ${n.inst}`
			return el
		}),
	)
	$('event').textContent = `Fly ${note.fly + 1} × wire ${note.wire + 1} → ${note.pitch} · ${note.inst}`
}
function drawSurface(now) {
	const w = canvas.clientWidth,
		h = canvas.clientHeight,
		r = devicePixelRatio
	if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
		canvas.width = Math.round(w * r)
		canvas.height = Math.round(h * r)
		g.setTransform(r, 0, 0, r, 0, 0)
	}
	g.clearRect(0, 0, w, h)
	surface.frame(g, w, h, clock, 'sheet')
	g.fillStyle = INK_THEME.fg
	g.font = 'bold 12px monospace'
	state.wires.forEach((line, i) => {
		const hit = recent.find((n) => n.line === line && now - n.time < 0.45)
		const text = `W${i + 1}${hit ? ' · ' + hit.pitch : ''}`
		g.fillText(text, clamp(line[0] * w - 7, 4, w - g.measureText(text).width - 4), clamp(line[1] * h - 11, 14, h - 4))
	})
}
function paint() {
	crossings(clock.now())
	take.draw(clock.elapsed(), muted)
	if (!canvas.hidden) drawSurface(clock.now())
	const beat = Math.floor(clock.pos() / groove.steps)
	const pos = `${1 + Math.floor(beat / groove.beats)}.${1 + (beat % groove.beats)}`
	if ($('position').textContent !== pos) $('position').textContent = pos
	if (clock.playing) {
		meter.getFloatTimeDomainData(samples)
		let peak = 0
		for (const n of samples) peak = Math.max(peak, Math.abs(n))
		$('level').value = peak
	}
	frame = requestAnimationFrame(paint)
}

function part() {
	const flies = state.flies?.length ?? params.count
	$('counts').textContent = `${state.wires.length} / 8 wires · ${flies} / 24 flies`
	$('wires').textContent = state.wires
		.map(([x, y, a, b], i) => `W${i + 1}  ${x.toFixed(2)}, ${y.toFixed(2)} → ${a.toFixed(2)}, ${b.toFixed(2)}`)
		.join('\n')
}
let pointer = null
function point(e, type) {
	const box = canvas.getBoundingClientRect()
	surface.pointer({
		type,
		x: clamp((e.clientX - box.left) / box.width, 0, 1),
		y: clamp((e.clientY - box.top) / box.height, 0, 1),
		shape: 'sheet',
	})
}
canvas.onpointerdown = (e) => {
	if (pointer !== null || e.button !== 0) return
	pointer = e.pointerId
	canvas.setPointerCapture(pointer)
	point(e, 'down')
}
canvas.onpointermove = (e) => {
	if (pointer === e.pointerId) point(e, 'move')
}
canvas.onpointerup = (e) => {
	if (pointer !== e.pointerId) return
	point(e, 'move')
	point(e, 'up')
	pointer = null
	part()
}
canvas.onlostpointercapture = (e) => {
	if (pointer !== e.pointerId) return
	surface.pointer({ type: 'cancel', alt: true })
	pointer = null
}
$('clear').onclick = () => {
	state.wires.length = 0
	part()
}

const sounds = [...$('sounds').children]
function choose(i) {
	sound = i
	for (const [index, button] of sounds.entries()) button.setAttribute('aria-pressed', String(i === index))
	const { inst } = live[sound]
	$('voice').textContent = `Blood · ${inst}`
	$('description').textContent = INSTRUMENTS.find((i) => i.name === inst).sound
}
for (const [i, button] of sounds.entries()) button.onclick = () => choose(i)
for (const input of document.querySelectorAll('input[type=range]')) {
	const name = input.id
	const { min, max, step } = swarm.params[name]
	Object.assign(input, { min, max, step, value: params[name] })
	input.oninput = () => {
		params[name] = input.valueAsNumber
		input.nextElementSibling.textContent = input.value + (name === 'decay' ? ' s' : '')
	}
	input.oninput()
}
$('trails').onchange = (e) => (params.trails = e.target.checked)
// A flip only changes what is visible. Neither view owns the transport.
for (const group of [$('views'), $('inspect')]) {
	for (const button of group.children) {
		button.onclick = () => {
			for (const choice of group.children) {
				choice.setAttribute('aria-pressed', String(button === choice))
				for (const id of choice.getAttribute('aria-controls').split(' ')) $(id).hidden = button !== choice
			}
		}
	}
}
choose(sound)
part()
paint()
