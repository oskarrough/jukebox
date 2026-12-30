// The table: your tracks as rings in a circle, over the song that's open. It's Jam's dial, its own view and heart as
// they are, fed by the tracks on Surface and the song's clock. A ring is a track, so nothing here holds a drawing.
// Jam's seat says who plays a track; here they're all yours, and the one in hand is where you sit. A seat past your
// last track is empty.
import { createHarmony } from '../jam/src/harmony.js'
import { createHeart } from '../jam/src/heart.js'
import { MIX } from '../jam/src/engine.js'
import { registry } from '../jam/src/instruments/index.js'
import { INK_THEME, SEAT_COLORS } from '../jam/src/palette.js'
import { openSurface } from '../jam/src/track.js'
import { createView } from '../jam/src/view.js'

// Jam's faders run a little past full. A track's stop at full, so full is the top of the mixer's square.
const TOP = 1.5
const BARS = 4 // a drawing's length, and one turn of the hand

const empty = registry.get('empty')
const nothing = openSurface(empty, { theme: INK_THEME }).surface
// Jam's sheet without what only Jam plays: the inks under it (and the length bracket when the host doesn't handle onBars).
const modules = new Map()
function moduleOf(id, withBars = false) {
	const key = `${id}:${withBars ? 'bars' : 'fixed'}`
	if (!modules.has(key)) {
		const mod = registry.get(id)
		modules.set(key, withBars ? { ...mod, inks: null } : { ...mod, inks: null, ownLength: true })
	}
	return modules.get(key)
}

