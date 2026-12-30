// Playing surfaces over the song that's open, on its clock and through its synth.
import { stepAt, tempoAt } from '../tempo.js'
import { createSignal, flush } from 'solid-js'
import { clamp, playhead } from '../surfaces/lib/util.js'
import { INK_THEME, SEAT_COLORS } from '../palette.js'
import { kit, ROOTS } from '../surfaces/lib/kit.js'
import { fromMidi, prefersFlats } from '../key.js'
import { drawingTime, loadBacking, placeAt, stepDrawing, WHOLE, whyNotLoaded } from './backings.js'
import { createClock, POLL_MS } from './clock.js'
import { createEars } from './ears.js'
import { cutContour, playContour } from '../track/contour.js'
import { bloomChord, channelOf, createTrack, rowPitch, sounds } from '../track/instrument.js'
import { createScribbleSound } from '../track/scribble-sound.js'
import { loadSample } from '../track/sample-sound.js'
import { createKeptPlayer } from '../keep/keep-play.js'
import { applySeatSnapshot, recover, seatSnapshot } from '../track/recovery.js'
import { createUndo } from '../undo.js'
import { onGrid } from './steps.js'
import { emptySeat, playRobot, readMotif, robotSeat } from './robot.js'
import { createStepInHand } from './step-in-hand.js'
import { createPalm } from '../strum/palm.js'
import { createHand } from '../strum/hand.js'
import { lowestOf, strumStrings } from '../strum/strum.js'
import { lengthName } from '../strum/string-length.js'
import { createStrumSound } from '../strum/strum-sound.js'
import { drumLevels, drumRows, madeBy, rowLayout, stepsGesture, strumsOf } from '../track/surfaces.js'
import { drawn, starting } from '../ui/ready.js'
import { FACEPLATE_TRACKS } from '../ui/surface-draft.js'
import { mountInspector } from '../inspector/inspector.jsx'
import { createTake, yours as roll } from '../track/take.js'

const QUIET = { events: [], sections: [], dur: 0 }

