import { expect, test } from 'bun:test'
import { drawingTime, loadBacking, stepDrawing } from '../src/play/backings.js'
import { createClock, POLL_MS } from '../src/play/clock.js'

function grid(tempo, beats = 4) {
	const backing = loadBacking(`key C\nbeats ${beats}\npattern A tempo=${tempo}\nchords | C | F | G | C |\nloop A`, 'A')
	return drawingTime(backing.sections[0], backing)
}

test('one 3/4 turn gives Steps 48 steps and Swarm 64, including a single shared downbeat at the seam', () => {
	const audio = { currentTime: 0 }
	const clock = createClock(audio, grid(120, 3))
	clock.sync({ start: 0.05 })
	const times = { steps: [], swarm: [] }
	for (let i = 0; i <= 6000; i += POLL_MS) {
		audio.currentTime = i / 1000
		for (const tick of clock.due()) {
			for (const [id, hits] of Object.entries(times)) stepDrawing(clock, tick, { id, surface: { step: (s, at) => hits.push([s, at]) } })
		}
	}
	for (const [hits, n] of [
		[times.steps, 48],
		[times.swarm, 64],
	]) {
		expect(hits).toHaveLength(n + 1)
		for (const [i, [s, at]] of hits.entries()) {
			expect(s).toBe(i % n)
			expect(at).toBeCloseTo(0.05 + (i * 6) / n, 9)
		}
	}
})

test('a seek skips a partial step; a stopped playhead follows the cursor; a hidden tab skips the backlog', () => {
	const audio = { currentTime: 20 }
	const clock = createClock(audio, grid(120), () => 1)
	expect(clock.pos()).toBe(8)
	expect([...clock.due()]).toEqual([])
	clock.sync({ start: 17.9 })
	expect([...clock.due()]).toEqual([17])
	clock.sync({ start: 19.5 })
	expect([...clock.due()]).toEqual([4])
	audio.currentTime += 800.01
	expect([...clock.due()]).toEqual([6404])
	expect([...clock.due()]).toEqual([])
	expect(clock.sync(null)).toBe(true)
	expect(clock.pos()).toBe(8)
	expect([...clock.due()]).toEqual([])
})

test('a room nudge or a score handoff keeps the lookahead; only a tempo edit replaces it', () => {
	const audio = { currentTime: 2.1 }
	const clock = createClock(audio, grid(120))
	clock.sync({ start: 0 })
	expect([...clock.due()]).toEqual([17])
	const edit = { start: 0 }
	expect(clock.sync(edit)).toBe(false)
	edit.start += 0.01
	expect(clock.sync(edit)).toBe(false)
	expect(clock.elapsed()).toBeCloseTo(2.09)
	expect([...clock.queued()]).toEqual([17])
	expect([...clock.due()]).toEqual([])
	expect(clock.retime(grid(60))).toBe(true)
	expect([...clock.due()]).toEqual([8])
	expect(clock.retime(grid(60))).toBe(false)
	expect([...clock.due()]).toEqual([])
})

test('a bend with the same opening tempo moves the playhead and the next tick together, even after seeking into another turn', () => {
	const audio = { currentTime: 0 }
	const clock = createClock(audio, grid(120))
	clock.sync({ start: 0 })
	expect([...clock.due()]).toEqual([0])
	const bend = () => grid('120>60')
	expect(clock.retime(bend())).toBe(true)
	// At beat eight the tempo is 90. One whole turn takes 16 ln 2 seconds.
	const halfway = 16 * Math.log(4 / 3)
	audio.currentTime = halfway
	expect([...clock.due()]).toEqual([32])
	expect(clock.retime(bend())).toBe(false)
	expect([...clock.due()]).toEqual([])
	clock.sync({ start: -16 * Math.log(2) })
	expect(clock.pos()).toBeCloseTo(32, 9)
	expect([...clock.due()]).toEqual([96])
})
