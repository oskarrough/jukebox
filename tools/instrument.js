import { ROOTS } from '../jam/src/instruments/lib/kit.js'
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi, prefersFlats } from '../src/key.js'
import { parse } from '../src/score.js'
import { createSurfaces, defaultSound, drumRows, rowLayout } from './surfaces.js'

// Your part's channels stay put even when the score gains or loses a voice.
export const sounds = parse(INSTRUMENTS.map(({ name }) => `voice your_${name} ${name}`).join('\n')).song.voices
const named = (inst) => sounds.find((v) => v.inst === inst)

// Drums from bottom to top, Gears from inside out: root, fifth and octave, in the same register as Jam’s kit.
const root = (key) => ROOTS.C + (key?.pc ?? 0)
export const rowPitch = (key, row) => root(key) + [0, 7, 12][row]

// One selection per part. Until you choose a sound, each surface starts as it did on its own.
export function createInstrument(surface = 'swarm', row = 0, rows = drumRows.map(({ inst }) => named(inst)), chosen = null) {
	function sound(id = surface, r = row) {
		if (rowLayout(id)) return rows[r]
		return chosen ?? named(defaultSound(id))
	}
	return {
		surface,
		row,
		rows,
		chosen,
		sound,
		// Carry the sound onto the kit, but picking a different row listens to that row, never paints over it.
		change({ surface: next = surface, row: r = row, sound: voice }) {
			const pick = voice ? named(voice.inst) : chosen && r !== row ? rows[r] : chosen
			const kit = rowLayout(next) && pick && pick !== rows[r] ? rows.with(r, pick) : rows
			return createInstrument(next, r, kit, pick)
		},
		// Leave room for simultaneous strikes without changing velocity (which can change the timbre).
		gain(voice) {
			if (surface === 'strum' && voice.drum) return 0.25 // six strings at up to 0.6 each
			if (!rowLayout(surface)) return 1
			const copies = rows.filter((v) => v === voice).length
			return copies < 2 ? 1 : 1 / (voice.drum ? copies : Math.sqrt(copies))
		},
		// Keep the gesture as drawn (including its tuning), and put only what sounded in event.
		// Preview with a partial gesture; for the take pass the clock's start time as well.
		note(gesture, key, startTime = 0) {
			const { surface: id = surface, row: r = row, time = startTime, velocity = 0.6, duration = 0.125 } = gesture
			const voice = sound(id, r)
			const event = { v: sounds.indexOf(voice), t: time - startTime, vel: velocity, d: duration }
			if (voice.drum) {
				// A long wire or string makes a single hit, not a held note.
				if (!rowLayout(id)) event.d = 0.1
			} else {
				event.m = [rowLayout(id) ? rowPitch(key, r) : (gesture.midi ?? root(key) + 12)]
				// Give even a slow attack at least an eighth note to speak.
				if (rowLayout(id)) event.d = Math.max(0.18, 2 * duration)
			}
			const label = voice.drum ? voice.inst : fromMidi(event.m[0], prefersFlats(key))
			const title = !voice.drum && id === 'strum' ? (gesture.chord ?? label) : label
			return { ...gesture, voice, inst: voice.inst, label, title, event }
		},
	}
}

// A part keeps its own drawings. Tag each gesture at the source: the player can be editing
// a different part by the time the note sounds.
export function createPart(name, surface, { playNote, ...ctx }) {
	const instrument = createInstrument(surface)
	const part = {
		name,
		instrument,
		level: instrument.sound().vol,
		muted: false,
		erase: false,
		surfaces: createSurfaces({
			...ctx,
			playNote(note) {
				if (note.surface === 'swarm') note.line = part.surfaces.swarm.surface.state.wires[note.wire]
				playNote({ ...note, part })
			},
		}),
		get active() {
			return part.surfaces[part.instrument.surface]
		},
	}
	return part
}
