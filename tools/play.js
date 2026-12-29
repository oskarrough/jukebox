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
import { fromMidi, prefersFlats } from '../src/key.js'
import { pageKeydown } from '../src/ui/shortcuts.js'
import { parse } from '../src/score.js'
import { AHEAD, end, feed, synthFor } from '../src/player.js'
import { SONGS } from '../src/songs.js'
import { backings, loadBacking, placeAt, playDry, WHOLE } from './backings.js'
import { strumStrings } from './strum.js'
import { createStrumSound } from './strum-sound.js'
import { createSurfaces, drumLevels, drumRows, madeBy, stepsGesture, strumsOf } from './surfaces.js'
import { liveScore } from './take.js'
import { mountInspector } from './inspector.jsx'

const $ = (id) => document.getElementById(id)
const canvas = $('surface')
const g = canvas.getContext('2d')
const audio = new AudioContext()
const meter = audio.createAnalyser()
meter.connect(audio.destination)
const samples = new Float32Array(meter.fftSize)
// Stable channel numbers keep old notes tied to their sound after a switch.
const sounds = parse(INSTRUMENTS.map(({ name }) => `voice your_${name} ${name}`).join('\n')).song.voices
const rows = drumRows.map(({ inst }) => sounds.find((v) => v.inst === inst))
let melody = sounds.find((v) => v.inst === 'vibes')
let guitar = sounds.find((v) => v.inst === 'guitar') // Strum's sound
const strumSound = createStrumSound(audio)
// Whatever surface and sound you play is one part with one fader, independent of Backing.
const yourPart = { name: 'Your part', level: melody.vol, muted: false }
const muted = new Set()
let backing = true
const key = kit(audio).key
// A song saved or added in Jukebox must not reload this page and lose your drawings. The list follows
// it; a passage you've already opened keeps the score you played over until you reload.
let texts = SONGS
import.meta.hot?.accept('../src/songs.js', (module) => {
	if (!module) return
	texts = module.SONGS
	inspector.songs(backings(texts))
})
// A backing is a whole song or one passage of it, with everything that belongs to it: its mix, and the last take
// played over it. Going back to one finds both as you left them.
const opened = new Map()
function open(name, passage) {
	const id = `${name}/${passage}`
	if (opened.has(id)) return opened.get(id)
	const loaded = loadBacking(texts[name], passage)
	const { song } = loaded
	const voices = [...song.voices, ...sounds]
	const parts = song.voices.map((voice) => ({ name: voice.name, voice, level: voice.vol, muted: false }))
	const it = { ...loaded, name, passage, voices, parts: [...parts, yourPart], recent: [], stoppedAt: 0 }
	it.strings = strumStrings(loaded.sections, loaded.loopAt)
	it.take = liveScore(it, rows, $('roll'), (...args) => inspector.go(...args))
	opened.set(id, it)
	return it
}
let on = open('midnight-octet', 'groove')
let synth, band, timer, frame, preview
let next = 0
const historySize = 6
const pending = []
const clock = {
	// A drawing's four bars. A longer backing plays them again; its tempo sets the rest.
	steps: 64,
	bpm: 0,
	stepDur: 0,
	startTime: 0,
	playing: false,
	now: () => audio.currentTime,
	elapsed: () => (clock.playing ? Math.max(0, audio.currentTime - clock.startTime) : on.stoppedAt),
	pos: () => (clock.elapsed() / clock.stepDur) % clock.steps,
}
tune()
const surfaces = createSurfaces({
	audio,
	clock,
	theme: INK_THEME,
	color: SEAT_COLORS[4],
	swing: on.swing,
	playNote(note) {
		if (note.surface === 'swarm') note.line = swarm.surface.state.wires[note.wire]
		pending.push(note)
	},
	previewHit(row, vel) {
		if (clock.playing) band.session.play({ v: on.voices.indexOf(rows[row]), vel }, clock.now() + 0.005)
		else audition(rows[row], vel)
	},
	strings: (step) => on.strings(step),
	// Heard under your hand, never part of the take.
	previewNote(note) {
		const session = clock.playing ? band.session : sketch(guitar)
		const v = clock.playing ? on.voices.indexOf(guitar) : 0
		playString(session, note, { v, m: [note.midi], vel: note.velocity, d: note.duration }, audio.currentTime + 0.005)
	},
})
const { swarm, steps, drums, strum } = surfaces
let active = swarm

