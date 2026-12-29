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
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi } from '../src/key.js'
import { pageKeydown } from '../src/ui/shortcuts.js'
import { compile, parse } from '../src/score.js'
import { AHEAD, cueAt, feed, synthFor } from '../src/player.js'
import score from '../music/midnight-octet.song?raw'
import { liveScore } from './take.js'
import { mountInspector } from './inspector.jsx'

const $ = (id) => document.getElementById(id)
const canvas = $('swarm')
const g = canvas.getContext('2d')
const audio = new AudioContext()
const meter = audio.createAnalyser()
meter.connect(audio.destination)
const samples = new Float32Array(meter.fftSize)
const song = compile(score, 'groove')
const groove = song.loop.sections[0]
// Stable channel numbers keep old notes tied to their sound after a switch.
const sounds = parse(INSTRUMENTS.map(({ name }) => `voice swarm_${name} ${name}`).join('\n')).song.voices
const live = sounds.filter((voice) => !voice.drum)
const voices = [...song.voices, ...live]
// All Swarm sounds share a single fader, independent of Backing.
const parts = song.voices.map((voice) => ({ name: voice.name, voice, level: voice.vol, muted: false }))
const swarmPart = { name: 'Swarm', level: live[0].vol, muted: false }
parts.push(swarmPart)
const muted = new Set()
let backing = true
const key = kit(audio).key
key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === song.key.pc)
key.scale = song.key.minor ? 'minor pent' : 'major pent'
$('title').textContent = song.title
$('tempo').textContent = `${song.key.name} · ${groove.tempo} bpm`
let sound = live.findIndex((v) => v.inst === 'vibes')
let synth, band, timer, frame, preview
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
		pending.push({ ...note, line: surface.state.wires[note.wire], pitch: fromMidi(note.midi) })
	},
})
const { state } = surface
surface.setState({ wires: [[0.19, 0.67, 0.81, 0.39]] })

const inspector = mountInspector($('inspector'), {
	song,
	original: parse(score).song,
	sounds,
	soundButton: $('sounds'),
	live,
	initial: live[sound],
	key,
	clock,
	params,
	state,
	parts,
	recent,
	choose(voice) {
		sound = live.indexOf(voice)
	},
	audition(voice) {
		audio.resume()
		synth ??= synthFor(audio, meter)
		preview?.stop(0.005)
		preview = synth.session({ voices: [voice], reverb: song.reverb })
		preview.play({ v: 0, m: [recent[0]?.midi ?? ROOTS[key.root] + 12], d: params.decay, vel: 0.6 }, audio.currentTime + 0.01)
	},
	mixState: () => ({ backing, channels: parts.map(({ level, muted }) => ({ level, muted })) }),
	adjust(part, changes) {
		Object.assign(part, changes)
		mix()
	},
})

const take = liveScore(song, voices, $('roll'), $('bars'), inspector.go)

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
	voices.forEach((v, i) => {
		const part = parts[i] ?? swarmPart
		const off = part.muted || (part !== swarmPart && !backing)
		if (off || !part.level) muted.add(v.name)
		if (clock.playing) {
			const { input, def } = band.session.ch[i]
			input.gain.setTargetAtTime(off ? 0 : part.level * def.level, audio.currentTime, 0.01)
		}
	})
	inspector.mix()
}
$('backing').onclick = () => {
	backing = !backing
	$('backing').setAttribute('aria-pressed', String(backing))
	mix()
}
function start() {
	preview?.stop(0.005)
	audio.resume()
	synth ??= synthFor(audio, meter)
	synth.warm(song)
	take.reset()
	recent.length = 0
	$('notes').textContent = ''
	inspector.notes()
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
	preview?.stop(0.005)
	if (!clock.playing) return
	crossings(clock.now())
	stoppedAt = clock.elapsed()
	clock.playing = false
	clearInterval(timer)
	band.session.stop(0.005)
	synth.cut()
	pending.length = 0
	$('level').value = 0
	inspector.tick(stoppedAt, 0)
	$('transport').textContent = '▶ Play'
}
const toggle = () => (clock.playing ? stop() : start())
$('transport').onclick = toggle
document.addEventListener('keydown', (e) => {
	if (!e.repeat && !inspector.picking()) pageKeydown(e, toggle)
})
window.addEventListener('pagehide', (e) => {
	stop()
	if (!e.persisted) {
		cancelAnimationFrame(frame)
		audio.close()
	}
})

