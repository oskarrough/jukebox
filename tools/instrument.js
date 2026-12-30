import { breathEvents, interpretationOf } from '../jam/src/instruments/lib/contour-interpretation.js'
import { fireSound } from '../jam/src/instruments/embers.js'
import { kit, ROOTS } from '../jam/src/instruments/lib/kit.js'
import { INSTRUMENTS } from '../src/instruments.js'
import { fromMidi, prefersFlats, scaleOf } from '../src/key.js'
import { parse, parseChord } from '../src/score.js'
import { HELD } from '../src/synth.js'
import { RESTS } from './string-length.js'
import { INK } from './strum.js'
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

// A setting either shapes the gesture itself (breath, bow or kick) or a property read by
// the synth at each attack. Null is significant: the original strikes and motor, not zero.
const shapes = { normal: '', rise: '<', fall: '>', swell: '<>' }
const breath = { name: 'breath', choices: shapes }
const strike = { name: 'strike', field: 'spot', choices: { centre: 0, normal: null, rim: 1 } }
const hat = { name: 'articulation', initial: 'closed', choices: { closed: 'closed', open: 'open', foot: 'foot' } }
const tones = {
	hat,
	ohat: { ...hat, initial: 'open' },
	ride: { name: 'zone', initial: 'bow', choices: { bow: false, bell: true } },
	brush: { name: 'stroke', initial: 'tap', choices: { tap: false, sweep: true } },
	flute: breath,
	trumpet: breath,
	sax: breath,
	bassclarinet: breath,
	cello: { name: 'bow', choices: shapes },
	guitar: {
		name: 'pick',
		field: 'bright',
		initial: 'nylon',
		choices: { nylon: INK.nylon.bright, steel: INK.steel.bright, flamenco: INK.nylon.bright },
	},
	upright: { name: 'pluck', field: 'spot', choices: { bridge: 0, normal: null, neck: 1 } },
	vibes: { name: 'motor', field: 'motor', choices: { off: 0, slow: 2, normal: null, fast: 8 } },
	piano: { name: 'tone', field: 'bright', choices: { mellow: 0.4, normal: 1, bright: 2.5 } },
	rhodes: { name: 'pickup', field: 'bright', choices: { warm: 0.6, normal: 1, bark: 1.8 } },
	asnare: strike,
	atom: strike,
	akick: { name: 'pedal', choices: { light: 0.5, normal: 1, hard: 1.6 } },
}

