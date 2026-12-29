// What a Track is, in Jam and in the Jukebox alike: a playing surface with settings of its own, and the sound
// it makes. A Track never knows who plays it: Jam's seats do. Nor does it keep time; its host hands it a clock.

import { val } from './instruments/lib/util.js'

// Opens a surface. The settings start as its instrument has them, with the host's `changes` on top. The surface
// reads them live, so a host keeps the `params` it gets back and edits them in place.
// `create` stands in for the instrument's own where a host wraps it (the Jukebox's pages for songs in 3/4).
export function openSurface({ params: specs = {}, create: own }, ctx, changes, create = own) {
	const params = Object.fromEntries(Object.entries(specs).map(([k, spec]) => [k, val(spec)]))
	Object.assign(params, changes)
	return { params, surface: create({ ...ctx, params }) }
}
