// The Clavinet through the same path as a score: the hand decides how long it lasts and how loud it is.
import { expect, test } from 'bun:test'
import { clavinet } from '../src/clavinet.js'
import { renderPhysical } from '../src/dsp.js'

const SR = 44100
const note = (d, v) => renderPhysical('clavinet', SR, 220, d, v, {}, 7)
const level = (x, from, to) => Math.hypot(...x.slice(from * SR, to * SR)) / Math.sqrt((to - from) * SR)

test('a clavinet note stops when the key comes up', () => {
	expect(level(note(0.06, 0.8), 0.1, 0.14)).toBeLessThan(0.1 * level(note(0.3, 0.8), 0.1, 0.14))
	// Two short notes 10 ms apart in length are two different notes.
	const key = (d) => clavinet.key(SR, 220, d, 0.8, {})
	expect(key(0.06)).not.toBe(key(0.07))
})

test('from ?? to ! it gets louder, with nearly the same tone', () => {
	const [soft, hard] = [note(0.3, 0.29), note(0.3, 1)]
	const louder = level(hard, 0, 0.1) / level(soft, 0, 0.1)
	const slope = (x) => x.map((s, i) => s - (x[i - 1] ?? 0))
	const brighter = level(slope(hard), 0, 0.1) / level(slope(soft), 0, 0.1) / louder
	expect(louder).toBeGreaterThan(2.5)
	expect(brighter).toBeGreaterThan(0.6)
	expect(brighter).toBeLessThan(1.7)
})
