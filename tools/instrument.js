import { breathEvents, interpretationOf } from '../jam/src/instruments/lib/contour-interpretation.js'
import { fireSound } from '../jam/src/instruments/embers.js'
import { kit, ROOTS } from '../jam/src/instruments/lib/kit.js'
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi, prefersFlats, scaleOf } from '../src/key.js'
import { parse, parseChord } from '../src/score.js'
import { HELD } from '../src/synth.js'
import { INK } from './strum-guitar.js'
import { controlFits, createSurfaces, defaultSound, drumRows, rowLayout, validSetting } from './surfaces.js'

// Your track's channels stay put even when the score gains or loses a voice.
export const sounds = parse(INSTRUMENTS.map(({ name }) => `voice your_${name} ${name}`).join('\n')).song.voices
const named = (inst) => sounds.find((v) => v.inst === inst)

// A local sample borrows the mallet channel's fader and send, not its voice.
// Keep its identity separate so both the gesture and the audition choose a strike.
const sampleVoice = { name: 'your_sample', inst: 'sample', drum: false }
export const channelOf = (voice) => sounds.indexOf(voice === sampleVoice ? named('vibes') : voice)

// Drums from bottom to top, Gears from inside out: root, fifth and octave, in the same register as Jam’s kit.
const root = (key) => ROOTS.C + (key?.pc ?? 0)
export const rowPitch = (key, row) => root(key) + [0, 7, 12][row]

// Bloom opens the backing chord in Jam's register: root, third, fifth, seventh, ninth.
// A written colour wins (A7b9 keeps its Bb); fill missing upper tones from the song's key.
export function bloomChord(tuning, key) {
	if (!tuning) return null
	const { chord, midi } = tuning
	const { root: pc, bass, ivs } = parseChord(chord)
	// The low string includes any transposition, and is the bass, not always the root.
	const base = root(key)
	const shifted = midi[0] - (bass ?? pc) + pc
	const low = base + ((((shifted - base) % 12) + 12) % 12)
	const scale = scaleOf(key)
	const third = ivs.find((i) => i >= 2 && i <= 5) ?? (ivs.includes(17) ? 5 : 0)
	const fifth = ivs.find((i) => i >= 6 && i <= 8)
	const seventh = ivs.find((i) => i >= 9 && i <= 11) ?? (scale.has((low + 10) % 12) ? 10 : 11)
	const ninth = ivs.find((i) => i >= 13 && i <= 15) ?? (scale.has((low + 14) % 12) ? 14 : 13)
	return { chord, tones: [0, third, fifth, seventh, ninth].map((i) => low + i) }
}

