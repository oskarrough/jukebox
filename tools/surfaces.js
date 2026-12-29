import { registry } from '../jam/src/instruments/index.js'
import { val } from '../jam/src/instruments/lib/util.js'

export const drumRows = [
	{ mark: '●', name: 'Bottom', inst: 'kick' },
	{ mark: '■', name: 'Middle', inst: 'snare' },
	{ mark: '◆', name: 'Top', inst: 'hat' },
]

// A snapshot for the inspector and gesture readout. Zero means no hit.
export function drumLevels({ hits, vel }) {
	return drumRows.map((_, row) => hits.map((mask, step) => (mask & (1 << row) ? vel[step][row] : 0)))
}

// Strum's example: in each bar a whole strum down, then the top three strings on the way back up.
const strums = Array.from({ length: 8 }, (_, k) =>
	(k % 2 ? [5, 4, 3] : [0, 1, 2, 3, 4, 5]).map((j) => [k * 8, j, k % 2 ? 0.6 : 0.8]),
).flat()

// The strums drawn, one per place written; nylon and steel on the same place stay two.
export const strumsOf = (hits) => [...new Map(hits.map(([slot, , , steel]) => [`${slot} ${!!steel}`, { slot, steel: !!steel }])).values()]

// Each of Jam's surfaces in Flip: its settings, and an example to try. They start empty, so a song sounds
// like itself until you draw. Steps sits an octave down, near Swarm's notes. Its example bar
// (16 steps of [pitch, length, loudness, chance]) comes round four times a loop; the last note is in fog.
const { hits, vel } = registry.get('drums').sample(64)
const SURFACES = {
	swarm: { params: { seed: 1, count: 6 }, empty: { wires: [] }, example: { wires: [[0.19, 0.67, 0.81, 0.39]] } },
	steps: {
		params: { octave: -1 },
		empty: { v: 2, len: 16, s: Array(16).fill(0) },
		example: { v: 2, len: 16, s: [[5, 3, 7, 9], 0, 0, 0, 0, 0, [7, 2, 5, 9], 0, 0, 0, [8, 2, 6, 9], 0, 0, [6, 1, 4, 4], 0, 0] },
	},
	// Jam's example rhythm without the 808 ink: each row has one shared sound.
	drums: { empty: { hits: hits.map(() => 0), vel }, example: { hits, vel } },
	strum: { empty: { hits: [] }, example: { hits: strums } },
}

// Step and draw only the surface in view. The others keep their drawings.
// ctx is what Jam gives an instrument, less params; swing is the song's, so Steps leans with the backing.
// Each note says which surface made it, so it still can after you switch. previewNote is for what's
// under your hand on Strum; strings(step) tunes it to the backing.
export function createSurfaces({ swing = 0, playNote, previewNote, ...ctx }) {
	return Object.fromEntries(
		Object.entries(SURFACES).map(([id, start]) => {
			const { name, params: specs, create } = registry.get(id)
			const params = Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, val(spec)]))
			Object.assign(params, start.params)
			if ('swing' in params) params.swing = Math.min(swing, specs.swing.max)
			const tag = (send) => send && ((note) => send({ ...note, surface: id }))
			const surface = create({ ...ctx, params, playNote: tag(playNote), previewNote: tag(previewNote) })
			surface.setState(structuredClone(start.empty))
			function example() {
				// Swarm keeps the flies you have.
				if (id === 'swarm') surface.state.wires.push(...structuredClone(start.example.wires))
				else surface.setState(structuredClone(start.example))
			}
			return [id, { id, name, specs, params, surface, example }]
		}),
	)
}

// What on its surface made a note: short enough for a chip, or in full.
export function madeBy(n) {
	if (n.surface === 'strum') return { short: `≋${n.step + 1}`, full: `Strum at step ${n.step + 1} · String ${n.string + 1}` }
	if (n.surface === 'drums') {
		const { mark, name } = drumRows[n.row]
		return { short: `${mark}${n.step + 1}`, full: `${name} row · Step ${n.step + 1}` }
	}
	if (n.surface === 'steps') return { short: `S${n.step + 1}`, full: `Step ${n.step + 1}` }
	return { short: `W${n.wire + 1}`, full: `Wire ${n.wire + 1} · Fly ${n.fly + 1}` }
}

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