// The clock and the surfaces' notes follow the song.
function tune() {
	const { song, sections } = on
	const { tempo, barDur, beats, steps } = sections[0]
	clock.bpm = tempo
	clock.stepDur = barDur / (beats * steps)
	key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === song.key.pc)
	key.scale = song.key.minor ? 'minor pent' : 'major pent'
}
// Only while stopped: the clock never changes tempo under a take. Starts nothing and draws nothing.
function choose(name, passage) {
	if (clock.playing || (name === on.name && passage === on.passage)) return
	endPreview()
	strumSound.stop()
	const { swing } = on
	on = open(name, passage)
	tune()
	// Steps leans with the song, unless you've swung it yourself.
	const { params, specs } = steps
	if (params.swing === Math.min(swing, specs.swing.max)) params.swing = Math.min(on.swing, specs.swing.max)
	show()
	inspector.backing(on)
	inspector.notes(on.recent)
	mix()
	guide()
	warm()
}
// Everything on the page that names the song.
function show() {
	const { name, passage, song, sections, recent, take } = on
	$('title').textContent = song.title
	$('tempo').textContent = `${song.key.name} · ${sections[0].tempo} bpm`
	$('roll').setAttribute('aria-label', `${song.title} and your notes, read only`)
	$('full').textContent = song.title
	$('full').href = `/?song=${name}`
	$('notes').replaceChildren(...(recent.length ? recent.map(chip) : ['Play to hear your part']))
	$('lap').textContent = passage === WHOLE ? 'the whole song' : `last ${sections[0].bars} bars`
	take.show($('bars'))
}

function endPreview() {
	if (preview) end(preview, audio, 0.005)
	preview = null
}
// Every Strum string sounds through here, scheduled or under your hand. `note` is Strum's own, with its
// string; `event` is the same for the synth, and session.ch[event.v].input is its place in the mix.
function playString(session, note, event, at) {
	const { v, input, def } = session.ch[event.v]
	if (v.inst !== 'guitar') return session.play(event, at)
	// A session made for listening while stopped has no fader of its own.
	if (!clock.playing) input.gain.value = yourPart.muted ? 0 : yourPart.level * def.level
	strumSound.pluck(input, note, at)
}
// The guitar renders in the background, so every pitch the song can ask for is ready before a swipe.
function warm() {
	if (active !== strum || guitar.inst !== 'guitar') return
	strumSound.warm([...new Set(on.sections.flatMap((s) => s.chords.flatMap((c) => on.strings(s.step + c.step).midi)))])
}
// A session for hearing one sound while the clock is stopped. It stays, so a strum's strings ring together.
function sketch(voice) {
	audio.resume()
	synth ??= synthFor(audio, meter)
	if (preview?.voice !== voice) {
		endPreview()
		const quiet = { events: [], sections: [], dur: 0 }
		preview = playDry(synth, audio, { voices: [voice], reverb: on.song.reverb, intro: quiet, loop: quiet }, audio.currentTime)
		preview.voice = voice
	}
	return preview.session
}
function audition(voice, vel = 0.6) {
	endPreview()
	sketch(voice).play({ v: 0, m: [on.recent[0]?.midi ?? ROOTS[key.root] + 12], d: swarm.params.decay, vel }, audio.currentTime + 0.01)
}

const inspector = mountInspector($('inspector'), {
	on,
	songs: backings(texts),
	choose,
	sounds,
	soundButton: $('sounds'),
	rows,
	initial: melody,
	strumSound: guitar,
	clock,
	surfaces,
	select,
	degree: kit(audio).degree,
	yourPart,
	use(voice, row) {
		if (voice.drum) rows[row] = voice
		else if (active === strum) {
			strumSound.stop()
			guitar = voice
			warm()
		} else melody = voice
	},
	audition,
	mixState: () => ({ backing, channels: on.parts.map(({ level, muted }) => ({ level, muted })) }),
	adjust(part, changes) {
		Object.assign(part, changes)
		mix()
	},
})