export function mountTable(stage, host) {
	const { audio, clock, mine, most, held, fits, heard, focus, loopjam } = host
	const canvas = document.createElement('canvas')
	canvas.className = 'machine'
	canvas.dataset.inspect = 'Playing surface'
	canvas.setAttribute('aria-label', 'Table. Draw on a ring to play its track. Press its badge to open its sheet.')
	stage.append(canvas)

	const resting = { playing: false, pos: () => 0 }
	const seats = Array.from({ length: most }, (_, index) => {
		const out = audio.createGain()
		const meter = audio.createAnalyser()
		meter.fftSize = 256
		out.connect(meter)
		const ring = document.createElement('canvas')
		const track = () => mine[index]
		return {
			index,
			out,
			meter,
			canvas: ring,
			g: ring.getContext('2d'),
			get color() {
				return track()?.color ?? SEAT_COLORS[index]
			},
			get module() {
				return track() ? moduleOf(track().active.id, Boolean(host.setBars)) : empty
			},
			get instance() {
				return track()?.active.surface ?? nothing
			},
			get clock() {
				return track() && !fits(track()) ? { ...clock, ...resting } : clock
			},
			get mix() {
				return track() ? { ...MIX, level: track().level * TOP, mute: track().muted } : { ...MIX, mute: false }
			},
		}
	})
	const loop = () => ({ bars: BARS, beatsPerBar: clock.beats, bpm: clock.bpm })
	const samples = new Float32Array(256)
	const engine = {
		audio,
		master: audio.destination,
		seats,
		solo: -1,
		loop,
		// Steps draws one bar by default; other seats default to four bars and can pick 1, 2, 4 or 8.
		steps: (seat) => {
			const track = mine[seat?.index]
			const bars = track?.bars ?? (seat?.module.id === 'steps' ? 1 : BARS)
			return bars * clock.beats * 4
		},
		ringMap(seat) {
			const G = BARS * clock.beats * 4
			const S = engine.steps(seat)
			if (S === G) return { rep: 1, off: 0 }
			const turns = Math.floor(clock.elapsed() / (clock.stepDur * clock.steps))
			return { rep: G / S, off: ((((turns * G) % S) + S) % S) / S }
		},
		heard: (i) => !mine[i] || heard(mine[i]),
		seatLevel(i) {
			seats[i].meter.getFloatTimeDomainData(samples)
			return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)
		},
		transport: {
			clock: {
				now: () => performance.now(),
				pos() {
					const turns = clock.turns(clock.elapsed())
					return { loopPhase: turns % 1, loops: Math.floor(turns), beats: turns * BARS * clock.beats, loop: loop() }
				},
			},
		},
	}

	const holds = (i) => (loopjam ? loopjam.mySeat() === i : !!mine[i] && mine[i] === held())
	const view = createView(canvas, engine, {
		stage,
		margins: { strip: 0, bottom: 24, ...host.margins },
		tone: false,
		beatNow: host.beatNow,
		occupant(i) {
			if (loopjam) return loopjam.occupant(i)
			if (!mine[i]) return { name: '', label: '' }
			const name = holds(i) ? 'you' : String(i + 1)
			return { name, label: name, me: holds(i) }
		},
		audience: () => (loopjam ? loopjam.audience() : []),
		canDraw: holds,
		canReach: (i) => (loopjam ? !!mine[i] && !loopjam.otherAt(i) : !!mine[i]),
		onReach(i) {
			if (loopjam && !loopjam.sit(i)) return
			focus(mine[i])
		},
		onSit(i) {
			if (loopjam) {
				if (holds(i)) {
					if (host.sheet !== false) view.setFocus(view.focus.on ? -1 : i)
					return
				}
				if (loopjam.otherAt(i)) return
				if (loopjam.sit(i)) {
					focus(mine[i])
					// As in Jam: sitting at a bare seat opens its sheet; one with a drawing playing stays as it is.
					if (host.sheet !== false && !mine[i].active.count()) view.setFocus(i)
				}
				return
			}
			if (holds(i)) {
				// A host that already shows the track flat has no use for a second sheet.
				if (host.sheet !== false) view.setFocus(view.focus.on ? -1 : i)
				return
			}
			if (mine[i]) return focus(mine[i])
			// The next free ring, whichever empty badge you press. As in Jam, a bare one opens to be drawn on.
			host.addTrack()
			view.setFocus(mine.indexOf(held()))
		},
		onWipe: host.clear,
		onMute: (i) => host.adjust(mine[i], { muted: !mine[i].muted }),
		onMix: (i, { level }) => host.adjust(mine[i], { level: Math.min(1, level / TOP) }),
		onBars: host.setBars ? (i, n) => host.setBars(mine[i], n) : undefined,
		onPointer(i, { type, x, y, alt, button }) {
			const seat = seats[i]
			const shape = view.focus.on && view.focus.seat === i ? 'sheet' : 'ring'
			const rub = alt || button === 2
			host.draw(mine[i], { type, x, y, alt: rub, shape, w: seat.w, h: seat.h })
			view.showCursor('me', i, x, y, '', rub)
			loopjam?.cursor(i, x, y, type !== 'up')
			heart.glance?.(i, 1400)
		},
	})
	const heart = createHeart({
		engine,
		after: canvas,
		geom() {
			const center = view.center()
			if (center) center.moving = view.moving
			return center
		},
	})
	const harmony = loopjam
		? createHarmony({
				canvas,
				view,
				transport: loopjam.transport,
				heart,
				engine,
				readOnly: Boolean(host.hasBacking?.()),
			})
		: null

	// The track in hand, or which tracks there are, changed.
	function follow() {
		mine.forEach((track, i) => {
			track.tap.disconnect()
			track.tap.connect(seats[i].out)
		})
		if (view.focus.on) view.setFocus(mine.indexOf(held()))
	}
	follow()

	function back(e) {
		if (e.key !== 'Escape' || e.defaultPrevented || !view.focus.on || document.querySelector(':popover-open:not(.kit-tip)')) return
		view.setFocus(-1)
	}
	window.addEventListener('keydown', back)

	return {
		follow,
		view,
		dispose() {
			window.removeEventListener('keydown', back)
			for (const track of mine) track.tap.disconnect()
			harmony?.destroy()
			heart.destroy?.()
			view.dispose()
			canvas.remove()
		},
	}
}
