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
export function createSurfaces({ swing = 0, ...ctx }) {
	return Object.fromEntries(
		Object.entries(STARTS).map(([id, start]) => {
			const { name, params: specs, create } = registry.get(id)
			const params = Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, val(spec)]))
			Object.assign(params, start.params)
			if ('swing' in params) params.swing = Math.min(swing, specs.swing.max)
			const surface = create({ ...ctx, params })
			surface.setState(start.state)
			return [id, { id, name, specs, params, surface }]
		}),
	)
}