show()
$('song').onclick = () => inspector.go('Song')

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
	on.voices.forEach((v, i) => {
		const part = on.parts[i] ?? yourPart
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
	const { song, voices, take, recent } = on
	endPreview()
	strumSound.stop()
	audio.resume()
	synth ??= synthFor(audio, meter)
	take.reset()
	recent.length = 0
	$('notes').textContent = ''
	inspector.notes(recent)
	next = 0
	clock.startTime = audio.currentTime + 0.1
	band = playDry(synth, audio, { ...song, voices }, clock.startTime)
	clock.playing = true
	inspector.playing(true)
	mix()
	schedule()
	timer = setInterval(schedule, 25)
	$('transport').textContent = '■ Stop'
}
function stop() {
	endPreview()
	strumSound.stop()
	if (!clock.playing) return
	crossings(clock.now())
	on.stoppedAt = clock.elapsed()
	clock.playing = false
	inspector.playing(false)
	clearInterval(timer)
	end(band, audio, 0.005)
	synth.cut()
	pending.length = 0
	$('level').value = 0
	inspector.tick(on.stoppedAt, 0)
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
		strumSound.dispose()
		audio.close()
	}
})

// A surface can find a note a whole step early. Bind its sound close to
// the strike, then show that exact event when the clock reaches it.
function crossings(now) {
	for (const n of pending) {
		if (n.time > Math.max(clock.startTime, now + 0.035)) break
		if (n.event || n.time < now - 0.02) continue
		const voice = n.surface === 'drums' ? rows[n.row] : n.surface === 'strum' ? guitar : melody
		n.inst = voice.inst
		n.label = voice.drum ? voice.inst : fromMidi(n.midi, prefersFlats(on.song.key))
		n.event = { v: on.voices.indexOf(voice), t: n.time - clock.startTime, vel: n.velocity, d: n.duration }
		if (!voice.drum) n.event.m = [n.midi]
		if (n.surface === 'strum') playString(band.session, n, n.event, n.time)
		else band.session.play(n.event, n.time)
	}
	while (pending.length && pending[0].time <= now) {
		const n = pending.shift()
		if (n.event) showNote(n)
	}
}
// A strum is one thing in the readout, named by its chord; its strings are looked up inside.
function chip(note) {
	const el = document.createElement('button')
	const strummed = note.surface === 'strum'
	el.textContent = strummed ? note.chord : note.label
	const from = document.createElement('small')
	from.textContent = madeBy(note).short
	el.append(from)
	el.title = `${strummed ? `Strum at step ${note.step + 1}` : madeBy(note).full} · ${note.inst}`
	el.onclick = () => (strummed ? inspector.go('Strum', note) : inspector.go('Note', note))
	return el
}
function showNote(note) {
	const { take, recent } = on
	take.add(note)
	if (note.surface === 'strum') {
		const same = recent.find((n) => n.surface === 'strum' && n.slot === note.slot && n.steel === note.steel && note.time - n.time < 0.1)
		if (same) {
			same.strings.push(note)
			return inspector.notes(recent)
		}
		note.strings = [note]
	}
	recent.unshift(note)
	recent.length = Math.min(historySize, recent.length)
	inspector.notes(recent)
	$('notes').prepend(chip(note))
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
	if (active === strum) return drawTuning(w, h)
	if (active !== swarm) return
	g.fillStyle = INK_THEME.fg
	g.font = 'bold 12px monospace'
	swarm.surface.state.wires.forEach((line, i) => {
		const hit = on.recent.find((n) => n.line === line && now - n.time < 0.45)
		const text = `W${i + 1}${hit ? ' · ' + hit.label : ''}`
		g.fillText(text, clamp(line[0] * w - 7, 4, w - g.measureText(text).width - 4), clamp(line[1] * h - 11, 14, h - 4))
	})
}
// Over Strum: the chords of the four bars you're in, the pitches its strings have now, and the playhead.
function drawTuning(w, h) {
	const at = Math.floor(clock.elapsed() / clock.stepDur)
	const from = at - (at % clock.steps)
	g.font = 'bold 12px monospace'
	g.fillStyle = INK_THEME.fg
	let last
	for (let s = 0; s < clock.steps; s++) {
		const chord = on.strings(from + s)?.chord ?? 'no chord'
		if (chord !== last) g.fillText(chord, (s / clock.steps) * w + 4, 13)
		last = chord
	}
	on.strings(at)?.midi.forEach((midi, j) => g.fillText(fromMidi(midi, prefersFlats(on.song.key)), 4, ((j + 0.5) / 6) * h - 5))
	g.fillStyle = SEAT_COLORS[5]
	g.fillRect((clock.pos() / clock.steps) * w, 0, 1.5, h)
}
let lastTick = -1
function paint() {
	crossings(clock.now())
	on.take.draw(clock.elapsed(), muted)
	if (!canvas.hidden) drawSurface(clock.now())
	const { section, at } = placeAt(on, clock.elapsed())
	const beat = Math.floor((at / section.barDur) * section.beats)
	const pos = `${1 + Math.floor(beat / section.beats)}.${1 + (beat % section.beats)}`
	const where = on.passage === WHOLE ? `Whole song · ${section.name}` : section.name
	const changed = $('position').textContent !== pos || $('passage').textContent !== where
	if (changed) {
		$('position').textContent = pos
		$('passage').textContent = where
	}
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
	strum: {
		title: 'Swipe down or up across the strings. Press Inspect first to look inside a strum.',
		help: 'Swipe across the strings where you want the strum, faster for louder. Shift-drag to erase.',
		clear: ['Clear strums', 'Remove every strum.'],
	},
}
let erase = false
// How many wires, notes or hits are on the surface in view.
function drawn() {
	const { state } = active.surface
	if (active === strum) return strumsOf(state.hits).length
	return active === swarm ? state.wires.length : (active === steps ? state.s : drumLevels(state).flat()).filter(Boolean).length
}
$('example').onclick = () => {
	active.example()
	guide()
	inspector.gesture('Added an example', active.name)
}
function guide() {
	const { title, help, clear } = GUIDE[active.id]
	const fog = active === steps && steps.surface.ink === 'fog'
	const rub = active === steps && erase
	const untuned = active === strum && !on.sections.some((s) => s.chords.length)
	const rubbing = active === strum && erase
	canvas.title = title
	canvas.setAttribute('aria-label', `${active.name}. ${help}`)
	$('help').textContent = untuned
		? `This ${on.passage === WHOLE ? 'song' : 'passage'} has no chords written down, so the strings stay quiet.`
		: rubbing
			? 'Drag over strings to rub them out.'
			: fog
				? rub
					? 'Rub a note to thin its fog.'
					: 'Rub a note to fog it. Thicker fog, fewer plays.'
				: rub
					? 'Tap or drag over notes to rub them out.'
					: help
	$('fog').setAttribute('aria-pressed', String(fog))
	$('erase').setAttribute('aria-pressed', String(rub || rubbing))
	$('stepTools').hidden = active !== steps && active !== strum
	$('fog').hidden = active !== steps
	$('example').hidden = drawn() > 0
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
	warm()
}
for (const button of $('surfaces').children) button.onclick = () => select(button.dataset.surface)

// What the drawing was when the press began, to say what the gesture did.
function drawing() {
	if (active === strum) return strum.surface.state.hits.map(String)
	if (active === drums) return drumLevels(drums.surface.state)
	if (active === steps) return { s: structuredClone(steps.surface.state.s), swing: steps.params.swing }
	return { wires: swarm.surface.state.wires.slice(), flies: swarm.surface.state.flies?.length ?? swarm.params.count }
}
function report(before) {
	guide()
	const after = drawing()
	if (active === strum) {
		const changed = after.filter((h) => !before.includes(h)).length + before.filter((h) => !after.includes(h)).length
		if (!changed) return
		inspector.gesture(after.length < before.length ? 'Erased strings' : 'Strummed', `${strumsOf(strum.surface.state.hits).length} drawn`)
	} else if (active === drums) {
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
	press = { id: e.pointerId, alt: e.shiftKey || (erase && (active === steps || active === strum)), before: drawing() }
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
	const count = drawn()
	if (active === strum) strumSound.stop()
	if (active === swarm) state.wires.length = 0
	else active.surface.clear()
	guide()
	const what = { swarm: 'wires', steps: 'notes', drums: 'hits', strum: 'strums' }[active.id]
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
