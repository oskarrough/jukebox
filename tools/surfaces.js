import { registry } from '../jam/src/instruments/index.js'
import { marblesOf, parseMarbles } from '../jam/src/instruments/bell.js'
import { W } from '../jam/src/instruments/tide.js'
import { openSurface } from '../jam/src/track.js'
import { HELD } from '../src/synth.js'
import { onGrid, stepPages } from './steps.js'

export const drumRows = [
	{ mark: '●', name: 'Bottom', inst: 'kick' },
	{ mark: '■', name: 'Middle', inst: 'snare' },
	{ mark: '◆', name: 'Top', inst: 'hat' },
]

// Inside out on Gears is bottom to top on Drums: one kit per track.
const gearSizes = ['outer', 'middle', 'inner']
const gearRows = drumRows.map((row, i) => ({ ...row, name: ['Inner', 'Middle', 'Outer'][i] }))

// A snapshot for the inspector and gesture readout. Zero means no hit.
export function drumLevels({ hits, vel }) {
	return drumRows.map((_, row) => hits.map((mask, step) => (mask & (1 << row) ? vel[step][row] : 0)))
}

// Strum's example: in each bar a whole strum down, then the top three strings on the way back up.
const strums = (bar) =>
	Array.from({ length: 8 }, (_, k) => (k % 2 ? [5, 4, 3] : [0, 1, 2, 3, 4, 5]).map((j) => [k * (bar / 2), j, k % 2 ? 0.6 : 0.8])).flat()

// A beat at a time on the shorter sheets. In five, accent the three then the two.
function gridExample(id, { beats, steps }) {
	const bar = beats * steps
	const accent = (i) => i % bar === 0 || (beats === 5 && i % bar === 3 * steps)
	const cells = Array.from({ length: bar }, (_, i) => (i % steps ? 0 : [2 + i / steps, 1, accent(i) ? 8 : 5, 9]))
	if (id === 'steps') return { v: 2, len: bar, s: cells }
	if (id === 'strum') return { hits: strums(bar) }
	if (id === 'bass')
		return {
			riff: cells
				.map((c) => (c ? c[0] : '.'))
				.join('')
				.repeat(4),
			ink: '0'.repeat(bar * 4),
		}
	const hits = Array.from({ length: bar * 4 }, (_, i) => (accent(i) ? 1 : i % steps ? 0 : 2))
	return { hits, vel: hits.map(() => [8, 5, 4]) }
}

// The strums drawn, one per place written; nylon and steel on the same place stay two.
export const strumsOf = (hits) => [...new Map(hits.map(([slot, , , steel]) => [`${slot} ${!!steel}`, { slot, steel: !!steel }])).values()]

