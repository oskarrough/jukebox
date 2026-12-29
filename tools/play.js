import '@fontsource-variable/inter'
import '@fontsource/ia-writer-mono/400.css'
import '../src/App.css'
import '../src/ui/kit.css'
import '../src/ui/corners.css'
import './play.css'
import { clamp } from '../jam/src/instruments/lib/util.js'
import { INK_THEME, SEAT_COLORS } from '../jam/src/palette.js'
import { kit, ROOTS } from '../jam/src/instruments/lib/kit.js'
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi } from '../src/key.js'
import { pageKeydown } from '../src/ui/shortcuts.js'
import { compile, parse } from '../src/score.js'
import { AHEAD, cueAt, feed, synthFor } from '../src/player.js'
import score from '../music/midnight-octet.song?raw'
import { createSurfaces, drumLevels, drumRows, madeBy, stepsGesture } from './surfaces.js'
import { liveScore } from './take.js'
import { mountInspector } from './inspector.jsx'

const $ = (id) => document.getElementById(id)
const canvas = $('surface')
const g = canvas.getContext('2d')
const audio = new AudioContext()
const meter = audio.createAnalyser()
meter.connect(audio.destination)
const samples = new Float32Array(meter.fftSize)
const song = compile(score, 'groove')
const original = parse(score).song
const groove = song.loop.sections[0]
// Stable channel numbers keep old notes tied to their sound after a switch.
const sounds = parse(INSTRUMENTS.map(({ name }) => `voice your_${name} ${name}`).join('\n')).song.voices
const voices = [...song.voices, ...sounds]
const rows = drumRows.map(({ inst }) => sounds.find((v) => v.inst === inst))
let melody = sounds.find((v) => v.inst === 'vibes')
// Whatever surface and sound you play is one part with one fader, independent of Backing.
const parts = song.voices.map((voice) => ({ name: voice.name, voice, level: voice.vol, muted: false }))
const yourPart = { name: 'Your part', level: melody.vol, muted: false }
parts.push(yourPart)
const muted = new Set()
let backing = true
const key = kit(audio).key
key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === song.key.pc)
key.scale = song.key.minor ? 'minor pent' : 'major pent'
$('title').textContent = song.title
$('tempo').textContent = `${song.key.name} · ${groove.tempo} bpm`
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
const surfaces = createSurfaces({
	audio,
	clock,
	theme: INK_THEME,
	color: SEAT_COLORS[4],
	swing: original.swing,
	playNote(note) {
		if (note.surface === 'swarm') note.line = swarm.surface.state.wires[note.wire]
		pending.push(note)
	},
	previewHit(row, vel) {
		if (clock.playing) band.session.play({ v: voices.indexOf(rows[row]), vel }, clock.now() + 0.005)
		else audition(rows[row], vel)
	},
})
const { swarm, steps, drums } = surfaces
let active = swarm

function audition(voice, vel = 0.6) {
	audio.resume()
	synth ??= synthFor(audio, meter)
	preview?.stop(0.005)
	preview = synth.session({ voices: [voice], reverb: song.reverb })
	preview.play({ v: 0, m: [recent[0]?.midi ?? ROOTS[key.root] + 12], d: swarm.params.decay, vel }, audio.currentTime + 0.01)
}

const inspector = mountInspector($('inspector'), {
	song,
	original,
	sounds,
	soundButton: $('sounds'),
	rows,
	initial: melody,
	key,
	clock,
	surfaces,
	select,
	degree: kit(audio).degree,
	parts,
	recent,
	choose(voice, row) {
		if (voice.drum) rows[row] = voice
		else melody = voice
	},
	audition,
	mixState: () => ({ backing, channels: parts.map(({ level, muted }) => ({ level, muted })) }),
	adjust(part, changes) {
		Object.assign(part, changes)
		mix()
	},
})

const take = liveScore(song, voices, rows, $('roll'), $('bars'), inspector.go)