// One selection per track. Until you choose a sound, each surface starts as it did on its own.
export function createInstrument(surface = 'swarm', row = 0, rows = drumRows.map(({ inst }) => named(inst)), chosen = null, sample = null) {
	function sound(id = surface, r = row) {
		if (rowLayout(id)) return rows[r]
		if (sample) return sampleVoice
		return chosen ?? named(defaultSound(id))
	}
	return {
		surface,
		row,
		rows,
		chosen,
		// Temporary, never the chosen sound or a kit row that recovery writes.
		sample,
		sound,
		// Carry the sound onto the kit, but picking a different row listens to that row, never paints over it.
		change({ surface: next = surface, row: r = row, sound: voice, sample: clip = sample }) {
			const pick = voice ? named(voice.inst) : chosen && r !== row ? rows[r] : chosen
			const kit = rowLayout(next) && pick && pick !== rows[r] ? rows.with(r, pick) : rows
			return createInstrument(next, r, kit, pick, voice || rowLayout(next) ? null : clip)
		},
		// Leave room for simultaneous strikes without changing velocity (which can change the timbre).
		gain(voice) {
			if (surface === 'strum' && voice.drum) return 0.25 // six strings at up to 0.6 each
			if (!rowLayout(surface)) return 1
			const copies = rows.filter((v) => v.inst === voice.inst).length
			return copies < 2 ? 1 : 1 / (voice.drum ? copies : Math.sqrt(copies))
		},
		// Keep the gesture as drawn (including its tuning), and put only what sounded in event.
		// Preview with a partial gesture; for the take pass the clock's start time as well.
		note(gesture, key, startTime = 0) {
			const { surface: id = surface, row: r = row, time = startTime, velocity = 0.6, duration = 0.125 } = gesture
			const voice = sound(id, r)
			let event = { v: channelOf(voice), t: time - startTime, vel: velocity, d: duration }
			if (gesture.interpretation === 'breath' && voice.inst === 'flute') event = breathEvents(gesture, event)[0]
			else if (voice.drum) {
				// A long wire or string makes a single hit, not a held note.
				if (!rowLayout(id) && id !== 'scribble') event.d = 0.1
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

const breath = { normal: '', rise: '<', fall: '>', swell: '<>' }
const toneOptions = (name) => Object.keys(name === 'breath' ? breath : INK)

// A track keeps its own drawings. Tag each gesture at the source: the player can be editing
// a different track by the time the note sounds.
export function createTrack(name, surface, { playNote, ...ctx }) {
	const instrument = createInstrument(surface)
	const tone = { trumpet: { breath: 'normal' }, flute: { breath: 'normal' }, guitar: { pick: 'nylon' } }
	// The worker already has these two picks. The synth (including picker auditions) reads the
	// same brightness at each attack from this track's own guitar, never the shared palette.
	const guitar = named('guitar')
	const voices = sounds.with(sounds.indexOf(guitar), {
		...guitar,
		get bright() {
			return INK[tone.guitar.pick].bright
		},
	})
	const fireInputs = new Map()
	const track = {
		name,
		instrument,
		voices,
		level: instrument.sound().vol,
		muted: false,
		erase: false,
		// A throw can be in flight when Crackle reaches zero. Check again on landing,
		// and give fire alone a path we can cut even after Web Audio has the strike.
		fire(input, noise) {
			if (!track.surfaces.embers.params.crackle) return
			if (!fireInputs.has(input)) {
				const bus = ctx.audio.createGain()
				bus.connect(input)
				fireInputs.set(input, bus)
			}
			fireSound(ctx.audio, fireInputs.get(input), noise)
		},
		cutFire() {
			for (const bus of fireInputs.values()) bus.disconnect()
			fireInputs.clear()
		},
		get active() {
			return track.surfaces[track.instrument.surface]
		},
		// Only Jam parameters that affect the chosen sound or the drawing itself.
		controls() {
			const { id, params, specs, controls } = track.active
			const sound = track.instrument.sound()
			const { inst } = sound
			const names = id === 'steps' ? ['swing', 'octave'] : (controls ?? [])
			const list = names
				.filter((name) => controlFits(name, sound, id))
				.map((name) => ({ ...specs[name], id: `${id}.${name}`, owner: 'surface', target: 'next-note', name, value: params[name] }))
			for (const [name, value] of Object.entries(tone[inst] ?? {})) {
				if (id === 'scribble' && name === 'breath') continue
				list.push({ id: `${inst}.${name}`, owner: 'sound', target: 'next-note', name, options: toneOptions(name), value })
			}
			return list
		},
		setControl(id, value) {
			const c = track.controls().find((item) => item.id === id)
			if (!c || value === c.value || !validSetting(value, c)) return false
			const params = c.owner === 'surface' ? track.active.params : tone[track.instrument.sound().inst]
			params[c.name] = value
			if (id === 'embers.crackle' && !value) track.cutFire()
			return true
		},
		// The settings of every sound that has some, in use or not, for a reload to put back.
		tones: tone,
		restoreTones(saved) {
			for (const [inst, settings] of Object.entries(tone))
				for (const name of Object.keys(settings)) {
					const value = saved?.[inst]?.[name]
					if (toneOptions(name).includes(value)) settings[name] = value
				}
		},
		get steel() {
			return tone.guitar.pick === 'steel'
		},
		// Resolve the actual sound (including a different kit row or a temporary audition) before
		// shaping it. A scheduled note keeps its gesture when the next one changes.
		note(gesture, key, startTime, source = track.instrument) {
			const note = source.note(gesture, key, startTime)
			const shape = breath[tone[note.inst]?.breath]
			if (shape && gesture.surface !== 'scribble')
				for (const event of note.event.slur?.run ?? [note.event])
					event.breath = [{ at: 0, d: event.d, shape, vel: 1, vib: null, flutter: false }]
			if (note.inst === 'guitar' && track.steel) note.steel = true
			if (gesture.surface) note.octave = track.surfaces[gesture.surface].params.octave
			return note
		},
		audition(key, sound, recent) {
			const { id, params, surface } = track.active
			const step = id === 'drums' ? (ctx.clock.gridDur ?? ctx.clock.stepDur) : ctx.clock.stepDur
			const duration = rowLayout(id) ? step : (params.decay ?? 0.4)
			let midi = recent?.event.m?.[0]
			// Listen in the current register, not the one the last take was played in.
			if (id === 'steps') {
				const cells = surface.state.s
				const cell = cells[recent?.step] || cells.find(Boolean)
				midi = kit(ctx.audio).degree(cell?.[0] ?? 5, params.octave + 1)
			} else if (midi != null && recent.octave != null) midi += (params.octave - recent.octave) * 12
			else if (midi == null && params.octave != null) midi = kit(ctx.audio).degree(0, params.octave + (id === 'bass' ? -2 : 1))
			return track.note({ midi, duration }, key, 0, sound ? track.instrument.change({ sound }) : track.instrument)
		},
	}
	track.surfaces = createSurfaces({
		...ctx,
		interpretation(id) {
			const sound = track.instrument.sound(id)
			if (id === 'contour') return interpretationOf(sound)
			if (sound.drum) return 'hits'
			return ctx.holdNote && HELD.includes(sound.inst) ? 'held' : 'struck'
		},
		// Live bends are not fixed notes. Send them straight to the selected channel, never through the take.
		holdNote: ctx.holdNote && ((note) => ctx.holdNote(note, sounds.indexOf(track.instrument.sound(note.surface)))),
		playFire(noise) {
			if (track.surfaces.embers.params.crackle) ctx.playFire?.(noise)
		},
		playNote(note) {
			if (note.surface === 'swarm') note.line = track.surfaces.swarm.surface.state.wires[note.wire]
			playNote({ ...note, track })
		},
	})
	return track
}
