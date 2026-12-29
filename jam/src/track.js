// What a Track is, in Jam and in the Jukebox alike: a playing surface with settings of its own, and the sound
// it makes. A Track never knows who plays it: Jam's seats do. Nor does it keep time; its host hands it a clock.

import { val } from './instruments/lib/util.js'

export function validSetting(x, spec) {
	if (typeof spec.value === 'boolean') return typeof x === 'boolean'
	if (spec.options) return spec.options.includes(x)
	return (
		Number.isFinite(x) && x >= spec.min && x <= spec.max && (spec.step !== 1 || Number.isInteger(x))
	)
}

// Only the active surface plays. Keep the others as plain drawings, no clock, sound or seat.
export function changeSurface(drawings, { instrument, state, params }, next) {
	const { [next.id]: back, ...others } = drawings
	if (instrument !== 'empty') others[instrument] = structuredClone({ state, params })
	if (!back) return { others }
	// Use the same control limits as a jukebox draft. The registry checks the drawing on setState.
	const restored = structuredClone(back)
	for (const [k, v] of Object.entries(restored.params)) {
		const spec = next.params?.[k]
		if (!spec || !validSetting(v, spec)) delete restored.params[k]
	}
	return { back: restored, others }
}

// Opens a surface. The settings start as its instrument has them, with the host's `changes` on top. The surface
// reads them live, so a host keeps the `params` it gets back and edits them in place.
// `create` stands in for the instrument's own where a host wraps it (the Jukebox's pages for songs in 3/4).
export function openSurface({ params: specs = {}, create: own }, ctx, changes, create = own) {
	const params = Object.fromEntries(Object.entries(specs).map(([k, spec]) => [k, val(spec)]))
	Object.assign(params, changes)
	return { params, surface: create({ ...ctx, params }) }
}