// Swarm can find a crossing a whole step early. Bind its sound close to
// the strike, then show that exact event when the clock reaches it.
function crossings(now) {
	for (const n of pending) {
		if (n.time > now + 0.035) break
		if (n.event || n.time < now - 0.02) continue
		n.inst = live[sound].inst
		n.event = { v: song.voices.length + sound, t: n.time - clock.startTime, m: [n.midi], vel: n.velocity, d: n.duration }
		band.session.play(n.event, n.time)
	}
	while (pending.length && pending[0].time <= now) {
		const n = pending.shift()
		if (n.event) showNote(n)
	}
}
function showNote(note) {
	take.add(note)
	recent.unshift(note)
	recent.length = Math.min(historySize, recent.length)
	inspector.notes()
	const el = document.createElement('button')
	el.textContent = note.pitch
	const wire = document.createElement('small')
	wire.textContent = `W${note.wire + 1}`
	el.append(wire)
	el.title = `Fly ${note.fly + 1} · Wire ${note.wire + 1} · ${note.inst}`
	el.onclick = () => inspector.go('Note', note)
	$('notes').prepend(el)
	if ($('notes').childElementCount > historySize) $('notes').lastElementChild.remove()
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
let lastTick = -1
function paint() {
	crossings(clock.now())
	take.draw(clock.elapsed(), muted)
	if (!canvas.hidden) drawSurface(clock.now())
	const beat = Math.floor(clock.pos() / groove.steps)
	const pos = `${1 + Math.floor(beat / groove.beats)}.${1 + (beat % groove.beats)}`
	const changed = $('position').textContent !== pos
	if (changed) $('position').textContent = pos
	if (clock.playing) {
		meter.getFloatTimeDomainData(samples)
		let peak = 0
		for (const n of samples) peak = Math.max(peak, Math.abs(n))
		$('level').value = peak
	}
	const elapsed = clock.elapsed()
	const tick = Math.floor(elapsed * 10)
	if (changed || tick !== lastTick) {
		inspector.tick(elapsed, $('level').value)
		lastTick = tick
	}
	frame = requestAnimationFrame(paint)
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
	const before = state.wires.slice()
	const flies = state.flies?.length ?? params.count
	point(e, 'up')
	pointer = null
	const after = state.flies?.length ?? params.count
	if (after !== flies) inspector.gesture(after > flies ? 'Released a fly' : 'Caught a fly', `${after} flies`)
	else if (before.length > state.wires.length)
		inspector.gesture('Cut a wire', `W${1 + before.findIndex((line) => !state.wires.includes(line))}`)
	else if (before.at(-1) !== state.wires.at(-1)) inspector.gesture('Drew a wire', `W${state.wires.length}`)
}
canvas.onlostpointercapture = (e) => {
	if (pointer !== e.pointerId) return
	surface.pointer({ type: 'cancel', alt: true })
	pointer = null
}
$('clear').onclick = () => {
	const count = state.wires.length
	state.wires.length = 0
	inspector.gesture('Cleared wires', `${count} removed`)
}

// A flip only changes what is visible. Neither view owns the transport.
for (const button of $('views').children) {
	button.onclick = () => {
		for (const choice of $('views').children) {
			choice.setAttribute('aria-pressed', String(button === choice))
			for (const id of choice.getAttribute('aria-controls').split(' ')) $(id).hidden = button !== choice
		}
	}
}
paint()
