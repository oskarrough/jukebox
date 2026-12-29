// The surface you play on, under the roll: Jam's Swarm, Steps, Drums and Strum over the song that's open,
// on its clock and through its synth. The page owns Play, the song and its mix; this plays along.
import { flush } from 'solid-js'
import { clamp } from '../jam/src/instruments/lib/util.js'
import { INK_THEME, SEAT_COLORS } from '../jam/src/palette.js'
import { kit, ROOTS } from '../jam/src/instruments/lib/kit.js'
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi, prefersFlats } from '../src/key.js'
import { parse } from '../src/score.js'
import { end } from '../src/player.js'
import { backings, loadBacking, placeAt, playDry, WHOLE, whyNotLoaded } from './backings.js'
import { strumStrings } from './strum.js'
import { createStrumSound } from './strum-sound.js'
import { createSurfaces, drumLevels, drumRows, madeBy, stepsGesture, strumsOf } from './surfaces.js'
import { mountInspector } from './inspector.jsx'
import { createTake, yours as roll } from './take.js'

const QUIET = { events: [], sections: [], dur: 0 }

// `root` is the pane's markup (src/ui/Surface.jsx); `jb` is the page's state.
export function mountSurface(root, jb) {
	const $ = (id) => root.querySelector(`#${id}`)
	const canvas = $('surface')
	const g = canvas.getContext('2d')
	const { context: audio, synth, meter } = jb.audio()
	const samples = new Float32Array(meter.fftSize)
	// Stable channel numbers keep old notes tied to their sound after a switch.
	const sounds = parse(INSTRUMENTS.map(({ name }) => `voice your_${name} ${name}`).join('\n')).song.voices
	const rows = drumRows.map(({ inst }) => sounds.find((v) => v.inst === inst))
	let melody = sounds.find((v) => v.inst === 'vibes')
	let guitar = sounds.find((v) => v.inst === 'guitar') // Strum's sound
	const strumSound = createStrumSound(audio)
	// Whatever surface and sound you play is one part with one fader, apart from the song's own.
	const yourPart = { name: 'Your part', level: melody.vol, muted: false }
	const key = kit(audio).key
	// The song you play over: the whole of it, or the one pattern the page loops, as its text stands now,
	// drafts and all. Beside it what you last played over each, and why you can't play over it, if so.
	const played = new Map()
	const take = createTake()
	const mixed = new Map()
	let on = null
	function load() {
		const [name, passage, text] = [jb.name(), jb.only() ?? WHOLE, jb.text()]
		if (on?.name === name && on.passage === passage && on.text === text) return false
		let loaded = loadBacking(text, passage)
		const why = whyNotLoaded(loaded, passage)
		// A song with nothing written yet: there is still a key and a clock to show, from any song that has them.
		if (!loaded.sections.length)
			loaded = loadBacking(
				Object.values(jb.texts()).find((t) => loadBacking(t, WHOLE).sections.length),
				WHOLE,
			)
		const same = on?.name === name && on.passage === passage
		// A score with a slip in it plays as it last did.
		if (same && loaded.song.errors.length) {
			on.text = text
			return false
		}
		const id = `${name}/${passage}`
		// A take belongs to what it was played over.
		if (!same) take.reset()
		if (!played.has(id)) played.set(id, [])
		const { song } = loaded
		// A voice stays the same part while the score around it is edited or one pattern loops.
		const parts = song.voices.map((voice) => {
			const part = mixed.get(`${name}/${voice.name}`) ?? { name: voice.name }
			mixed.set(`${name}/${voice.name}`, part)
			return Object.assign(part, { voice })
		})
		on = { ...loaded, name, passage, text, why, voices: [...song.voices, ...sounds], parts: [...parts, yourPart], recent: played.get(id) }
		on.stoppedAt = Math.max(0, jb.elapsed())
		on.strings = why ? () => null : strumStrings(loaded.sections, loaded.loopAt)
		return true
	}
	load()
	// What the page is playing, as last seen; `hand` is your part's own session, which outlasts it.
	let band = null
	let hand = null
	let frame
	let next = 0
	const historySize = 6
	const pending = []
	const clock = {
		// A drawing's four bars. A longer backing plays them again; its tempo sets the rest.
		steps: 64,
		bpm: 120,
		stepDur: 0.125,
		startTime: 0,
		playing: false,
		now: () => audio.currentTime,
		elapsed: () => Math.max(0, jb.elapsed()),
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
			if (clock.playing) yours().play({ v: sounds.indexOf(rows[row]), vel }, clock.now() + 0.005)
			else audition(rows[row], vel)
		},
		strings: (step) => on.strings(step),
		// Heard under your hand, never part of the take.
		previewNote(note) {
			playString(note, { v: sounds.indexOf(guitar), m: [note.midi], vel: note.velocity, d: note.duration }, audio.currentTime + 0.005)
		},
	})
	const { swarm, steps, drums, strum } = surfaces
	let active = swarm

	// The clock and the surfaces' notes follow the song.
	function tune() {
		const { song, sections } = on
		if (on.why) return
		const { tempo, barDur, beats, steps } = sections[0]
		clock.bpm = tempo
		clock.stepDur = barDur / (beats * steps)
		key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === song.key.pc)
		key.scale = song.key.minor ? 'minor pent' : 'major pent'
	}
	// The song, the pattern looped or the score changed: the clock and everything that names the song follow.
	function follow() {
		const was = on
		if (!load()) return
		strumSound.stop()
		tune()
		// Steps leans with the song, unless you've swung it yourself.
		const { params, specs } = steps
		if (params.swing === Math.min(was.swing, specs.swing.max)) params.swing = Math.min(on.swing, specs.swing.max)
		if (was.name !== on.name) inspector.songs(backings(jb.texts()))
		show()
		inspector.backing(on)
		inspector.notes(on.recent)
		onRoll()
		mix()
		guide()
		warm()
	}
	// Your take as the roll shows it, in either view.
	function onRoll() {
		take.show(on.song.voices.length, clock.playing)
	}
	roll.pick = (note) => inspector.go(note.surface === 'strum' ? 'Strum' : 'Note', note.head ?? note)
	// Song or pattern, from the inspector: the page opens it.
	function choose(name, passage) {
		if (name !== jb.name()) jb.pick(name)
		jb.loop(passage === WHOLE ? null : passage)
	}
	function show() {
		$('notes').replaceChildren(...on.recent.slice(0, historySize).map(chip))
	}

	// Your part's session: every sound you can choose, through the song's reverb, at full level from the
	// first note. It stays while the page stops, seeks and takes edits, so nothing you play is cut.
	function yours() {
		audio.resume()
		const { reverb } = on.song
		if (hand?.reverb !== reverb) {
			if (hand) end(hand, audio, 0.005)
			hand = playDry(synth, audio, { voices: sounds, reverb, intro: QUIET, loop: QUIET }, audio.currentTime)
			hand.reverb = reverb
			level()
		}
		return hand.session
	}
	function level() {
		for (const { input, def } of hand?.session.ch ?? [])
			input.gain.setTargetAtTime(yourPart.muted ? 0 : yourPart.level * def.level, audio.currentTime, 0.01)
	}
	// Every Strum string sounds through here, scheduled or under your hand. `note` is Strum's own, with its
	// string; `event` is the same for the synth.
	function playString(note, event, at) {
		const session = yours()
		const { v, input } = session.ch[event.v]
		if (v.inst !== 'guitar') return session.play(event, at)
		strumSound.pluck(input, note, at)
	}
	// The guitar renders in the background, so every pitch the song can ask for is ready before a swipe.
	function warm() {
		if (active !== strum || guitar.inst !== 'guitar' || on.why) return
		strumSound.warm([...new Set(on.sections.flatMap((s) => s.chords.flatMap((c) => on.strings(s.step + c.step).midi)))])
	}
	function audition(voice, vel = 0.6) {
		yours().play(
			{ v: sounds.indexOf(voice), m: [on.recent[0]?.midi ?? ROOTS[key.root] + 12], d: swarm.params.decay, vel },
			audio.currentTime + 0.01,
		)
	}

	const inspector = mountInspector($('inspector'), {
		on,
		songs: backings(jb.texts()),
		score: () => jb.setView('score'),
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
		mixState: () => ({
			backing: jb.backing(),
			channels: on.parts.map((part) =>
				part === yourPart
					? { level: part.level, muted: part.muted }
					: { level: jb.levelOf(part.name) ?? part.voice.vol, muted: jb.isMuted(part.name) },
			),
		}),
		// The song's own parts are the page's to mix: a fader here is for now, never written into the score.
		adjust(part, changes) {
			if (part === yourPart) Object.assign(part, changes)
			else {
				if ('level' in changes) jb.setLevel(part.name, changes.level)
				if ('muted' in changes && changes.muted !== jb.isMuted(part.name)) jb.toggleVoice(part.name)
				// The page's state reads stale until then.
				flush()
			}
			mix()
		},
	})

	show()

	// The page's transport, as it starts, stops and jumps. Its clock is the only one: `start` is when the
	// song began on the audio clock, wherever in it you pressed Play.
	function sync() {
		follow()
		const now = jb.transport()
		if (now === band) return
		const was = band
		band = now
		clock.playing = !!now
		if (!now) {
			crossings(clock.now())
			strumSound.stop()
			pending.length = 0
			$('level').value = 0
			onRoll()
			inspector.tick(clock.elapsed(), 0)
			return
		}
		// An edit swaps in the new score on the same clock; anything else is a new place in the song.
		if (was && Math.abs(now.start - clock.startTime) < 1e-4) return
		clock.startTime = now.start
		next = Math.max(0, Math.ceil((audio.currentTime - now.start) / clock.stepDur - 1e-6))
		pending.length = 0
		strumSound.stop()
		if (was) return
		// Each Play is a new take.
		on.recent.length = 0
		take.reset()
		onRoll()
		show()
		inspector.notes(on.recent)
		if (!on.why) yours()
	}
	// One monotonically increasing step, even at the seam. Never replay a hidden tab's backlog.
	function schedule() {
		sync()
		if (!band || on.why) return
		const now = audio.currentTime
		next = Math.max(next, Math.floor((now - clock.startTime) / clock.stepDur))
		while (clock.startTime + next * clock.stepDur < now + 0.06) {
			active.surface.step(next % clock.steps, clock.startTime + next * clock.stepDur, clock.stepDur)
			next++
		}
		pending.sort((a, b) => a.time - b.time)
		// Drain here too: animation frames pause in background tabs.
		crossings(now)
		// What the music has come round to again makes way.
		const at = clock.elapsed()
		if (!take.trim(at, on.song)) return
		const { song, recent } = on
		recent.splice(0, recent.length, ...recent.filter((n) => n.event.t < song.intro.dur || n.event.t > at - song.loop.dur))
		inspector.notes(recent)
		onRoll()
	}
	function mix() {
		level()
		inspector.mix()
	}
	const timer = setInterval(schedule, 25)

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
			// The roll counts your sounds after the song's voices; your session has only yours.
			const played = { ...n.event, v: sounds.indexOf(voice) }
			if (n.surface === 'strum') playString(n, played, n.time)
			else yours().play(played, n.time)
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
		el.ariaDescription = `${strummed ? `Strum at step ${note.step + 1}` : madeBy(note).full} · ${note.inst}`
		el.onclick = () => (strummed ? inspector.go('Strum', note) : inspector.go('Note', note))
		return el
	}
	function showNote(note) {
		const { recent } = on
		take.add(note, on.voices[note.event.v])
		onRoll()
		if (note.surface === 'strum') {
			const same = recent.find((n) => n.surface === 'strum' && n.slot === note.slot && n.steel === note.steel && note.time - n.time < 0.1)
			if (same) {
				note.head = same
				same.strings.push(note)
				return inspector.notes(recent)
			}
			note.strings = [note]
		}
		recent.unshift(note)
		recent.length = Math.min(400, recent.length)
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
		frame = requestAnimationFrame(paint)
		sync()
		// Under the score there is nothing to draw, and the song plays on.
		if (!canvas.clientWidth) return
		crossings(clock.now())
		drawSurface(clock.now())
		const elapsed = clock.elapsed()
		let pos = ''
		if (!on.why) {
			const { section, at } = placeAt(on, elapsed)
			const beat = Math.floor((at / section.barDur) * section.beats)
			pos = `${1 + Math.floor(beat / section.beats)}.${1 + (beat % section.beats)}`
		}
		const changed = $('position').textContent !== pos
		if (changed) $('position').textContent = pos
		if (clock.playing) {
			meter.getFloatTimeDomainData(samples)
			let peak = 0
			for (const n of samples) peak = Math.max(peak, Math.abs(n))
			$('level').value = peak
		}
		const tick = Math.floor(elapsed * 10)
		if (changed || tick !== lastTick) {
			inspector.tick(elapsed, $('level').value)
			// The page mutes voices too.
			inspector.mix()
			lastTick = tick
		}
	}

	const GUIDE = {
		swarm: {
			help: 'Drag to draw a wire, tap one to cut it. Tap empty space to release a fly, tap a fly to catch it.',
			clear: ['Clear wires', 'Remove all wires. The flies keep their paths.'],
		},
		drums: {
			help: 'Tap for a hit. Higher hits harder. Drag to paint, Shift-drag to erase.',
			clear: ['Clear hits', 'Remove every hit from Drums.'],
		},
		steps: {
			help: 'Tap or drag to draw notes. Hold one for loudness, pull its knob for length.',
			clear: ['Clear notes', 'Remove every note from Steps.'],
		},
		strum: {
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
		const { help, clear } = GUIDE[active.id]
		const what = on.passage === WHOLE ? 'song' : 'pattern'
		const fog = active === steps && steps.surface.ink === 'fog'
		const rub = active === steps && erase
		const untuned = active === strum && !on.sections.some((s) => s.chords.length)
		// Drawings are four bars of sixteen steps in the song's key.
		const unfit = on.why && `Your drawings can’t play over this ${what}: ${on.why}.`
		const rubbing = active === strum && erase
		canvas.setAttribute('aria-label', `${active.name}. ${help}`)
		$('help').textContent = unfit
			? unfit
			: untuned
				? `This ${what} has no chords written, so the strings stay quiet.`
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
		;[$('clear').textContent, $('clear').ariaDescription] = clear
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

	paint()
	return () => {
		clearInterval(timer)
		cancelAnimationFrame(frame)
		strumSound.dispose()
		roll.take = roll.pick = null
		if (hand) end(hand, audio, 0.005)
	}
}
