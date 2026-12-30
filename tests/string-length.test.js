import { expect, test } from 'bun:test'
import { lengthName, reachOf, RESTS, restAt, stretchOf } from '../src/strum/string-length.js'
import { lowestOf, stringsFor } from '../src/strum/strum.js'

const lowest = 98
const echo = (at, beat = 0.5) => stretchOf(reachOf(at, beat), lowest) / lowest

test('home is the guitar, and every rest puts the echo on its part of the beat for any chord', () => {
	expect(stretchOf(reachOf(0, 0.5), 98)).toBe(1)
	expect(stretchOf(reachOf(0.04, 0.5), 185)).toBe(1)
	for (const { at, beats } of RESTS)
		for (const hz of [98, 146.83, 185]) expect(stretchOf(reachOf(at - 0.02, 0.6), hz) / hz).toBeCloseTo(beats * 0.6, 9)
	expect(lengthName(0.6, 0.5, lowest)).toBe('½ beat')
	expect(lengthName(0.02, 0.5, lowest)).toBe('Guitar')
	expect(lengthName(0.7, 0.5, lowest)).toMatch(/^\d+ m$/)
})

test('the length never leaps or turns back under a moving finger', () => {
	for (const beat of [0.35, 0.5, 1]) {
		let last = echo(0, beat)
		for (let at = 0; at <= 1; at += 0.001) {
			const now = echo(at, beat)
			expect(now).toBeGreaterThanOrEqual(last * 0.999999)
			expect(now / last).toBeLessThan(1.02)
			last = now
		}
	}
	expect(restAt(0.7)).toBeUndefined()
	expect(echo(1, 1.5)).toBe(1.3) // as much string as the model holds
})

test('a plucked string knows its chord’s lowest, transposed or not', () => {
	const midi = stringsFor('Em')
	expect(lowestOf({ chord: 'Em', string: 4, midi: midi[4] + 2 })).toBe(midi[0] + 2)
})