// One monotonically increasing step, even at the seam. Never replay a hidden tab's backlog.
function schedule() {
	const now = audio.currentTime
	next = Math.max(next, Math.floor((now - clock.startTime) / clock.stepDur))
	// Queue the downbeat before rendering the backing: a cold start can outlast the first timer tick.
	while (next === 0 || clock.startTime + next * clock.stepDur < now + 0.06) {
		active.surface.step(next % clock.steps, clock.startTime + next * clock.stepDur, clock.stepDur)
		next++
	}
	pending.sort((a, b) => a.time - b.time)
	// Drain here too: animation frames pause in background tabs.
	crossings(now)
	feed(band, now + AHEAD, now)
}
function mix() {
	muted.clear()
	voices.forEach((v, i) => {
		const part = parts[i] ?? yourPart
		const off = part.muted || (part !== yourPart && !backing)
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

// A surface can find a note a whole step early. Bind its sound close to
// the strike, then show that exact event when the clock reaches it.
function crossings(now) {
	for (const n of pending) {
		if (n.time > Math.max(clock.startTime, now + 0.035)) break
		if (n.event || n.time < now - 0.02) continue
		const voice = n.surface === 'drums' ? rows[n.row] : melody
		n.inst = voice.inst
		n.label = voice.drum ? voice.inst : fromMidi(n.midi)
		n.event = { v: voices.indexOf(voice), t: n.time - clock.startTime, vel: n.velocity, d: n.duration }
		if (!voice.drum) n.event.m = [n.midi]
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
	el.textContent = note.label
	const from = document.createElement('small')
	from.textContent = madeBy(note).short
	el.append(from)
	el.title = `${madeBy(note).full} · ${note.inst}`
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
	active.surface.frame(g, w, h, clock, 'sheet')
	if (active === drums) {
		g.fillStyle = SEAT_COLORS[5]
		g.fillRect((clock.pos() / clock.steps) * w, 0, 1.5, h)
		g.font = 'bold 12px monospace'
		g.fillStyle = INK_THEME.fg
		rows.forEach((v, r) => g.fillText(v.inst, w / clock.steps + 24, ((2 - r) * h) / 3 + 16))
		return
	}
	if (active !== swarm) return
	g.fillStyle = INK_THEME.fg
	g.font = 'bold 12px monospace'
	swarm.surface.state.wires.forEach((line, i) => {
		const hit = recent.find((n) => n.line === line && now - n.time < 0.45)
		const text = `W${i + 1}${hit ? ' · ' + hit.label : ''}`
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

const GUIDE = {
	swarm: {
		title: 'Drag to draw. Tap a wire to cut it, a fly to catch it or empty space to release one.',
		help: 'Drag to draw a wire, tap one to cut it. Tap empty space to release a fly, tap a fly to catch it.',
		clear: ['Clear wires', 'Remove all wires. The flies keep their paths.'],
	},
	drums: {
		title: 'Tap to add or remove a hit. Press Inspect first to look inside.',
		help: 'Tap for a hit. Higher hits harder. Drag to paint, Shift-drag to erase.',
		clear: ['Clear hits', 'Remove every hit from Drums.'],
	},
	steps: {
		title: 'Tap a step for a note. To look at a step without changing it, press Inspect first.',
		help: 'Tap or drag to draw notes. Hold one for loudness, pull its knob for length.',
		clear: ['Clear notes', 'Remove every note from Steps.'],
	},
}
let erase = false
function guide() {
	const { title, help, clear } = GUIDE[active.id]
	const fog = active === steps && steps.surface.ink === 'fog'
	const rub = active === steps && erase
	canvas.title = title
	canvas.setAttribute('aria-label', `${active.name}. ${help}`)
	$('help').textContent = fog
		? rub
			? 'Rub a note to thin its fog.'
			: 'Rub a note to fog it. Thicker fog, fewer plays.'
		: rub
			? 'Tap or drag over notes to rub them out.'
			: help
	$('fog').setAttribute('aria-pressed', String(fog))
	$('erase').setAttribute('aria-pressed', String(rub))
	$('stepTools').hidden = active !== steps
	;[$('clear').textContent, $('clear').title] = clear
	for (const button of $('surfaces').children) button.setAttribute('aria-pressed', String(button.dataset.surface === active.id))
}
$('fog').onclick = () => {
	steps.surface.ink = steps.surface.ink === 'fog' ? 'pluck' : 'fog'
	guide()
}
$('erase').onclick = () => {
	erase = !erase
	guide()
}
// The clock and notes already on their way carry on; the new surface takes over from the next step.
function select(id) {
	if (id === active.id) return
	letGo()
	active = surfaces[id]
	guide()
	inspector.surface(id)
}
for (const button of $('surfaces').children) button.onclick = () => select(button.dataset.surface)

// What the drawing was when the press began, to say what the gesture did.
function drawing() {
	if (active === drums) return drumLevels(drums.surface.state)
	if (active === steps) return { s: structuredClone(steps.surface.state.s), swing: steps.params.swing }
	return { wires: swarm.surface.state.wires.slice(), flies: swarm.surface.state.flies?.length ?? swarm.params.count }
}
function report(before) {
	const after = drawing()
	if (active === drums) {
		after.forEach((levels, row) => {
			const changed = levels.filter((level, i) => level !== before[row][i])
			if (!changed.length) return
			inspector.gesture(changed[0] ? 'Painted hits' : 'Erased hits', `${drumRows[row].name} row · ${changed.length} changed`)
		})
	} else if (active === steps) {
		const did = stepsGesture(before.s, after.s)
		if (did) inspector.gesture(did.action, did.detail)
		else if (before.swing !== after.swing) inspector.gesture('Changed the swing', `${Math.round(after.swing * 100)}%`)
	} else if (after.flies !== before.flies)
		inspector.gesture(after.flies > before.flies ? 'Released a fly' : 'Caught a fly', `${after.flies} flies`)
	else if (before.wires.length > after.wires.length)
		inspector.gesture('Cut a wire', `W${1 + before.wires.findIndex((line) => !after.wires.includes(line))}`)
	else if (before.wires.at(-1) !== after.wires.at(-1)) inspector.gesture('Drew a wire', `W${after.wires.length}`)
}
let press = null
function point(e, type) {
	const box = canvas.getBoundingClientRect()
	active.surface.pointer({
		type,
		x: clamp((e.clientX - box.left) / box.width, 0, 1),
		y: clamp((e.clientY - box.top) / box.height, 0, 1),
		shape: 'sheet',
		alt: press.alt,
	})
}
canvas.onpointerdown = (e) => {
	if (press || e.button !== 0) return
	press = { id: e.pointerId, alt: e.shiftKey || (erase && active === steps), before: drawing() }
	canvas.setPointerCapture(e.pointerId)
	point(e, 'down')
}
canvas.onpointermove = (e) => {
	if (press?.id === e.pointerId) point(e, 'move')
}
canvas.onpointerup = (e) => {
	if (press?.id !== e.pointerId) return
	point(e, 'move')
	point(e, 'up')
	const { before } = press
	press = null
	report(before)
}
function letGo() {
	if (!press) return
	const { before } = press
	press = null
	active.surface.pointer({ type: 'cancel', alt: true })
	report(before)
}
canvas.onlostpointercapture = (e) => {
	if (press?.id === e.pointerId) letGo()
}
$('clear').onclick = () => {
	const { state } = active.surface
	const count = active === swarm ? state.wires.length : (active === steps ? state.s : drumLevels(state).flat()).filter(Boolean).length
	if (active === swarm) state.wires.length = 0
	else active.surface.clear()
	const what = active === swarm ? 'wires' : active === steps ? 'notes' : 'hits'
	inspector.gesture(`Cleared ${what}`, `${count} removed`)
}
guide()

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
