import { expect, test } from 'bun:test'
import { registry } from '../jam/src/instruments/index.js'
import { openSurface } from '../jam/src/track.js'

const spec = { id: 'pebbles', params: { octave: { value: 1 }, shape: { value: 'sine' }, size: 3 }, create: (ctx) => ctx }

test('a surface opens on its own settings, with the host’s on top', () => {
	const { params, surface } = openSurface(spec, { color: 'red' }, { octave: -1 })
	expect(params).toEqual({ octave: -1, shape: 'sine', size: 3 })
	expect(surface.color).toBe('red')
	// Read live: a host edits what it was given.
	expect(surface.params).toBe(params)
	expect(openSurface(spec, {}).params.octave).toBe(1)
	expect(openSurface({ create: (ctx) => ctx }, {}).params).toEqual({})
})

test('a host can wrap the surface, on the same settings', () => {
	const { params, surface } = openSurface(spec, {}, undefined, (ctx) => ({ page: spec.create(ctx) }))
	expect(surface.page.params).toBe(params)
})

test('no instrument opens on a setting without a value', () => {
	for (const mod of registry.values())
		for (const value of Object.values(openSurface({ ...mod, create: () => null }, {}).params)) expect(value).toBeDefined()
})