// `root` is the pane's markup (src/ui/surface.jsx); `jb` is the page's state. `onReady` gets what
// the shared keys need. Save moves the store to its new name, but a new pane takes over playback.
export function mountSurface(root, jb, onReady, store, loopjam = null) {
	const name = store.song
	let gone = false
	const here = () => !gone && (loopjam ? jb.loopjamId() === loopjam.id : jb.name() === name)
	if (!here()) return
	const $ = (id) => root.querySelector(`#${id}`)
	const canvas = $('surface')
	const g = canvas.getContext('2d')
	const { context: audio, playAlong, meter } = jb.audio()
	const samples = new Float32Array(meter.fftSize)
	const key = kit(audio).key
	// The song you play over: the whole of it, or the one pattern the page loops, as its text stands now,
	// drafts and all. Beside it what you last played over each, and why you can't play over it, if so.
	const played = new Map()
	const mixed = new Map()
	let on = null
	const currentPassage = () => (loopjam ? (jb.loopjamBacking()?.pattern ?? WHOLE) : (jb.only() ?? WHOLE))
	const take = createTake(() => here() && on.passage === currentPassage())
	function load() {
		const passage = currentPassage()
		const text = jb.text()
		const same = on?.passage === passage
		if (same && on.text === text) return false
		let loaded = loadBacking(text, passage)
		const why = whyNotLoaded(loaded, passage)
		// The inspector still needs a clock for a broken score. No other song supplies it.
		if (!loaded.sections.length) loaded = loadBacking('', WHOLE)
		// A score with a slip in it plays as it last did.
		if (same && loaded.song.errors.length) {
			on.text = text
			return false
		}
		// A take belongs to what it was played over.
		if (!same) take.reset()
		if (!played.has(passage)) played.set(passage, [])
		const { song } = loaded
		// A voice stays the same track while the score around it is edited or one pattern loops.
		const tracks = song.voices.map((voice) => {
			const track = mixed.get(voice.name) ?? { name: voice.name }
			mixed.set(voice.name, track)
			return Object.assign(track, { voice })
		})
		const time = why ? drawingTime({ tempo: 120, beats: 4, barDur: 2 }) : drawingTime(loaded.sections[0], loaded)
		on = { ...loaded, name, passage, text, why, time, tracks, recent: played.get(passage) }
		on.stoppedAt = Math.max(0, jb.elapsed())
		return true
	}
	load()
	let frame
	const historySize = 6
	const pending = []
	const clock = createClock(audio, on.time, jb.elapsed)
	tune()
	let setup = null
	// A track's colour is its ring's on the table, and stays its own when another track goes.
	function colorFor(i) {
		const used = (setup?.mine ?? []).map((track) => track.color)
		const own = SEAT_COLORS[i]
		return used.includes(own) ? SEAT_COLORS.find((color) => !used.includes(color)) : own
	}
	function newTrack(name, surface, i) {
		const color = colorFor(i)
		const track = createTrack(name, surface, {
			audio,
			clock,
			theme: INK_THEME,
			color,
			swing: on.swing,
			playNote(note) {
				if (on.why || !clock.fits(note.surface)) return
				// Contour's sound determines the rhythm itself. Bind it as the surface steps.
				if (note.surface === 'contour') {
					track.soundsUntil = note.time + note.duration
					playContour(note, on.song.key, clock.startTime, pending, play)
				} else pending.push(note)
			},
			holdNote(note, channel) {
				if (on.why || !clock.fits(note.surface) || silent(track) || track.active.id !== note.surface) return null
				return yours(track).hold(note, channel)
			},
			stopNote({ time }) {
				stopContour(track, time)
			},
			playFire(noise) {
				if (on.why || !clock.fits('embers')) return
				// Live throws land well after the finger lifts. Keep both halves cancellable until then.
				if (clock.playing && noise.kind !== 'gust') pending.push({ surface: 'embers', track, time: noise.time, ember: noise.ember, noise })
				else fire(track, noise)
			},
			strings: (step) => on.strings(step),
			lengthText: (at) => lengthName(at, beat(), 146.83),
			chord: (step) => bloomChord(on.strings(step), on.song.key),
			previewHit(row, velocity) {
				preview(track, { surface: 'drums', row, velocity, duration: clock.gridDur })
			},
			previewNote: (note) => preview(track, note),
		})
		track.color = color
		track.bars = null
		// What this track sounds like by itself, for its ring to show. Goes nowhere else.
		track.tap = audio.createGain()
		track.grains = createScribbleSound(audio)
		track.strings = createStrumSound(audio)
		return track
	}
	const beat = () => (clock.map ? 60 / tempoAtPlace(clock.elapsed()) : (clock.gridDur * clock.gridSteps) / (4 * clock.beats))
	function tempoAtPlace(time) {
		const { section, at } = placeAt(on, time)
		return tempoAt(section, at)
	}
	setup = recover(store, newTrack, on.song.game === 'demo' ? on.song.voices[0] : null)
	const { mine } = setup
	if (loopjam) {
		while (mine.length < FACEPLATE_TRACKS.length) setup.add()
	}
	let { editing } = setup
	const hasPalm = () => editing.active.id === 'strum' && editing.instrument.sound().inst === 'guitar'
	const palm = createPalm(canvas, hasPalm, (depth) => editing.strings.damp(depth))
	// `press` is the one swipe the surface itself follows; the hand takes the other fingers, and the wheel.
	let press = null
	const hand = createHand(canvas, palm, {
		enabled: hasPalm,
		press: () => press,
		begin,
		end,
		takeOver,
		now: () => audio.currentTime,
		strike({ string, force, time, stroke, along }, x) {
			// Rolling a wheel doesn't count as a press, so sound may still be waiting for one. Don't pile strokes up for it.
			if (audio.state === 'running') editing.active.surface.strike(string, force, x, time, { stroke, along })
		},
		knock(spot) {
			if (silent(editing)) return
			editing.strings.knock(yours(editing).ch[channelOf(editing.instrument.sound())].input, spot, editing.action)
		},
	})
	const colors = getComputedStyle(document.documentElement)
	const woodTheme = Object.fromEntries(
		Object.entries({
			wood: 'yellow-ochre',
			grain: 'burnt-sienna',
			ink: 'burnt-umber',
			nail: 'vermilion',
			hand: 'cobalt-blue',
			paper: 'snow-white',
		}).map(([part, name]) => [part, colors.getPropertyValue(`--c-${name}`).trim()]),
	)
	// Key these snapshots by id. Reads follow the current track immediately; a selection, a
	// control edit or a drag on the sheet tells Solid to read again. Audition is opt-in.
	const [revision, revise] = createSignal(0)
	const controlsChanged = () => revise((n) => n + 1)
	function controls() {
		revision()
		return editing.controls()
	}
	function setControl(id, value) {
		inspector.settle()
		if (!editing.setControl(id, value)) return false
		if (id === 'strum.length') {
			editing.strings.lengthen(value, beat())
			controlsChanged()
			return true
		}
		if (id === 'guitar.pick' || editing.active.id === 'scribble') warm(editing)
		// A sliding key changes this many times a second. Keep where it comes to rest.
		clearTimeout(resting)
		resting = setTimeout(rememberHere, 200)
		controlsChanged()
		inspector.drawing()
		return true
	}
	let resting = null
	function applyTrackSnapshot(track, data) {
		const prevSurface = track.active.id
		if (!applySeatSnapshot(track, data)) return false
		track.turn = null
		whoSits()
		if (prevSurface !== track.active.id || !audible(track)) {
			stopStrings(track)
			pauseDrawing(track)
		}
		warm(track)
		if (clock.playing && !on.why && !track.hand) yours(track)
		level(track)
		mix()
		table?.follow()
		controlsChanged()
		if (track === editing) {
			show()
			guide()
		}
		return true
	}
	const history = createUndo({
		snapshot: seatSnapshot,
		restore(track, data) {
			if (!applyTrackSnapshot(track, data)) return
			rememberHere()
		},
	})
	function undo() {
		if (loopjam && mine.indexOf(editing) !== loopjam.mySeat()) return false
		return history.undo(editing)
	}
	function redo() {
		if (loopjam && mine.indexOf(editing) !== loopjam.mySeat()) return false
		return history.redo(editing)
	}
	const onUndoKey = (e) => {
		if (jb.view() !== 'surface' || !(e.metaKey || e.ctrlKey) || e.altKey) return
		const el = document.activeElement
		if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
		const k = e.key.toLowerCase()
		if (k === 'z' && !e.shiftKey) {
			if (undo()) e.preventDefault()
		} else if ((k === 'z' && e.shiftKey) || k === 'y') {
			if (redo()) e.preventDefault()
		}
	}
	window.addEventListener('keydown', onUndoKey)
	function setBars(track, bars) {
		if (!track || (bars !== null && ![1, 2, 4, 8].includes(bars))) return
		if (loopjam && mine.indexOf(track) !== loopjam.mySeat()) return
		history.remember(track)
		track.bars = bars === 4 ? null : bars
		rememberHere()
		table?.follow()
		controlsChanged()
	}
	function publishSeat(track) {
		if (!loopjam) return
		const i = mine.indexOf(track)
		if (i >= 0 && i === loopjam.mySeat()) loopjam.publish(i, seatSnapshot(track))
	}
	function rememberHere() {
		clearTimeout(resting)
		resting = null
		if (mine.some((track) => track.preview)) return
		setup.remember(true, editing)
		publishSeat(editing)
	}
	// Not your doing: a spark died, or the page is closing.
	function keepUp() {
		if (mine.some((track) => track.preview)) return
		setup.remember(false, editing)
	}
	function leave() {
		inspector.settle()
		letGo()
		for (const track of mine) if (track.active.cutOnChange) pauseDrawing(track)
		for (const track of mine) stopStrings(track)
		if (resting) rememberHere()
		else keepUp()
	}
	window.addEventListener('pagehide', leave)
	function addTrack() {
		if (loopjam) return
		const track = setup.add()
		if (track) focus(track, true)
	}
	function deleteTrack() {
		if (loopjam || mine.length < 2) return
		const track = editing
		inspector.settle()
		const i = mine.indexOf(track)
		mine.splice(i, 1)
		for (const [index, other] of mine.entries()) other.name = `Track ${index + 1}`
		focus(mine[i] ?? mine[i - 1])
		for (const notes of [pending, on.recent]) {
			for (let j = notes.length - 1; j >= 0; j--) if (notes[j].track === track) notes.splice(j, 1)
		}
		stopHand(track)
		table?.follow()
		track.instrument.sample?.dispose()
		track.strings.dispose()
		track.grains.dispose()
		rememberHere()
	}
	// Only the canvas and inspector change hands. Neither the clock nor any sound moves.
	function focus(track, added = false) {
		if (!mine.includes(track)) return
		if (loopjam) {
			const idx = mine.indexOf(track)
			if (loopjam.otherAt(idx)) return
			if (loopjam.mySeat() !== idx && !loopjam.sit(idx)) return
		}
		// Taking a robot's seat makes what it's playing yours.
		const { robot } = track
		if (robot) {
			if (!on.why) playRobot(track, turnNow(), clock.gridSteps)
			track.robot = null
			history.clear(track)
		}
		if (track === editing) {
			if (robot) rememberHere()
			table?.follow()
			controlsChanged()
			return
		}
		letGo()
		hand.release()
		// A setting still on its way belongs to the track you're leaving.
		if (resting) rememberHere()
		editing = track
		table?.follow()
		// Prepare a blank track’s channels only when you take it in hand.
		if (clock.playing && !on.why && !track.hand) yours(track)
		inspector.focus(track)
		if (added || robot) rememberHere()
		else keepUp()
		show()
		guide()
	}

	// A seat for a robot: nobody in it and nothing drawn. Alone, your other surfaces' drawings count too, since
	// the robot would draw over them and this browser keeps them.
	const bare = (track) => (loopjam ? [track.active] : Object.values(track.surfaces)).every((sheet) => !sheet.count())
	const inHandHere = () => !loopjam || loopjam.mySeat() === mine.indexOf(editing)
	// The room's turn, which goes on while you're stopped.
	function turnNow() {
		const origin = loopjam?.anchor(audio)
		return Math.floor(clock.turns(origin == null ? clock.elapsed() : audio.currentTime - origin))
	}
	function robots() {
		revision()
		const seats = mine.map((track, i) => {
			const who = loopjam?.otherAt(i) ? loopjam.occupant(i).label : null
			const you = track === editing && inHandHere()
			return {
				i,
				surface: track.active.id,
				who: you ? 'you' : who,
				robot: !!track.robot,
				free: !you && !who && !track.robot && bare(track),
			}
		})
		if (!loopjam && mine.length < FACEPLATE_TRACKS.length)
			seats.push({ i: mine.length, surface: null, who: null, robot: false, free: true })
		return { seats, canHand: inHandHere() && editing.active.count() > 0 && editing.active.id !== 'scribble' }
	}
	// Hands your motif to a robot at another seat, and asks one to sit down there if it's empty.
	function askRobot(i) {
		const { seats, canHand } = robots()
		if (!canHand || !(seats[i]?.free || seats[i]?.robot)) return false
		const from = turnNow()
		const motif = readMotif(editing, {
			audio,
			clock,
			strings: (step) => on.strings(from * clock.gridSteps + step),
			chord: (step) => bloomChord(on.strings(from * clock.gridSteps + step), on.song.key),
		})
		if (!motif) return false
		const taken = mine.filter((_, j) => j !== i).map((track) => track.instrument.sound().inst)
		// It starts on the motif at the top of the next turn, or right away if nothing's playing.
		const seat = robotSeat(motif, loopjam || clock.playing ? from + 1 : from, { audio, clock }, taken)
		return seatRobot(mine[i] ?? setup.add(), seat)
	}
	function sendRobotAway(i) {
		return !!mine[i]?.robot && seatRobot(mine[i], emptySeat(mine[i], { audio, clock }))
	}
	function seatRobot(track, data) {
		if (loopjam) return loopjam.publishRobot(mine.indexOf(track), data)
		history.clear(track)
		// The same robot with a new motif stays as loud as you left it.
		const { level, muted } = track.robot && data.robot ? track : data
		if (!applyTrackSnapshot(track, { ...data, level, muted })) return false
		rememberHere()
		return true
	}

	// The clock and the surfaces' notes follow the song.
	function tune() {
		const { song, sections } = on
		on.strings = on.why || !clock.fits('strum') ? () => null : strumStrings(sections, on.loopAt)
		if (on.why) return
		key.root = Object.keys(ROOTS).find((name) => ROOTS[name] % 12 === (song.key?.pc ?? 0))
		key.scale = song.key?.minor ? 'minor pent' : 'major pent'
	}
	// Only follow edits and pattern changes within this song.
	function follow() {
		const was = on
		if (!load()) return
		keptPlayer.stop()
		// Release the old grid before a new meter puts a different page under the pointer.
		const resized = clock.page !== on.time.page
		if (resized) {
			if (onGrid(editing.active.id)) letGo()
			roll.letGo()
		}
		const retimed = clock.retime(on.time)
		tune()
		hand.release()
		if (retimed) pending.length = 0
		for (const track of mine) {
			track.strings.stop()
			if ((track.active.cutOnChange && was.song.reverb !== on.song.reverb) || retimed || was.passage !== on.passage || was.why !== on.why)
				pauseDrawing(track)
			// Steps leans with the song, unless you've swung it yourself.
			const { params, specs } = track.surfaces.steps
			if (params.swing === Math.min(was.swing, specs.swing.max)) params.swing = Math.min(on.swing, specs.swing.max)
			warm(track)
			if (track.length) track.strings.lengthen(track.length, beat())
		}
		show()
		inspector.backing(on)
		onRoll()
		mix()
		guide()
	}
	// Your take as the roll shows it, in either view.
	function onRoll() {
		take.show(on.song.voices.length, clock.playing)
	}
	roll.pick = (note, point) => {
		if (!mine.includes(note.track)) return
		jb.setView('surface')
		focus(note.track)
		inspector.go(note.surface === 'strum' ? 'Strum' : 'Note', note.head ?? note, point)
	}
	// A played Steps note taken in hand on the roll, then moved a scale degree at a time (step-in-hand.js).
	const inHand = createStepInHand({
		degree: kit(audio).degree,
		now: () => ({
			track: editing,
			song: on.song,
			beats: clock.beats,
			fits: !on.why && clock.fits('steps'),
			stands: (track) => keptPlayer.holds(track),
		}),
	})
	// The roll outlines what the step sounded, and the inspector shows ↑↓ beside it while the arrows
	// would move it.
	let rollKeys = false
	function tellHeld() {
		const { held } = inHand
		roll.picked = held && { is: inHand.is }
		inspector.held(held && rollKeys ? { track: held.track, step: held.step } : null)
	}
	roll.hold = (note) => {
		const took = inHand.hold(note)
		tellHeld()
		return took
	}
	roll.letGo = () => {
		inHand.letGo()
		tellHeld()
	}
	roll.keys = (has) => {
		rollKeys = has
		tellHeld()
	}
	roll.nudge = (by) => {
		const step = inHand.held?.step
		const now = inHand.nudge(by)
		if (now === null) return
		if (now === false) {
			tellHeld()
			return inspector.gesture(`Step ${step + 1} left alone`, 'It is no longer the drawing that played this note')
		}
		rememberHere()
		guide()
		inspector.gesture(`Moved step ${step + 1} from the roll`, `Now ${fromMidi(now, prefersFlats(on.song.key))}`)
	}
	// Song or pattern, from the inspector: the page opens it.
	function choose(name, passage) {
		if (name !== jb.name()) jb.pick(name)
		jb.loop(passage === WHOLE ? null : passage)
	}
	const recentHere = () => on.recent.filter((n) => n.track === editing)
	function show() {
		const recent = recentHere()
		$('notes').replaceChildren(...recent.slice(0, historySize).map(chip))
		inspector.notes(recent)
	}

	// A kept loop, heard from the inspector: while the song plays it takes the place of its track's drawing.
	const keptPlayer = createKeptPlayer({ audio, playAlong, changed: () => mix() })
	const ears = createEars()
	const audible = (track) => !ears.muted(track) && ears.level(track) > 0
	const silent = (track) => !audible(track) || keptPlayer.holds(track)
	// Each time a robot sits down it's a new one.
	const robotIds = new Map()
	function whoSits() {
		mine.forEach((track, i) => {
			if (!track.robot) robotIds.delete(track)
			else if (!robotIds.has(track)) robotIds.set(track, {})
			// Your own seat, and everything when you're alone, is changed for good and not just for your ears.
			const yours = !loopjam || loopjam.mySeat() === i
			ears.sits(track, yours ? {} : (loopjam.otherAt(i)?.id ?? robotIds.get(track) ?? null))
		})
	}
	whoSits()

	for (const track of mine) track.quiet = silent(track)

	// Each track gets its own fader and channels on the same synth, even if both use the same sound.
	function yours(track) {
		audio.resume()
		const { reverb } = on.song
		if (!track.hand || track.hand.reverb !== reverb) {
			if (track.hand) stopHand(track)
			track.hand = playAlong({ voices: track.voices, reverb, intro: QUIET, loop: QUIET }, audio.currentTime)
			track.hand.reverb = reverb
			track.hand.session.bus.connect(track.tap)
			level(track, true)
		}
		return track.hand.session
	}
	function level(track, initial = false) {
		for (const { input, def, v } of track.hand?.session.ch ?? []) {
			const gain = silent(track) ? 0 : ears.level(track) * def.level * track.instrument.gain(v)
			if (initial) input.gain.value = gain
			else input.gain.setTargetAtTime(gain, audio.currentTime, 0.01)
		}
	}
	// Crack, crackle and gust go through the selected voice's channel, never past the track's fader.
	function fire(track, noise) {
		if (silent(track)) return
		const v = channelOf(track.instrument.sound())
		track.fire(yours(track).ch[v].input, noise)
	}
	function stopHand(track, at) {
		track.listen = null
		track.grains.stop()
		track.instrument.sample?.stop()
		track.cutFire()
		track.hand?.stop(0.005, at)
		track.hand = null
	}
	// Runs `change` where Contour's next breath or note begins, so what's sounding is heard to its end; at once if
	// nothing is, or on a surface of separate strikes. A later call replaces one still waiting; null drops it.
	function atOnset(track, change) {
		track.change = change
		if (!(clock.playing && track.active.id === 'contour' && track.soundsUntil > clock.now())) onset(track)
	}
	function onset(track) {
		const { change } = track
		track.change = null
		change?.()
	}
	function stopContour(track, time) {
		track.soundsUntil = time
		if (cutContour(track, time, pending, on.recent)) onRoll()
		stopHand(track, time)
	}
	function pauseDrawing(track) {
		const { id, surface } = track.active
		if (!surface.pause && !track.active.cutOnChange) return
		surface.pause?.()
		if (id === 'contour') return stopContour(track, clock.now())
		for (let i = pending.length - 1; i >= 0; i--) if (pending[i].track === track && pending[i].surface === id) pending.splice(i, 1)
		// Already scheduled audio belongs to the old session, never to the next drawing.
		stopHand(track)
	}
	function stopStrings(track) {
		if (track === editing) hand.release()
		track.strings.stop()
		// A stroke can still be waiting here, not yet in the worklet's queue.
		if (track.instrument.sound('strum').inst !== 'guitar') return
		for (let i = pending.length - 1; i >= 0; i--) if (pending[i].track === track && pending[i].surface === 'strum') pending.splice(i, 1)
	}
	// Previews and scheduled notes share the same channels.
	function play(track, note, at) {
		// What Keep needs to know later: whether you heard it, and over which timing.
		note.silent = silent(track)
		note.over = on.song
		// A name held down is waiting for its own first note, not one already on its way.
		if (track.preview) note.preview = track.preview
		// Steps keeps a page per meter. Which one this came from.
		note.beats = clock.beats
		if (note.surface === 'strum' && note.inst === 'guitar' && !audible(track)) return
		const session = yours(track)
		if (note.surface === 'scribble') {
			// Scan the sound, never retrigger the instrument. A drum grain still has pitch.
			const player = track.instrument.sample ?? track.grains
			return player.play(session.ch[note.event.v].input, note, at)
		}
		if (note.inst === 'sample') {
			const { v, m, d, vel } = note.event
			const channel = session.ch[v].input
			note.through?.output.connect(channel)
			track.instrument.sample.play(note.through?.input ?? channel, { midi: m[0], velocity: vel, duration: d }, at)
		} else if (note.surface === 'strum' && note.inst === 'guitar') {
			note.length = track.length
			note.low = lowestOf(note)
			track.struck = note
			track.strings.pluck(session.ch[note.event.v].input, note, at)
		} else session.play(note.event, at, note.through)
		// Keep the coordinates, not the live Web Audio graph, in the inspector and take.
		if (note.through) delete note.through
	}
	function warm(track, listen = false) {
		const source = track.active.id === 'scribble' && !track.instrument.sample ? track.voices[channelOf(track.instrument.sound())] : null
		const ready = track.grains.prepare(source)
		// A picker audition waits for the selected source. Never replay a cold pointer event, or a pick since superseded.
		track.listen = source && listen ? track.instrument : null
		if (source && listen) {
			const pick = track.instrument
			ready.then((ok) => {
				if (!ok || !here() || track.listen !== pick || track !== editing || silent(track) || clock.playing) return
				preview(track, { surface: 'scribble', midi: 60, scan: 0.2, duration: 0.32 })
			})
		}
		if (track.active.id !== 'strum' || track.instrument.sound().inst !== 'guitar' || on.why || !clock.fits('strum')) return
		track.strings.warm()
	}
	function preview(track, gesture) {
		track.listen = null
		if (gesture.surface === 'contour' && (clock.playing || on.why)) return
		if (track.active.cutOnChange && (on.why || silent(track))) return
		if (!audible(track) || !clock.fits(gesture.surface) || (on.why && gesture.surface === 'embers')) return
		const note = track.note(gesture, on.song.key)
		// A nail reaches each string a little after the last.
		play(track, note, (gesture.stroke ? Math.max(clock.now(), gesture.time) : clock.now()) + 0.005)
	}
	function audition(sound) {
		if (editing.active.id === 'scribble') return // after the new source is ready, in warm()
		// On the faceplate choosing a sound also auditions it. A running line already does that.
		if (clock.playing && (editing.active.id === 'contour' || editing.active.cutOnChange) && editing.active.count()) return
		if (!audible(editing)) return
		const recent = on.recent.find((n) => n.track === editing && n.surface === editing.active.id)
		play(editing, editing.audition(on.song.key, sound, recent), clock.now() + 0.005)
	}

	const inspector = mountInspector($('inspector'), {
		store,
		on,
		score: () => jb.setView('score'),
		choose,
		sounds,
		mine,
		editing,
		rememberHere() {
			// Inspector sliders edit the drawing's parameters directly.
			if (!editing.surfaces.embers.params.crackle) editing.cutFire()
			controlsChanged()
			rememberHere()
		},
		focus,
		clock,
		select,
		degree: kit(audio).degree,
		audition,
		atOnset,
		hear: (track, take) => (take ? keptPlayer.play(track, take, clock.playing ? clock.startTime : null) : keptPlayer.stop()),
		mixState: () => ({
			hearing: keptPlayer.take,
			backing: jb.backing(),
			// Who sits where, for a loopjam or a robot.
			seats: robots().seats,
			channels: [...on.tracks, ...mine].map((track) =>
				track.instrument
					? { level: ears.level(track), muted: ears.muted(track) }
					: { level: jb.levelOf(track.name) ?? track.voice.vol, muted: jb.isMuted(track.name) },
			),
		}),
		adjust,
		loopjam: Boolean(loopjam),
		setBacking(on) {
			jb.setBacking(on)
			// The page's state reads stale until then.
			flush()
			mix()
		},
	})
	// The song's own tracks are the page's to mix: a fader here is for now, never written into the score.
	function adjust(track, changes) {
		if (track.instrument) {
			if (loopjam && mine.indexOf(track) !== loopjam.mySeat()) ears.adjust(track, changes)
			else {
				Object.assign(track, changes)
				rememberHere()
			}
			if (!audible(track)) stopStrings(track)
		} else {
			if ('level' in changes) jb.setLevel(track.name, changes.level)
			if ('muted' in changes && changes.muted !== jb.isMuted(track.name)) jb.toggleVoice(track.name)
			// The page's state reads stale until then.
			flush()
		}
		mix()
	}

	show()

	function sync() {
		follow()
		const was = clock.playing
		if (!clock.sync(jb.transport())) return
		if (!clock.playing) {
			hand.release()
			keptPlayer.stop()
			crossings(clock.now())
			for (const track of mine) {
				track.strings.stop()
				if (track.active.surface.pause) pauseDrawing(track)
				else stopHand(track)
				onset(track)
			}
			pending.length = 0
			$('level').value = 0
			onRoll()
			inspector.tick(clock.elapsed(), 0)
			return
		}
		keptPlayer.stop()
		pending.length = 0
		for (const track of mine) {
			track.strings.stop()
			if (!was) track.instrument.sample?.stop()
			if (was || track.active.id === 'contour' || track.active.cutOnChange) pauseDrawing(track)
		}
		palm.reapply()
		if (was) return
		// Each Play is a new take.
		on.recent.length = 0
		take.reset()
		onRoll()
		show()
		if (on.why) return
		for (const track of mine) if (track === editing || track.active.count()) yours(track)
	}
	function schedule() {
		// Play can fire after the song changes but before this pane unmounts.
		if (!here()) return
		sync()
		if (!clock.playing || on.why) return
		const now = clock.now()
		for (const tick of clock.due(now)) {
			for (const track of mine) {
				const { active } = track
				const turn = Math.floor(tick / clock.ticks)
				if (track.robot && track.turn !== turn) {
					track.turn = turn
					playRobot(track, turn, clock.gridSteps)
				}
				if (!clock.fits(active.id) || (active.cutOnChange && silent(track))) continue
				if (track.length && active.id === 'strum') retune(track, tick)
				const sparks = active.id === 'embers' && active.count()
				if (track.change && clock.startTime + clock.tickTime(tick) >= track.soundsUntil - 1e-6) onset(track)
				stepDrawing(clock, tick, active, track.bars ?? 4)
				// Embers is the only drawing that erases itself. Keep recovery and the readout in step.
				if (sparks && (tick % clock.steps === 0 || sparks !== active.count())) {
					keepUp()
					if (editing === track && sparks !== active.count()) {
						guide()
						inspector.drawing()
					}
				}
			}
		}
		pending.sort((a, b) => a.time - b.time)
		// Drain here too: animation frames pause in background tabs.
		crossings(now)
		// What the music has come round to again makes way.
		const at = clock.elapsed()
		if (!take.trim(at, on.song)) return
		const { song, recent } = on
		recent.splice(0, recent.length, ...recent.filter((n) => n.event.t < song.intro.dur || n.event.t > at - song.loop.dur))
		show()
		onRoll()
	}
	// The chord changes under strings that are out.
	function retune(track, tick) {
		const stride = clock.ticks / clock.gridSteps
		if (tick % stride) return
		const step = tick / stride
		const at = clock.tickTime(tick)
		if (clock.map) track.strings.lengthen(track.length, 60 / tempoAtPlace(at), clock.startTime + at)
		const now = on.strings(step)
		if (!now || (step && on.strings(step - 1)?.left > 1)) return
		track.strings.retune(now.midi, clock.startTime + at, clock.tickTime(tick + now.left * stride) - at)
	}
	function mix() {
		for (const track of mine) {
			// A muted drawing must let go, including notes sent ahead. On return, take up its marks afresh.
			const quiet = silent(track)
			if (track.active.cutOnChange && !!track.quiet !== quiet) pauseDrawing(track)
			track.quiet = quiet
			level(track)
		}
		inspector.mix()
	}
	const offPlay = jb.onPlay(schedule)
	const timer = setInterval(schedule, POLL_MS)

	// A surface can find a note a whole step early. Bind its sound close to
	// the strike, then show that exact event when the clock reaches it.
	function crossings(now) {
		for (const n of pending) {
			if (n.time > Math.max(clock.startTime, now + 0.035)) break
			if (n.event || n.fired || n.time < now - 0.02) continue
			if (
				n.surface === 'embers' &&
				(!clock.playing || !audible(n.track) || (n.ember != null && !n.track.surfaces.embers.surface.hasEmber(n.ember)))
			)
				continue
			if (n.noise) {
				fire(n.track, n.noise)
				n.fired = true
				continue
			}
			Object.assign(n, n.track.note(n, on.song.key, clock.startTime))
			if (play(n.track, n, n.time) === false) delete n.event
		}
		while (pending.length && pending[0].time <= now) {
			const n = pending.shift()
			if (n.event) showNote(n)
		}
	}
	// A strum is one thing in the readout, named by its chord or hit; its strings are looked up inside.
	function chip(note) {
		const el = document.createElement('button')
		const strummed = note.surface === 'strum'
		el.textContent = note.title
		const from = document.createElement('small')
		from.textContent = madeBy(note).short
		el.append(from)
		el.ariaDescription = `${strummed ? `Strum at step ${note.step + 1}` : madeBy(note).full} · ${note.inst}`
		el.onclick = () => inspector.go(strummed ? 'Strum' : 'Note', note, el)
		return el
	}
	function showNote(note) {
		const { recent } = on
		// A change of tone makes a new snapshot for Keep, not a new lane on the roll.
		take.add(note, note.inst === 'sample' ? note.voice : sounds[note.event.v])
		onRoll()
		if (note.surface === 'strum') {
			const same = recent.find(
				(n) =>
					n.track === note.track &&
					n.surface === 'strum' &&
					n.inst === note.inst &&
					n.slot === note.slot &&
					n.steel === note.steel &&
					note.time - n.time < 0.1,
			)
			if (same) {
				note.head = same
				same.strings.push(note)
				if (note.track === editing) inspector.notes(recentHere())
				return
			}
			note.strings = [note]
		}
		recent.unshift(note)
		recent.length = Math.min(400 * mine.length, recent.length)
		if (note.track !== editing) return
		inspector.notes(recentHere())
		$('notes').prepend(chip(note))
		if ($('notes').childElementCount > historySize) $('notes').lastElementChild.remove()
	}
	function drawSurface(now) {
		const { active, instrument } = editing
		const full = canvas.clientWidth,
			w = palm.span(full) ?? full,
			tall = canvas.clientHeight,
			h = hand.height(tall),
			r = devicePixelRatio
		if (canvas.width !== Math.round(full * r) || canvas.height !== Math.round(tall * r)) {
			canvas.width = Math.round(full * r)
			canvas.height = Math.round(tall * r)
			g.setTransform(r, 0, 0, r, 0, 0)
		}
		g.clearRect(0, 0, full, tall)
		g.save()
		// On Scribble, x is where the grain comes from in the clip.
		if (active.id === 'scribble' && instrument.sample) {
			const { peaks } = instrument.sample
			g.fillStyle = INK_THEME.faint
			const width = w / peaks.length
			peaks.forEach((value, i) => {
				const size = Math.max(1, value * h * 0.7)
				g.fillRect(i * width, (h - size) / 2, width * 0.8, size)
			})
		}
		const fits = clock.fits(active.id)
		active.surface.frame(g, w, h, fits ? clock : { ...clock, playing: false, pos: () => 0 }, 'sheet')
		if (w < full) palm.draw(g, w, full, h)
		if (h < tall) hand.draw(g, w, full, tall, woodTheme)
		g.restore()
		if (!fits) return
		if (active.playhead !== false && active.id !== 'drums' && active.id !== 'strum') {
			// The lines span the sheet; the other drawings inset each end by 3%.
			const inset = ['contour', 'bloom', 'sweep', 'tide'].includes(active.id) ? 0 : 0.03 * w
			g.save()
			g.translate(inset, 0)
			playhead.over(g, w - 2 * inset, h, clock, { color: editing.color, ink: INK_THEME.fg })
			g.restore()
		}
		if (active.id === 'drums') {
			g.fillStyle = SEAT_COLORS[5]
			g.fillRect((clock.pos() / clock.steps) * w, 0, 1.5, h)
			g.font = 'bold 12px monospace'
			g.fillStyle = INK_THEME.fg
			instrument.rows.forEach((v, r) => {
				const pitch = v.drum ? '' : ` · ${fromMidi(rowPitch(on.song.key, r), prefersFlats(on.song.key))}`
				g.fillText(v.inst + pitch, w / clock.gridSteps + 24, ((2 - r) * h) / 3 + 16)
			})
			return
		}
		if (active.id === 'strum') return drawTuning(w, h)
		if (active.id !== 'swarm') return
		g.fillStyle = INK_THEME.fg
		g.font = 'bold 12px monospace'
		active.surface.state.wires.forEach((line, i) => {
			const hit = on.recent.find((n) => n.line === line && now - n.time < 0.45)
			const text = `W${i + 1}${hit ? ' · ' + hit.label : ''}`
			g.fillText(text, clamp(line[0] * w - 7, 4, w - g.measureText(text).width - 4), clamp(line[1] * h - 11, 14, h - 4))
		})
	}
	// Over Strum: the chords of the four bars you're in, the pitches its strings have now, and the playhead.
	function drawTuning(w, h) {
		const at = Math.floor(clock.turns(clock.elapsed()) * clock.gridSteps)
		const from = at - (at % clock.gridSteps)
		g.font = 'bold 12px monospace'
		g.fillStyle = INK_THEME.fg
		const hit = editing.instrument.sound().drum
		let last
		for (let s = 0; !hit && s < clock.gridSteps; s++) {
			const chord = on.strings(from + s)?.chord ?? 'no chord'
			if (chord !== last) g.fillText(chord, (s / clock.gridSteps) * w + 4, 13)
			last = chord
		}
		on.strings(at)?.midi.forEach((midi, j) =>
			g.fillText(hit ? `${j + 1}` : fromMidi(midi, prefersFlats(on.song.key)), 4, ((j + 0.5) / 6) * h - 5),
		)
		g.fillStyle = SEAT_COLORS[5]
		g.fillRect((clock.pos() / clock.steps) * w, 0, 1.5, h)
	}
	let lastTick = -1
	function paint() {
		if (!here()) return
		frame = requestAnimationFrame(paint)
		sync()
		// Under the score there is nothing to draw, and the song plays on.
		if (!canvas.clientWidth && !table) return
		crossings(clock.now())
		if (canvas.clientWidth) drawSurface(clock.now())
		const elapsed = clock.elapsed()
		let pos = ''
		if (!on.why) {
			const { section, at } = placeAt(on, elapsed)
			const beat = Math.floor(stepAt(section, at) / section.steps)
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

	$('example').onclick = () => {
		editing.active.example()
		rememberHere()
		guide()
		inspector.gesture('Added an example', editing.active.name)
	}
	function guide() {
		controlsChanged()
		const { active, instrument, erase } = editing
		const help =
			active.id === 'steps' && instrument.sound().drum && instrument.sound().inst !== 'brush'
				? 'Tap or drag to draw hits. Hold for loudness. Each step triggers one hit.'
				: hasPalm()
					? `${active.help} Roll the wheel, or use several fingers, for a rasgueado. Hold still between the strings, or hold the right button, to stop them. Knock on the wood below. Hold D or touch the blue strip to damp all six strings, lightly on the left, firmly on the right.`
					: active.help
		const what = on.passage === WHOLE ? 'song' : 'pattern'
		const fog = active.id === 'steps' && active.surface.ink === 'fog'
		const rub = active.id === 'steps' && erase
		const untuned =
			(['strum', 'tide', 'bloom'].includes(active.id) || (active.id === 'sweep' && !instrument.sound().drum)) &&
			!on.sections.some((s) => s.chords.length)
		const unfit = on.why
			? `Your drawings can’t play over this ${what}: ${on.why}.`
			: !clock.fits(active.id) &&
				`${active.name} sits out in ${clock.beats}/4${clock.page.steps === 4 ? '' : ` with ${clock.page.steps} steps a beat`}. Your drawing stays here.`
		const rubbing = active.id === 'strum' && erase
		canvas.setAttribute('aria-label', `${active.name}. ${help}`)
		// Surface must explain silence even with Tools tucked away.
		const reason = unfit || (untuned ? `This ${what} has no chords written, so ${active.name} stays quiet.` : '')
		$('quiet').textContent = reason
		$('help').textContent =
			reason ||
			(rubbing
				? 'Drag over strings to rub them out.'
				: fog
					? rub
						? 'Rub a note to thin its fog.'
						: 'Rub a note to fog it. Thicker fog, fewer plays.'
					: rub
						? 'Tap or drag over notes to rub them out.'
						: help)
		$('fog').setAttribute('aria-pressed', String(fog))
		$('erase').setAttribute('aria-pressed', String(rub || rubbing))
		$('stepTools').hidden = active.id !== 'steps' && active.id !== 'strum'
		$('fog').hidden = active.id !== 'steps'
		$('example').hidden = active.count() > 0
		$('clear').textContent = `Clear ${active.what}`
		$('clear').ariaDescription =
			active.id === 'swarm' ? 'Remove all wires. The flies keep their paths.' : `Remove all ${active.what} from ${active.name}.`
	}
	$('fog').onclick = () => {
		const { surface } = editing.surfaces.steps
		surface.ink = surface.ink === 'fog' ? 'pluck' : 'fog'
		guide()
	}
	$('erase').onclick = () => {
		editing.erase = !editing.erase
		guide()
	}
	// The clock and notes already on their way carry on; the new surface takes over from the next step.
	// `asked` is a link's choice, not the player's: shown the same, but nothing to keep yet.
	function select(changes, asked = false, track = editing) {
		const held = track === editing
		if (changes.surface && changes.surface !== track.active.id) {
			if (held) letGo()
			pauseDrawing(track)
		}
		const selected = changes.instrument ?? track.instrument.change(changes)
		const { id, cutOnChange } = track.active
		const switched = track.instrument.sound() !== selected.sound() || track.instrument.sample !== selected.sample
		const reinterpret = (id === 'contour' || cutOnChange) && selected.surface === id && switched && !(changes.seamless && id === 'contour')
		if (reinterpret && (clock.playing || id === 'scribble')) pauseDrawing(track)
		else if (reinterpret && cutOnChange) track.active.surface.pause()
		const leftStrings = track.active.id === 'strum' && selected.surface !== 'strum'
		if (leftStrings || track.instrument.sound('strum') !== selected.sound('strum')) stopStrings(track)
		const { sample } = track.instrument
		if (sample && sample !== selected.sample) {
			if (asked) sample.stop()
			else sample.dispose()
		}
		track.instrument = selected
		if (reinterpret && clock.playing && !on.why && clock.fits(id) && !(cutOnChange && silent(track))) {
			for (const tick of clock.queued()) stepDrawing(clock, tick, track.active, track.bars ?? 4)
			pending.sort((a, b) => a.time - b.time)
		}
		if (!asked) rememberHere()
		if (held) {
			guide()
			inspector.instrument(selected)
		}
		level(track)
		warm(track, !asked && !!changes.sound && !clock.playing)
	}

	// A chosen or dropped clip belongs to the track and selection at the start of decoding.
	let loading = false
	async function loadClip(files) {
		if (loading) return
		inspector.settle()
		if (files.length !== 1) throw new Error('Choose one audio clip.')
		const before = editing.instrument
		if (rowLayout(before.surface)) throw new Error('Drop the clip on a pitched surface like Steps.')
		loading = true
		try {
			const sample = await loadSample(audio, files[0])
			if (!here() || editing.instrument !== before) return sample.dispose()
			select({ sample })
		} finally {
			loading = false
		}
	}

	// A link's surface and sound go to the track you hold, never over another track's choice.
	function open(changes) {
		inspector.settle()
		if (resting) rememberHere()
		if (setup.linked && setup.linked !== editing) leaveLink()
		const before = editing.instrument
		if (before.surface === changes.surface && before.sound().inst === changes.sound.inst) return
		select(changes, true)
		setup.opened(editing, before)
	}
	function leaveLink() {
		inspector.settle()
		if (resting) rememberHere()
		const track = setup.linked
		if (!track) return
		const instrument = setup.leaveLink()
		select({ surface: instrument.surface, instrument }, true, track)
	}

	// What the drawing was when the press began, to say what the gesture did.
	function drawing() {
		const {
			id,
			surface: { state },
			params,
		} = editing.active
		if (id === 'strum') return state.hits.map(String)
		if (id === 'drums') return drumLevels(state)
		if (id === 'steps') return { s: structuredClone(state.s), swing: params.swing }
		if (id === 'swarm') return { wires: state.wires.slice(), flies: state.flies?.length ?? params.count }
		return { state: structuredClone(state), count: editing.active.count() }
	}
	function report(before) {
		rememberHere()
		const { active } = editing
		guide()
		const after = drawing()
		if (active.id === 'strum') {
			const changed = after.filter((h) => !before.includes(h)).length + before.filter((h) => !after.includes(h)).length
			if (!changed) return
			inspector.gesture(after.length < before.length ? 'Erased strings' : 'Strummed', `${strumsOf(active.surface.state.hits).length} drawn`)
		} else if (active.id === 'drums') {
			after.forEach((levels, row) => {
				const changed = levels.filter((level, i) => level !== before[row][i])
				if (!changed.length) return
				inspector.gesture(changed[0] ? 'Painted hits' : 'Erased hits', `${drumRows[row].name} row · ${changed.length} changed`)
			})
		} else if (active.id === 'steps') {
			const did = stepsGesture(before.s, after.s)
			if (did) inspector.gesture(did.action, did.detail)
			else if (before.swing !== after.swing) inspector.gesture('Changed the swing', `${Math.round(after.swing * 100)}%`)
		} else if (active.id !== 'swarm') {
			if (JSON.stringify(before.state) === JSON.stringify(after.state)) return
			const added = after.count > before.count,
				erased = after.count < before.count
			if (active.id === 'contour' || active.id === 'bloom') {
				const rubbed = after.state.ys.some((y, i) => y === null && before.state.ys[i] !== null)
				inspector.gesture(rubbed ? 'Erased part of the line' : 'Drew a line', `${after.count} ${after.count === 1 ? 'line' : 'lines'}`)
			} else if (active.id === 'bass' && before.state.len !== after.state.len) {
				inspector.gesture('Stretched the riff', `${after.state.len ?? clock.gridSteps} steps`)
			} else {
				const action = erased ? 'Erased' : added ? 'Drew' : 'Changed'
				inspector.gesture(`${action} ${active.what}`, `${active.name} · ${after.count} drawn`)
			}
		} else if (after.flies !== before.flies)
			inspector.gesture(after.flies > before.flies ? 'Released a fly' : 'Caught a fly', `${after.flies} flies`)
		else if (before.wires.length > after.wires.length)
			inspector.gesture('Cut a wire', `W${1 + before.wires.findIndex((line) => !after.wires.includes(line))}`)
		else if (before.wires.at(-1) !== after.wires.at(-1)) inspector.gesture('Drew a wire', `W${after.wires.length}`)
	}
	function point(e, type) {
		const box = canvas.getBoundingClientRect()
		const w = palm.span(box.width) ?? box.width
		const h = hand.height(box.height)
		stroke(type, { x: clamp((e.clientX - box.left) / w, 0, 1), y: clamp((e.clientY - box.top) / h, 0, 1), shape: 'sheet', w, h })
	}
	// One point of the press, on the sheet or on the table.
	function stroke(type, at) {
		const { active } = editing
		const swing = active.params.swing
		active.surface.pointer({ type, ...at, alt: press.alt })
		if (['embers', 'sweep', 'scribble'].includes(active.id) && press.alt && !active.count()) pauseDrawing(editing)
		if (active.id === 'steps' && inHand.held && !inHand.valid()) roll.letGo()
		if (active.params.swing !== swing) controlsChanged()
	}
	canvas.onpointerdown = (e) => {
		if (hand.down(e) || e.button !== 0 || palm.start(e) || press) return
		begin(e)
	}
	function pressed(alt) {
		const { active, erase } = editing
		return { alt: alt || (erase && (active.id === 'steps' || active.id === 'strum')), before: drawing() }
	}
	function begin(e) {
		history.remember(editing)
		const { active, struck } = editing
		press = {
			...pressed(e.shiftKey),
			id: e.pointerId,
			x: e.clientX,
			y: e.clientY,
			hits: active.id === 'strum' && active.surface.state.hits.slice(),
		}
		canvas.setPointerCapture(e.pointerId)
		point(e, 'down')
		hand.began(editing.struck !== struck)
	}
	// The finger under way turned out to be a hand at rest: whatever it plucked as it landed isn't kept.
	function takeOver() {
		const { id, x, y, hits } = press
		press = null
		const box = canvas.getBoundingClientRect()
		const { surface } = editing.active
		surface.pointer({ type: 'up' })
		surface.state.hits = hits
		const [px, py] = [x - box.left, y - box.top]
		return { id, px, py, x: px / palm.span(box.width), y: py / hand.height(box.height) }
	}
	// Else a fast swipe counts as a fling, and the browser swallows the next tap, such as one on Play.
	canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false })
	canvas.onpointermove = (e) => {
		if (!hand.move(e) && press?.id === e.pointerId) point(e, 'move')
	}
	canvas.onpointerup = (e) => {
		if (hand.up(e)) audio.resume()
		end(e)
	}
	function end(e) {
		if (press?.id !== e.pointerId) return
		// A finger only lets sound start once it lifts, so a first swipe is heard then.
		audio.resume()
		point(e, 'move')
		point(e, 'up')
		finish()
	}
	function finish() {
		const { before } = press
		press = null
		const { active, instrument } = editing
		if (!clock.playing && active.id === 'steps' && instrument.sample) {
			const k = active.surface.state.s.findIndex((cell, i) => cell && String(cell) !== String(before.s[i]))
			if (k >= 0) {
				instrument.sample.stop()
				active.surface.preview(k)
			}
		}
		report(before)
	}
	function letGo() {
		if (!press) return
		const { before } = press
		press = null
		editing.active.surface.pointer({ type: 'cancel', alt: true })
		report(before)
	}

	// The table over the same tracks (table.js), in `stage`; null puts it away. It loads when first asked for.
	let table = null
	let tableStage = null
	async function showTable(stage) {
		if (stage === tableStage) return
		tableStage = stage
		letGo()
		hand.release()
		table?.dispose()
		table = null
		if (!stage) return drawn('table')
		starting('table')
		const { mountTable } = await import('../table/table.js')
		if (gone || stage !== tableStage || table) return
		table = mountTable(stage, {
			audio,
			clock,
			mine,
			most: FACEPLATE_TRACKS.length,
			held: () => editing,
			loopjam,
			hasBacking: () => Boolean(jb.loopjamBacking()),
			fits: (track) => !on.why && clock.fits(track.active.id),
			heard: (track) => !silent(track),
			mixOf: (track) => ({ level: ears.level(track), muted: ears.muted(track) }),
			focus,
			addTrack,
			adjust,
			setBars: loopjam ? setBars : null,
			clear: () => $('clear').onclick(),
			// The same gestures edit the drawing on a ring and on a sheet.
			draw(track, { type, alt, ...at }) {
				if (loopjam && mine.indexOf(track) !== loopjam.mySeat()) return
				if (type === 'down') {
					focus(track)
					history.remember(track)
					letGo()
					press = pressed(alt)
				} else if (!press || track !== editing) return
				// As on the sheet: a finger only lets sound start once it lifts.
				if (type === 'up') audio.resume()
				stroke(type, at)
				if (type === 'up') finish()
			},
		})
		drawn('table')
	}
	canvas.onlostpointercapture = (e) => {
		hand.up(e)
		if (press?.id === e.pointerId) letGo()
	}
	$('clear').onclick = () => {
		history.remember(editing)
		const { active } = editing
		const { state } = active.surface
		const count = active.count()
		if (active.id === 'strum') stopStrings(editing)
		pauseDrawing(editing)
		if (active.id === 'swarm') state.wires.length = 0
		else active.surface.clear()
		if (active.id === 'steps') roll.letGo()
		rememberHere()
		guide()
		inspector.gesture(`Cleared ${active.what}`, `${count} removed`)
	}
	const offLoopjam = loopjam?.subscribe({
		onSeat(i) {
			if (i >= 0 && mine[i]) focus(mine[i])
			else {
				table?.follow()
				controlsChanged()
			}
			whoSits()
			mix()
		},
		onPeers() {
			table?.follow()
			controlsChanged()
			whoSits()
			mix()
		},
		onApply({ seat, data }) {
			const track = mine[seat]
			if (!track) return
			// You sat down just before a robot did. The seat is yours, so tell the room again what's on it.
			if (Object.hasOwn(data, 'robot') && loopjam.mySeat() === seat) return publishSeat(track)
			history.clear(track)
			applyTrackSnapshot(track, data)
		},
		onCursor({ from, seat, x, y, name }) {
			table?.view.showCursor(`r:${from}:${seat}`, seat, x, y, name || '')
		},
	})
	guide()
	for (const track of mine) warm(track)
	onReady?.({
		loadClip,
		addTrack,
		deleteTrack,
		select(changes) {
			inspector.settle()
			select(changes)
		},
		inspect: inspector.go,
		picking: inspector.picking,
		toggleInspect: inspector.toggle,
		open,
		leaveLink,
		audition,
		controls,
		setControl,
		instrument() {
			revision()
			return editing.instrument
		},
		tracks() {
			revision()
			return mine.map((track, i) => ({
				surface: track.active.id,
				focused: loopjam ? loopjam.mySeat() === i : track === editing,
				robot: !!track.robot,
				taken: loopjam ? (loopjam.otherAt(i) ? loopjam.occupant(i).label : null) : null,
			}))
		},
		robots,
		askRobot,
		sendRobotAway,
		focus: (i) => focus(mine[i]),
		bars() {
			revision()
			return editing.bars ?? (editing.active.id === 'steps' ? 1 : 4)
		},
		setBars: (n) => setBars(editing, n),
		undo,
		redo,
		showTable,
	})

	paint()
	return () => {
		gone = true
		window.removeEventListener('keydown', onUndoKey)
		offLoopjam?.()
		leave()
		showTable(null)
		hand.dispose()
		palm.dispose()
		window.removeEventListener('pagehide', leave)
		offPlay()
		clearInterval(timer)
		cancelAnimationFrame(frame)
		keptPlayer.stop()
		inspector.dispose()
		for (const track of mine) {
			track.strings.dispose()
			stopHand(track)
			track.grains.dispose()
		}
		setup.stashClips()
		take.reset()
		roll.pick = roll.hold = roll.nudge = roll.letGo = roll.keys = roll.picked = null
	}
}
