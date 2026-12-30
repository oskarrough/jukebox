// A saved drawing identifies its surface by id, not its position in a picker.
import drums from './drums.js'
import gears from './gears.js'
import embers from './embers.js'
import steps from './steps.js'
import bass from './bass.js'
import bloom from './bloom.js'
import strum from './strum.js'
import sweep from './sweep.js'
import drift from './drift.js'
import tide from './tide.js'
import bell from './bell.js'
import scribble from './scribble.js'
import swarm from './swarm.js'
import orbits from './orbits.js'
import contour from './contour.js'
import empty from './empty.js'

const instruments = [drums, gears, embers, steps, bass, bloom, sweep, drift, strum, tide, bell, scribble, swarm, orbits, contour]
export const registry = new Map()

function register(mod) {
	for (const k of ['id', 'name', 'create']) if (!mod[k]) throw new Error(`instrument is missing ${k}`)
	const create = mod.create
	// Foreign state (saved drawing, older peer) must not break the seat: keep the old one.
	// Keys a module lists in `optional` may be missing (parts saved before they existed).
	mod.create = (ctx) => {
		const inst = create.call(mod, ctx)
		const setState = inst.setState
		inst.setState = (s) => {
			if (s == null) {
				try {
					setState.call(inst, s)
				} catch {}
				return
			}
			const backup = JSON.parse(JSON.stringify(inst.state ?? null))
			const keys = backup && typeof backup === 'object' ? Object.keys(backup) : []
			if (typeof s !== 'object' || !keys.every((k) => k in s || mod.optional?.includes(k))) return
			try {
				setState.call(inst, s)
			} catch (e) {
				setState.call(inst, backup)
				console.warn(mod.id, 'ignored a state that did not fit', e)
			}
		}
		return inst
	}
	registry.set(mod.id, mod)
	return mod
}

instruments.forEach(register)
// A bare ring needs a surface, but not a place in the picker.
register(empty)
