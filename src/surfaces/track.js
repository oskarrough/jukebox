import { val } from './lib/util.js'

export function validSetting(x, spec) {
	if (typeof spec.value === 'boolean') return typeof x === 'boolean'
	if (spec.options) return spec.options.includes(x)
	return Number.isFinite(x) && x >= spec.min && x <= spec.max && (spec.step !== 1 || Number.isInteger(x))
}

// Opens a surface. The settings start as its instrument has them, with the host's `changes` on top. The surface
// reads them live, so a host keeps the `params` it gets back and edits them in place.
// `create` stands in for the instrument's own where a host wraps it (the Jukebox's pages for songs in 3/4).
export function openSurface({ params: specs = {}, create: own }, ctx, changes, create = own) {
	const params = Object.fromEntries(Object.entries(specs).map(([k, spec]) => [k, val(spec)]))
	Object.assign(params, changes)
	return { params, surface: create({ ...ctx, params }) }
}
