// Strum's guitar, silently: rendered offline, with the real worker and the real physical guitar.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createStrumGuitar } from '../tools/strum-guitar.js'

const RATE = 44100
const offline = (seconds = 3) => new OfflineAudioContext(1, seconds * RATE, RATE)
const rms = (x, from, to) => {
	let sum = 0
	for (let i = Math.floor(from * RATE); i < to * RATE; i++) sum += x[i] * x[i]
	return Math.sqrt(sum / ((to - from) * RATE))
}
// What `plucks` sound like, through a guitar that already has every note it needs.
async function hear(plucks, seconds = 3) {
	const audio = offline(seconds)
	const guitar = createStrumGuitar(audio, audio.destination)
	await guitar.warm(plucks.map((p) => p.midi))
	for (const p of plucks) expect(guitar.pluck({ velocity: 0.5, string: 0, ...p })).toBe(true)
	// copied: the rendered buffer's own memory doesn't outlive it here
	const sound = (await audio.startRendering()).getChannelData(0).slice()
	guitar.dispose()
	return sound
}

test('a cold pluck is silent and returns at once; warmed, it sounds without touching the main thread for long', async () => {
	const audio = offline()
	const guitar = createStrumGuitar(audio, audio.destination)
	const note = { midi: 55, time: 0.1, duration: 1, velocity: 0.5, string: 2 }
	let t0 = performance.now()
	expect(guitar.pluck(note)).toBe(false)
	expect(performance.now() - t0).toBeLessThan(8)
	// the miss asked for the note: it is there next time, with no warm
	await guitar.warm([])
	expect(guitar.stats.buffers).toBe(2)

	t0 = performance.now()
	await guitar.warm([43, 50, 55, 59, 62, 67])
	const warmed = performance.now() - t0
	const each = []
	for (let string = 0; string < 6; string++) {
		t0 = performance.now()
		expect(guitar.pluck({ ...note, midi: [43, 50, 55, 59, 62, 67][string], string, time: 0.1 + string * 0.011 })).toBe(true)
		each.push(performance.now() - t0)
	}
	console.log(`warm 6 pitches, both inks: ${warmed.toFixed(0)} ms in the worker; pluck() ${Math.max(...each).toFixed(2)} ms at worst`)
	expect(Math.max(...each)).toBeLessThan(8)
	const sound = (await audio.startRendering()).getChannelData(0)
	expect(rms(sound, 0.1, 0.6)).toBeGreaterThan(0.01)
	expect(sound.every(Number.isFinite)).toBe(true)
	guitar.dispose()
})

test('a string stops where its chord does', async () => {
	const short = await hear([{ midi: 55, time: 0.1, duration: 0.5 }])
	const long = await hear([{ midi: 55, time: 0.1, duration: 2 }])
	expect(rms(long, 0.9, 1.2)).toBeGreaterThan(0.001)
	expect(rms(short, 0.9, 1.2)).toBeLessThan(rms(long, 0.9, 1.2) / 100)
})

test('plucking a string again cuts its old ring; another string rings on', async () => {
	const second = { midi: 62, time: 0.5, duration: 1.5 }
	const alone = await hear([second])
	const same = await hear([{ midi: 55, time: 0.1, duration: 2.5 }, second])
	const other = await hear([
		{ midi: 55, time: 0.1, duration: 2.5 },
		{ ...second, string: 1 },
	])
	const left = (x) =>
		rms(
			x.map((v, i) => v - alone[i]),
			0.6,
			0.9,
		)
	expect(left(other)).toBeGreaterThan(0.003)
	// not silence: each render of a note is seeded afresh, so two takes of the second pluck differ a little
	expect(left(same)).toBeLessThan(left(other) / 10)
})

test('steel rings brighter than nylon, and louder plucks are louder', async () => {
	// how steep the wave is for its size: a rough brightness
	const edge = (x) =>
		rms(
			x.map((v, i) => (i ? v - x[i - 1] : 0)),
			0,
			0.3,
		) / rms(x, 0, 0.3)
	const nylon = await hear([{ midi: 55, time: 0, duration: 2 }])
	const steel = await hear([{ midi: 55, time: 0, duration: 2, steel: true }])
	expect(edge(steel)).toBeGreaterThan(edge(nylon) * 1.1)
	expect(rms(steel, 0, 0.5) / rms(nylon, 0, 0.5)).toBeCloseTo(1, 0)
	const soft = await hear([{ midi: 55, time: 0, duration: 2, velocity: 0.25 }])
	expect(rms(nylon, 0, 0.5)).toBeGreaterThan(rms(soft, 0, 0.5) * 1.5)
})

test('rendered notes stay under the memory it was given, and stop() and dispose() leave nothing ringing', async () => {
	const audio = offline()
	const guitar = createStrumGuitar(audio, audio.destination, { maxBytes: 3e6 })
	await guitar.warm([43, 45, 47, 48, 50, 52, 53, 55])
	expect(guitar.stats.bytes).toBeLessThanOrEqual(3e6)
	expect(guitar.stats.buffers).toBeGreaterThan(2)
	expect(guitar.stats.buffers).toBeLessThan(32)
	guitar.dispose()
	expect(guitar.stats).toEqual({ buffers: 0, bytes: 0, waiting: 0, ringing: 0 })
	expect(guitar.pluck({ midi: 55, time: 0, duration: 1, velocity: 0.5, string: 0 })).toBe(false)
	guitar.dispose()
})
