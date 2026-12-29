// A named instrument: which surface, which sound (or the kit's three) and how they're set, to put on another
// track. It's names and numbers only, so nothing of the track it came from comes along: no drawing, clip,
// fader, mute, take or kept loop.
import { HELD } from '../src/synth.js'
import { sounds } from './instrument.js'
import { controlFits, rowLayout, validSetting } from './surfaces.js'

// Settings that belong to the drawing, whatever page they're on: Gears' teeth are its rhythm, and a shorter Life
// would put out sparks already thrown. Swarm's seed and flies are its drawing too.
const DRAWN = ['outer', 'middle', 'inner', 'life']
const settings = (id, { controls = [] }) =>
	({ steps: ['swing', 'octave'], swarm: ['range', 'decay'] })[id] ?? controls.filter((name) => !DRAWN.includes(name))

// Null for a dropped clip, which has no name to find it by later.
export function describe({ instrument, surfaces, tones }) {
	const { surface, row, rows, sample } = instrument
	if (sample) return null
	const sheet = surfaces[surface]
	const voices = rowLayout(surface) ? rows : [instrument.sound()]
	const used = settings(surface, sheet).filter((name) => controlFits(name, instrument.sound(), surface))
	const insts = voices.map((v) => v.inst)
	return structuredClone({
		surface,
		row,
		sounds: insts,
		params: Object.fromEntries(used.map((name) => [name, sheet.params[name]])),
		tones: Object.fromEntries(insts.filter((inst) => tones[inst]).map((inst) => [inst, tones[inst]])),
	})
}

// Sets `track` the way `named` says and answers its new instrument, for the player to select. The track's own
// drawing on that surface is what it plays; the others wait, as they do whenever you switch.
export function fit(track, named) {
	const { surface, row, params, tones } = named
	const sheet = track.surfaces[surface]
	for (const [name, value] of Object.entries(params))
		if (settings(surface, sheet).includes(name) && validSetting(value, sheet.specs[name])) sheet.params[name] = value
	track.restoreTones(tones, named.sounds)
	const voices = named.sounds.map((inst) => sounds.find((v) => v.inst === inst))
	if (!rowLayout(surface)) return track.instrument.change({ surface, sound: voices[0] })
	return voices.reduce((next, sound, r) => next.change({ surface, row: r, sound }), track.instrument).change({ row })
}

// Whether `named` can be tried on what `track` is playing. Another surface would play another drawing, and
// changing the sound lets go of a dropped clip for good. A chord held by Drift, Bloom or Sweep has no next onset
// to change at.
export function canTry({ instrument }, named) {
	const sustained =
		['drift', 'bloom', 'sweep'].includes(named.surface) && [instrument.sound().inst, ...named.sounds].some((s) => HELD.includes(s))
	return instrument.surface === named.surface && !instrument.sample && !sustained
}

// `fit`, with the way back: `back` undoes exactly what it set and answers the instrument the track had.
export function tryOn(track, named) {
	const { params } = track.surfaces[named.surface]
	const before = { ...params }
	const tones = structuredClone(track.tones)
	const { instrument } = track
	return {
		instrument: fit(track, named),
		back() {
			Object.assign(params, before)
			track.restoreTones(tones)
			return instrument
		},
	}
}
