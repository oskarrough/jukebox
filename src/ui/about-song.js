// The little song in /about lives only for the life of the page. It never opens a draft.
import { kit } from '../../jam/src/instruments/lib/kit.js'
import { INK_THEME, SEAT_COLORS } from '../../jam/src/palette.js'
import { drawingTime, stepDrawing } from '../../tools/backings.js'
import { mountTable } from '../../tools/table.js'
import { createTrack } from '../../tools/instrument.js'
import { createTake, yours } from '../../tools/take.js'
import { ensureDspReady } from '../dsp.js'
import { DRY } from '../effects.js'
import { AHEAD, begin, end, feed, handoff, synthFor } from '../player.js'
import { drawRoll } from '../roll.js'
import { compile } from '../score.js'

export const chords = ['Dm7', 'F6', 'C', 'Gm7']
export const score = (bars) => `key Dm
tempo 104
voice bass upright part=root
voice keys rhodes vol=0.45
pattern A
chords | ${bars.join(' | ')} |
bass | x-----....x-.... |%|%|%|
keys | ...x--..x---.x-. |%|%|%|
loop A`

export function aboutSong({ sheet, stage, roll, onBeat, onStop }) {
	let song = compile(score(chords))
	const audio = new AudioContext()
	ensureDspReady()
	const synth = synthFor(audio, audio.destination)
	let player, next, frame, heard
	const clock = {
		...drawingTime(song.loop.sections[0]),
		startTime: 0,
		playing: false,
		now: () => audio.currentTime,
		elapsed: () => (player ? Math.max(0, clock.now() - clock.startTime) : 0),
		pos: () => (clock.elapsed() / clock.stepDur) % clock.steps,
	}
	Object.assign(kit(audio).key, { root: song.key.letter, scale: 'minor pent' })
	const take = createTake()
	// Keep one green lane for the drawing, whichever pitched sound plays it.
	const lane = { name: 'Steps', drum: false }
	const color = SEAT_COLORS[1]
	const track = createTrack('Steps', 'steps', {
		audio,
		clock,
		color,
		theme: INK_THEME,
		playNote(gesture) {
			if (track.muted || !track.level) return
			const note = track.note(gesture, song.key, clock.startTime)
			part.play(note.event, Math.max(gesture.time, clock.now()))
			take.add(note, lane)
			take.show(song.voices.length, true)
		},
		previewNote(gesture) {
			part.play(track.note(gesture, song.key).event, clock.now())
		},
	})
	const { surface } = track.active
	const dots = [[3, 3], 0, 0, [5, 1], 0, 0, [8, 3], 0, 0, 0, [7, 2], 0, 0, [4, 1], [5, 1], 0]
	surface.setState({ v: 2, len: 16, s: dots.map((dot) => dot && [...dot, 6, 9]) })
	track.color = color
	track.tap = audio.createGain()
	function session() {
		const part = synth.session({ voices: track.voices })
		part.bus.connect(track.tap)
		part.bus.gain.value = part.sendBus.gain.value = track.muted ? 0 : track.level
		return part
	}
	let part = session()

	const controls = () => track.controls().filter((c) => c.owner === 'sound')

	// A single drawing, editable both flat and round. Preview a new dot even when stopped.
	let before
	function draw(_, point) {
		if (point.type === 'down') {
			audio.resume()
			before = structuredClone(surface.state.s)
		}
		surface.pointer(point)
		if (point.type === 'up' && before && !player) {
			audio.resume()
			const step = surface.state.s.findIndex((dot, i) => dot && String(dot) !== String(before[i]))
			if (step >= 0) surface.preview(step)
		}
	}
	function point(e) {
		if (e.type === 'pointerdown') sheet.setPointerCapture(e.pointerId)
		if (!sheet.hasPointerCapture(e.pointerId)) return
		const { left, top, width: w, height: h } = sheet.getBoundingClientRect()
		const clamp = (x) => Math.min(1, Math.max(0, x))
		draw(track, {
			type: e.type.slice(7),
			shape: 'sheet',
			w,
			h,
			x: clamp((e.clientX - left) / w),
			y: clamp((e.clientY - top) / h),
			alt: e.shiftKey,
		})
	}
	sheet.onpointerdown = sheet.onpointermove = sheet.onpointerup = sheet.onpointercancel = point
	function adjust(_, changes) {
		Object.assign(track, changes)
		for (const bus of [part.bus, part.sendBus]) bus.gain.setTargetAtTime(track.muted ? 0 : track.level, clock.now(), 0.01)
	}
	const table = mountTable(stage, {
		audio,
		clock,
		most: 1,
		mine: [track],
		held: () => track,
		fits: () => true,
		heard: () => !track.muted,
		draw,
		clear: () => surface.clear(),
		adjust,
		// Steps is flat right beside it, and the circle around it leaves room for the badges.
		sheet: false,
		margins: { top: 32, bottom: 32 },
		beatNow: () => (player ? Math.floor(clock.pos() / 4) : -1),
	})
	const g = sheet.getContext('2d')
	const muted = new Set()
	let lastBeat
	function paint() {
		const now = clock.now()
		if (player) {
			feed(player, now + AHEAD, now)
			next = Math.max(next, Math.floor(clock.elapsed() / clock.tickDur))
			while (clock.startTime + next * clock.tickDur < now + 0.06) stepDrawing(clock, next++, track.active)
			if (take.trim(clock.elapsed(), song)) take.show(song.voices.length, true)
			const beat = Math.floor(clock.pos() / 4)
			if (beat !== lastBeat) onBeat((lastBeat = beat))
		}
		const w = sheet.clientWidth,
			h = sheet.clientHeight,
			r = devicePixelRatio
		if (sheet.width !== Math.round(w * r) || sheet.height !== Math.round(h * r)) {
			sheet.width = Math.round(w * r)
			sheet.height = Math.round(h * r)
		}
		g.setTransform(r, 0, 0, r, 0, 0)
		g.clearRect(0, 0, w, h)
		surface.frame(g, w, h, clock, 'sheet')
		drawRoll(roll, song, clock.elapsed(), muted, null, null, song, null, yours.take)
		frame = requestAnimationFrame(paint)
	}
	paint()
	function stop() {
		if (player) end(player, audio, 0.005)
		player = null
		clock.playing = false
		part.stop(0.005)
		part = session()
		synth.cut()
		take.reset()
		lastBeat = null
		onStop()
	}
	window.addEventListener('pagehide', stop)
	return {
		toggle() {
			if (player) return stop()
			audio.resume()
			player = begin(synth, audio, { kind: 'radio' }, song)
			player.level.gain.value = DRY.level
			player.wet.gain.value = DRY.wet
			player.tone.frequency.value = DRY.cutoff
			clock.startTime = player.start
			clock.playing = true
			next = 0
			onBeat(0)
		},
		rewrite(bars, changed) {
			song = compile(score(bars))
			if (player) return void (player = handoff(player, synth, audio, song, DRY))
			// Stopped, let the new chord be heard once.
			audio.resume()
			heard?.stop(0.05)
			heard = synth.session(song)
			const keys = song.voices.findIndex((v) => v.name === 'keys')
			heard.play(
				song.loop.events.find((e) => e.b === changed && e.v === keys),
				clock.now() + 0.02,
			)
		},
		sound(inst) {
			audio.resume()
			track.instrument = track.instrument.change({ sound: { inst } })
			if (!player) part.play(track.audition(song.key).event, clock.now())
			return controls()
		},
		control(id, value) {
			audio.resume()
			track.setControl(id, value)
			if (!player) part.play(track.audition(song.key).event, clock.now())
			return controls()
		},
		controls,
		dispose() {
			window.removeEventListener('pagehide', stop)
			cancelAnimationFrame(frame)
			table.dispose()
			take.reset()
			audio.close()
		},
	}
}
