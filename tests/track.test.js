import { expect, test } from 'bun:test'
import { registry } from '../jam/src/instruments/index.js'
import { changeSurface, openSurface } from '../jam/src/track.js'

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

test('switching back restores a separate drawing and only settings the instrument accepts', () => {
	const state = { s: [0, [2, 1, 7, 9]] }
	const params = { octave: -1, swing: 4, extra: true }
	const { others } = changeSurface({}, { instrument: 'steps', state, params }, registry.get('bass'))
	state.s[1][0] = 4
	params.octave = 2
	const { back, others: left } = changeSurface(others, { instrument: 'bass', state: { riff: '..' }, params: {} }, registry.get('steps'))
	expect(back).toEqual({ state: { s: [0, [2, 1, 7, 9]] }, params: { octave: -1 } })
	expect(Object.keys(left)).toEqual(['bass'])
	back.state.s[1][0] = 5
	expect(others.steps.state.s[1][0]).toBe(2)
})
