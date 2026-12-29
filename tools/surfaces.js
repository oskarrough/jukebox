import { registry } from '../jam/src/instruments/index.js'
import { val } from '../jam/src/instruments/lib/util.js'

// How each of Jam's surfaces starts in Flip. Steps sits an octave down, near Swarm's notes. Its one bar
// (16 steps of [pitch, length, loudness, chance]) comes round four times a loop; the last note is in fog.
const STARTS = {
	swarm: { params: { seed: 1, count: 6 }, state: { wires: [[0.19, 0.67, 0.81, 0.39]] } },
	steps: {
		params: { octave: -1 },
		state: { v: 2, len: 16, s: [[5, 3, 7, 9], 0, 0, 0, 0, 0, [7, 2, 5, 9], 0, 0, 0, [8, 2, 6, 9], 0, 0, [6, 1, 4, 4], 0, 0] },
	},
}

// Both surfaces at once, on one clock. Step and draw only the one in view: the other keeps its drawing.
// ctx is what Jam gives an instrument, less params; swing is the song's, so Steps leans with the backing.
// Each note says which surface made it, so it still can after you switch.
export function createSurfaces({ swing = 0, playNote, ...ctx }) {
	return Object.fromEntries(
		Object.entries(STARTS).map(([id, start]) => {
			const { name, params: specs, create } = registry.get(id)
			const params = Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, val(spec)]))
			Object.assign(params, start.params)
			if ('swing' in params) params.swing = Math.min(swing, specs.swing.max)
			const surface = create({ ...ctx, params, playNote: (note) => playNote({ ...note, surface: id }) })
			surface.setState(start.state)
			return [id, { id, name, specs, params, surface }]
		}),
	)
}

// What on its surface made a note: short enough for a chip, or in full.
export const madeBy = (n) =>
	n.surface === 'steps'
		? { short: `S${n.step + 1}`, full: `Step ${n.step + 1}` }
		: { short: `W${n.wire + 1}`, full: `Wire ${n.wire + 1} · Fly ${n.fly + 1}` }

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