// A track keeps its own drawings. Tag each gesture at the source: the player can be editing
// a different track by the time the note sounds.
export function createTrack(name, surface, { playNote, ...ctx }) {
	const instrument = createInstrument(surface)
	const tone = Object.fromEntries(Object.entries(tones).map(([inst, { name, initial = 'normal' }]) => [inst, { [name]: initial }]))
	const setting = (inst) => tone[inst][tones[inst].name]
	// Channels outlive changes of sound. Read this track's current value, never change the
	// shared palette, and give Keep a plain snapshot of precisely what sounded.
	const voices = sounds.map((voice) => {
		const { inst } = voice
		const spec = tones[inst]
		if (!spec?.field) return voice
		// Flamenco is the nylon guitar with its strings set low, as `action=low` in a score.
		if (inst === 'guitar')
			return {
				...voice,
				get bright() {
					return spec.choices[setting(inst)]
				},
				get action() {
					return track.action
				},
			}
		return {
			...voice,
			get [spec.field]() {
				return spec.choices[setting(inst)]
			},
		}
	})
	const fireInputs = new Map()
	const track = {
		name,
		instrument,
		voices,
		level: instrument.sound().vol,
		muted: false,
		erase: false,
		// How far Strum's live strings are let out (string-length.js). Held, never kept: a reload is a guitar again.
		length: 0,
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
			const names = { steps: ['swing', 'octave'], swarm: ['range', 'decay', 'seed', 'trails'] }[id] ?? controls ?? []
			const list = names
				.filter((name) => controlFits(name, sound, id))
				.map((name) => ({ ...specs[name], id: `${id}.${name}`, owner: 'surface', target: 'next-note', name, value: params[name] }))
			if (id === 'strum' && inst === 'guitar' && ctx.lengthText)
				list.push({
					id: 'strum.length',
					owner: 'sound',
					target: 'ringing',
					name: 'length',
					value: track.length,
					text: ctx.lengthText(track.length),
					rests: RESTS.map((r) => r.at),
					min: 0,
					max: 1,
					step: 0.001,
				})
			const spec = tones[inst]
			// Scribble scans one dry render, not a series of attacks. Only offer controls that reach it.
			if (spec && (id !== 'scribble' || spec.field === 'bright' || spec.field === 'spot')) {
				const { name, choices } = spec
				list.push({ id: `${inst}.${name}`, owner: 'sound', target: 'next-note', name, options: Object.keys(choices), value: setting(inst) })
			}
			return list
		},
		setControl(id, value) {
			const c = track.controls().find((item) => item.id === id)
			if (!c || value === c.value || !validSetting(value, c)) return false
			if (id === 'strum.length') {
				track.length = value
				return true
			}
			const params = c.owner === 'surface' ? track.active.params : tone[track.instrument.sound().inst]
			params[c.name] = value
			if (id === 'embers.crackle' && !value) track.cutFire()
			return true
		},
		// The settings of every sound that has some, in use or not, for a reload to put back.
		tones: tone,
		restoreTones(saved, insts = Object.keys(tones)) {
			// A name saved before its sound had a control should still play the original sound.
			for (const inst of insts) {
				if (!tones[inst]) continue
				const { name, initial = 'normal', choices } = tones[inst]
				const value = saved?.[inst]?.[name]
				tone[inst][name] = typeof value === 'string' && Object.hasOwn(choices, value) ? value : initial
			}
		},
		get steel() {
			return tone.guitar.pick === 'steel'
		},
		get action() {
			return tone.guitar.pick === 'flamenco' ? 'low' : null
		},
		// Resolve the actual sound (including a different kit row or a temporary audition) before
		// shaping it. A scheduled note keeps its gesture when the next one changes.
		note(gesture, key, startTime, source = track.instrument) {
			const note = source.note(gesture, key, startTime)
			// A live snare asks the synth to remember this stroke and its seed for Keep.
			if (note.inst === 'asnare' && gesture.track) note.event.snareSlot = null
			const spec = tones[note.inst]
			if (spec?.field) {
				const voice = voices[note.event.v]
				if (voice[spec.field] !== note.voice[spec.field] || voice.action !== note.voice.action) note.voice = { ...voice }
			} else if (spec && (gesture.surface ?? source.surface) !== 'scribble') {
				const value = spec.choices[setting(note.inst)]
				if (note.inst === 'brush') {
					if (value) {
						note.event.sweep = true
						note.event.d = gesture.duration ?? note.event.d
						note.title = note.label = 'brush sweep'
					} else if (gesture.track) {
						// The synth fills in which tap it played so Keep can replay that exact one.
						note.event.brushSlot = null
					}
				} else if (note.inst === 'ride') {
					if (value) {
						note.event.ride = 'bell'
						note.title = note.label = 'ride bell'
					}
				} else if (spec.name === 'articulation') {
					// Gears can open one tooth. A foot stroke never strikes with the stick.
					const how = value === 'foot' ? value : (gesture.hat ?? value)
					if (how !== spec.initial) {
						note.event.hat = how
						note.title = note.label = how === 'foot' ? 'hat pedal' : `${how} hat`
					}
				} else if (note.inst === 'akick') note.event.vel = Math.min(1.5, note.event.vel * value)
				else if (value) {
					for (const event of note.event.slur?.run ?? [note.event])
						event.breath = [{ at: 0, d: event.d, shape: value, vel: 1, vib: null, flutter: false }]
				}
			}
			if (note.inst === 'guitar' && track.steel) note.steel = true
			if (note.inst === 'guitar' && track.action && !note.steel) note.action = track.action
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
			// Like a breath, a sweep runs from one gap to the next without restarting at every dip.
			if (id === 'contour' && sound.inst === 'brush' && tone.brush.stroke === 'sweep') return 'breath'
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
