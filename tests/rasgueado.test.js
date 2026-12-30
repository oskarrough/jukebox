import { expect, test } from 'bun:test'
import { createRasgueado } from '../src/strum/rasgueado.js'

function hand() {
	const hits = []
	const roll = createRasgueado(
		(hit) => hits.push(hit),
		() => 0.5,
	)
	return {
		hits,
		notch: (ms, way = 1, now = ms / 1000) => roll.roll({ deltaY: 100 * way, wheelDeltaY: -120 * way, timeStamp: ms }, now),
		...roll,
	}
}
const strings = (hits) => hits.map((h) => h.string).join('')

test('each notch is one finger over all six strings, little finger first, and the index lands hardest', () => {
	const h = hand()
	for (const ms of [0, 60, 120, 180, 240]) h.notch(1000 + ms)
	expect(strings(h.hits)).toBe('012345'.repeat(5))
	expect(h.hits.filter((_, i) => i % 6 === 0).map((x) => x.finger)).toEqual([0, 1, 2, 3, 0])
	expect(h.hits[18].force).toBeGreaterThan(h.hits[0].force * 1.2)
	expect(h.hits.every((x, i) => !i || x.time > h.hits[i - 1].time)).toBe(true)
	expect(h.hits[5].time - h.hits[0].time).toBeLessThan(0.05)
})

test('rolling back is the index finger coming up; after a pause the hand has closed again', () => {
	const h = hand()
	h.notch(1000)
	h.notch(1050, -1)
	expect(strings(h.hits)).toBe('012345543210')
	expect(h.hits[6]).toMatchObject({ stroke: 'up', finger: 3 })
	h.notch(2000)
	expect(h.hits[12].finger).toBe(0)
})

test('a trackpad moves the fingers: half a roll stops halfway, and going on picks up where it was', () => {
	const h = hand()
	for (let i = 0; i < 5; i++) h.roll({ deltaY: 10, wheelDeltaY: -30, timeStamp: 1000 + 16 * i }, 1 + 0.016 * i)
	expect(strings(h.hits)).toBe('012')
	for (let i = 5; i < 14; i++) h.roll({ deltaY: 10, wheelDeltaY: -30, timeStamp: 1000 + 16 * i }, 1 + 0.016 * i)
	expect(strings(h.hits)).toBe('01234501')
	expect(h.hits.at(-1).finger).toBe(1)
	expect(h.hits.every((x, i) => !i || x.time > h.hits[i - 1].time)).toBe(true)
})

test('a spun wheel never plays more than a moment late', () => {
	const h = hand()
	for (let i = 0; i < 40; i++) h.notch(1000 + i, 1, 1)
	expect(Math.max(...h.hits.map((x) => x.time))).toBeLessThan(1.2)
	expect(h.hits.length).toBeGreaterThan(12)
})

test('a hand on the strings ends the roll, and what a trackpad still sends after it', () => {
	const h = hand()
	h.notch(1000)
	h.halt()
	for (let i = 1; i < 30; i++) h.notch(1000 + 16 * i)
	expect(h.hits.length).toBe(6)
	h.notch(1900)
	expect(h.hits.length).toBe(12)
})