// Host choices only. Jam owns each drawing, gesture, clock step, glyph and parameter spec.
// A track uses one sound at a time (one per row on Drums and Gears), so leave Jam's per-mark inks out.
const { hits, vel } = registry.get('drums').sample(64)
// Kick on one, softer answers on two and three, a pickup into the next four bars.
const waltzHits = Array.from({ length: 48 }, (_, i) => [1, 0, 4, 0, 2, 0, 4, 0, 2, 0, 4, 0][i % 12])
waltzHits[47] = 2
const { riff } = registry.get('bass').sample(64)
const marbles = parseMarbles(registry.get('bell').sample(64).marbles)
// Two hills, then a rising line. Two breaths, many pitches, three landings.
const hills = Array.from({ length: 64 }, (_, s) => {
	if (s < 40) return +(0.5 + 0.3 * Math.cos((s / 10) * Math.PI)).toFixed(3)
	return s < 46 || s > 61 ? null : +(0.75 - (s - 46) * 0.03).toFixed(3)
})
const lines = ({ ys }) => ys.filter((y, s) => y !== null && ys.at(s - 1) === null).length || Number(ys[0] !== null)
const sheets = {
	swarm: {
		params: { seed: 1, count: 6 },
		empty: { wires: [] },
		example: { wires: [[0.19, 0.67, 0.81, 0.39]] },
		help: 'Drag to draw a wire, tap one to cut it. Tap empty space to release a fly, tap a fly to catch it.',
		what: 'wires',
		trigger: 'wire crossing',
		count: ({ wires }) => wires.length,
		source: (n) => ({ short: `W${n.wire + 1}`, full: `Wire ${n.wire + 1} · Fly ${n.fly + 1}` }),
	},
	steps: {
		params: { octave: -1 },
		empty: { v: 2, len: 16, s: Array(16).fill(0) },
		waltz: { v: 2, len: 12, s: [[2, 3, 8, 9], 0, 0, 0, [5, 2, 5, 9], 0, 0, 0, [7, 2, 5, 9], 0, 0, 0] },
		example: { v: 2, len: 16, s: [[5, 3, 7, 9], 0, 0, 0, 0, 0, [7, 2, 5, 9], 0, 0, 0, [8, 2, 6, 9], 0, 0, [6, 1, 4, 4], 0, 0] },
		help: 'Tap or drag to draw notes. Hold one for loudness, pull its knob for length.',
		what: 'notes',
		trigger: 'step you draw',
		count: ({ s }) => s.filter(Boolean).length,
		source: (n) => ({ short: `S${n.step + 1}`, full: `Step ${n.step + 1}` }),
	},
	drums: {
		rows: drumRows,
		empty: { hits: hits.map(() => 0), vel },
		example: { hits, vel },
		waltz: { hits: waltzHits, vel: waltzHits.map((_, i) => [8, i === 47 ? 3 : 5, 4]) },
		help: 'Tap for a hit. Higher hits harder. Drag to paint, Shift-drag to erase.',
		what: 'hits',
		count: (state) => drumLevels(state).flat().filter(Boolean).length,
		source(n) {
			const { mark, name } = drumRows[n.row]
			return { short: `${mark}${n.step + 1}`, full: `${name} row · Step ${n.step + 1}` }
		},
	},
	strum: {
		sound: 'guitar',
		empty: { hits: [] },
		example: { hits: strums(16) },
		waltz: { hits: strums(12) },
		help: 'Swipe across the strings where you want the strum, faster for louder. Shift-drag to erase.',
		what: 'strums',
		trigger: 'string you cross',
		count: ({ hits }) => strumsOf(hits).length,
		source: (n) => ({ short: `≋${n.step + 1}`, full: `Strum at step ${n.step + 1} · String ${n.string + 1}` }),
	},
	bass: {
		sound: 'synbass',
		empty: { riff: '.'.repeat(64), ink: '0'.repeat(64) },
		example: { riff, ink: '0'.repeat(riff.length) },
		waltz: { riff: ['0.....3.5...', '2...5.....2.', '3.....2.3...', '3...3.....53'].join(''), ink: '0'.repeat(48) },
		help: 'Draw a riff. Pull the knot to stretch it or squeeze it. Tap a note to remove it.',
		what: 'notes',
		trigger: 'riff note',
		count: ({ riff }) => riff.replaceAll('.', '').length,
		controls: ['octave'],
		source: (n) => ({ short: `B${n.cell + 1}`, full: `Bass cell ${n.cell + 1} · Step ${n.step + 1}` }),
	},
	bell: {
		sound: 'glock',
		empty: { marbles: '' },
		example: { marbles: marblesOf(marbles.map((m) => ({ ...m, i: 0 }))) },
		help: 'Tap to drop a marble. Drag up to make it bounce. Tap a marble to remove it.',
		what: 'marbles',
		trigger: 'marble strike',
		count: ({ marbles }) => parseMarbles(marbles).length,
		controls: ['octave'],
		source: (n) => ({
			short: `M${n.marble + 1}`,
			full: `Marble ${n.marble + 1} · ${n.bounce ? `Bounce ${n.bounce}` : 'Landing'} · Step ${n.step + 1}`,
		}),
	},
	orbits: {
		sound: 'marimba',
		empty: { planets: [] },
		help: 'Place a planet. Drag outward to grow it. It plays at twelve o’clock. Tap it to remove it.',
		what: 'planets',
		trigger: 'pass through twelve o’clock',
		count: ({ planets }) => planets.length,
		controls: ['octave', 'range', 'decay', 'snap'],
		source: (n) => ({ short: `P${n.planet + 1}`, full: `Planet ${n.planet + 1} · Step ${n.step + 1}` }),
	},
	tide: {
		sound: 'rhodes',
		empty: { tide: '.'.repeat(W), ink: '0'.repeat(W) },
		example: { tide: registry.get('tide').sample(64).tide, ink: '0'.repeat(W) },
		help: 'Draw a wave across the chord. Each thread you cross plays a note. Shift-drag to erase.',
		what: 'waves',
		trigger: 'thread crossing',
		count: ({ tide }) => tide.match(/[^.]+/g)?.length ?? 0,
		controls: ['octave'],
		source: (n) => ({ short: `T${n.step + 1}`, full: `Tide · ${n.chord} · Step ${n.step + 1} · Point ${n.sample + 1}` }),
	},
	gears: {
		rows: gearRows,
		empty: { gears: gearRows.map(() => ({ k: 0, rot: 0 })) },
		help: 'Tap a dot for a pulse. Drag round to turn a gear, in or out for fewer or more pulses.',
		what: 'pulses',
		count: ({ gears }, params) => gears.reduce((sum, g, i) => sum + Math.min(g.k, params[gearSizes[i]]), 0),
		controls: gearSizes,
		source: (n) => ({
			short: `G${n.gear + 1}·${n.tooth + 1}`,
			full: `${gearRows[n.row].name} gear · Tooth ${n.tooth + 1} · Step ${n.step + 1}`,
		}),
	},
	embers: {
		sound: 'celesta',
		empty: { sparks: [] },
		help: 'Tap or drag to throw sparks. Flick up to fan them back to life. Shift-drag to erase.',
		how: 'Sparks pop on the beat grid and come back each loop. Life sets how many loops they last. Set it to zero to keep them alight.',
		what: 'sparks',
		trigger: 'spark',
		count: ({ sparks }) => sparks.length,
		controls: ['life', 'range', 'crackle'],
		source: (n) => ({
			short: `E${n.ember}`,
			full: `Spark ${n.ember} · Step ${n.step + 1} · ${Math.round(n.x * 100)}% across, ${Math.round((1 - n.y) * 100)}% up`,
		}),
	},
	contour: {
		sound: 'flute',
		params: { octave: 1 },
		empty: { ys: Array(64).fill(null) },
		example: { ys: hills },
		help: 'Draw left to right over four bars. Leave gaps for rests. Shift-drag to erase.',
		how: 'One flute breath or brush sweep per line. Other pitched sounds strike each new pitch. Drums tap at the start and at the bottom of each hill.',
		what: 'lines',
		trigger: 'line start or landing',
		count: lines,
		controls: ['octave', 'range'],
		source(n) {
			const step = `Step ${n.slot + 1}`
			let from = n.interpretation === 'landings' ? 'Landing' : 'Note'
			if (n.event?.sweep) from = 'Brush sweep'
			else if (n.interpretation === 'breath')
				from = n.notes[0].slot === n.slot ? 'Breath starts' : `Breath from step ${n.notes[0].slot + 1}`
			return { short: `L${n.slot + 1}`, full: `${from} · ${step} · ${Math.round((1 - n.y) * 100)}% up` }
		},
	},
	drift: {
		sound: 'strings',
		cutOnChange: true,
		empty: { stones: [] },
		example: {
			stones: [
				{ x: 0.2, y: 0.65 },
				{ x: 0.51, y: 0.31 },
				{ x: 0.8, y: 0.57 },
			],
		},
		help: 'Tap to drop a stone. Drag sideways for pitch, up for brightness. Tap again to lift it.',
		how: 'Held sounds, like strings or choir, bend as you drag. Other notes strike at the crest of each ripple. Drums hit at the stone’s place across the loop. Only strikes go into the take.',
		what: 'stones',
		trigger: 'stone',
		count: ({ stones }) => stones.length,
		controls: ['octave', 'range'],
		source: (n) => ({
			short: `D${n.step + 1}`,
			full: `Stone ${Math.round(n.x * 100)}% across, ${Math.round((1 - n.y) * 100)}% up · Step ${n.step + 1}`,
		}),
	},
	bloom: {
		sound: 'strings',
		cutOnChange: true,
		empty: { ys: Array(64).fill(null) },
		example: {
			ys: Array.from({ length: 64 }, (_, i) => (i % 32 >= 29 ? null : +(0.86 - 0.79 * Math.sin((Math.PI * (i % 32)) / 30)).toFixed(2))),
		},
		help: 'Draw across the chords. Rise through the lines to add a seventh, a ninth and a high fifth. Shift-drag to erase.',
		how: 'Held sounds, like strings or choir, sustain the chord and bend into the next. Other notes strike on entry and each chord change, then only as new tones open. Drums hit once for each opening. Only strikes go into the take.',
		what: 'lines',
		trigger: 'chord opening',
		count: lines,
		controls: ['octave'],
		source: (n) => ({ short: `B${n.slot + 1}`, full: `Bloom · ${n.chord} · Step ${n.step + 1} · ${Math.round((1 - n.y) * 100)}% open` }),
	},
	sweep: {
		sound: 'saw',
		cutOnChange: true,
		empty: { auto: Array(64).fill(null) },
		example: {
			auto: Array.from({ length: 64 }, (_, i) =>
				i % 8 ? null : [+(0.5 + 0.38 * Math.cos((i * Math.PI) / 16)).toFixed(2), i < 32 ? 0.1 : 0.75],
			),
		},
		help: 'Hold and move. Up opens the filter, right adds resonance. Play to record your moves. Shift-drag to erase.',
		how: 'Held sounds, like strings or choir, sustain the chord. Other sounds strike on each beat through the same filter. The drawing keeps your moves; Keep can’t copy the filter yet.',
		what: 'moves',
		trigger: 'beat under the filter',
		count: ({ auto }) => auto.filter(Boolean).length,
		controls: ['octave', 'pump'],
		source: (n) => ({
			short: `S${n.step + 1}`,
			full: `Sweep · Step ${n.step + 1} · ${Math.round((1 - n.y) * 100)}% open · ${Math.round(n.x * 100)}% resonance`,
		}),
	},
	scribble: {
		sound: 'piano',
		cutOnChange: true,
		empty: { pts: [] },
		example: {
			pts: Array.from({ length: 96 }, (_, i) => {
				const t = i / 95
				const x = 0.1 + 0.8 * t + 0.07 * Math.sin(10 * Math.PI * t)
				const y = 0.5 + 0.32 * Math.sin(6 * Math.PI * t)
				return [+x.toFixed(3), +y.toFixed(3), ...(i === 0 ? [1, 0.2] : i === 48 ? [1, 0.04] : [0])]
			}),
		},
		help: 'Draw through one sound, left to right from attack to tail. Higher plays faster and higher. Quick strokes make shorter grains. Shift-drag to erase.',
		how: 'The drawing plays in stroke order. Even a drum hit changes pitch. Keep can’t copy the grains yet.',
		what: 'strokes',
		trigger: 'grain',
		count: ({ pts }) => pts.filter((p) => p[2]).length,
		controls: ['octave', 'range'],
		source: (n) => ({
			short: `G${Math.round(n.scan * 100)}%`,
			full: `Grain · ${Math.round(n.scan * 100)}% into the sound · ${Math.round(n.duration * 1000)} ms`,
		}),
	},
}

// Both pickers show exactly the modules we can play, in the same order.
export const playable = Object.keys(sheets).map((id) => registry.get(id))
export const rowLayout = (id) => sheets[id].rows
export const rowLabel = (id, r) => `${rowLayout(id)[r].name} ${id === 'gears' ? 'gear' : 'row'}`
export const surfaceHelp = (id) => sheets[id].help
export const defaultSound = (id) => sheets[id].sound ?? 'vibes'

// Sweep ducks held notes on the beat. A strike is its own pulse.
export function controlFits(name, sound, id) {
	// Scribble transposes a recording, even when it’s a drum hit.
	if (id === 'scribble') return true
	if (name === 'pump') return HELD.includes(sound.inst)
	return !sound.drum || !['octave', 'range', 'decay'].includes(name)
}

export { validSetting } from '../jam/src/track.js'

// Step and draw only the surface in view. The others keep their drawings.
// ctx is what Jam gives an instrument, less params; swing is the song's, so Steps leans with the backing.
// Each note says which surface made it, so it still can after you switch. previewNote is for what's
// under your hand; strings(step) tunes Strum and Tide to the backing.
export function createSurfaces({ swing = 0, playNote, previewNote, holdNote, interpretation, ...ctx }) {
	return Object.fromEntries(
		playable.map((mod) => {
			const { id, name, params: specs, create, sample, how, playhead } = mod
			const start = sheets[id]
			const settings = { ...start.params, ...(specs.swing && { swing: Math.min(swing, specs.swing.max) }) }
			// Jam’s grains give a location and length, not an attack strength. Use the same default as a track note.
			const tag = (send) => send && ((note) => send({ ...(id === 'scribble' && { velocity: 0.6 }), ...note, surface: id }))
			const host = {
				...ctx,
				playNote: tag(playNote),
				previewNote: tag(previewNote),
				holdNote: tag(holdNote),
				interpretation: interpretation && (() => interpretation(id)),
			}
			const pages = onGrid(id) ? (host) => stepPages(create, host, start.count) : undefined
			const { params, surface } = openSurface(mod, host, settings, pages)
			if (surface.restore) surface.restore(structuredClone(start.empty))
			else surface.setState(structuredClone(start.empty))
			function example() {
				// Swarm keeps the flies you have.
				if (id === 'swarm') surface.state.wires.push(...structuredClone(start.example.wires))
				else if (pages && ctx.clock.page) surface.setState(ctx.clock.page.name === 'waltz' ? start.waltz : gridExample(id, ctx.clock.page))
				else surface.setState(start.example ? structuredClone(start.example) : sample(ctx.clock.steps))
			}
			const { help, what, trigger, controls, cutOnChange } = start
			const count = () => start.count(surface.state, params)
			return [
				id,
				{ id, name, specs, params, surface, example, how: start.how ?? how, help, what, trigger, controls, count, playhead, cutOnChange },
			]
		}),
	)
}

// What on its surface made a note: short enough for a chip, or in full.
export const madeBy = (n) => sheets[n.surface].source(n)

// What a gesture did, from Steps' notes before and after it; null if nothing.
export function stepsGesture(before, after) {
	const changed = after.flatMap((st, k) => (String(st) === String(before[k]) ? [] : [k]))
	if (!changed.length) return null
	const [was, is] = [before[changed[0]], after[changed[0]]]
	const action = !was
		? 'Drew'
		: !is
			? 'Erased'
			: was[0] !== is[0]
				? 'Moved'
				: was[1] !== is[1]
					? 'Changed the length of'
					: was[2] !== is[2]
						? 'Changed the loudness of'
						: is[3] < was[3]
							? 'Fogged'
							: 'Cleared fog from'
	const many = changed.length > 1
	return { action: `${action} ${many ? 'notes' : 'a note'}`, detail: `Step${many ? 's' : ''} ${changed.map((k) => k + 1).join(', ')}` }
}
