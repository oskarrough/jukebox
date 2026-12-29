import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compare } from '../scripts/compare.js'

const root = mkdtempSync(join(tmpdir(), 'jukebox-compare-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const impulse = (frames, value) => {
	const samples = new Float32Array(frames)
	samples[0] = value
	return samples
}

test('one private order, unchanged backing and a single gain for every half of every WAV', () => {
	const directory = join(root, 'snare')
	const clips = {
		solo: { old: [impulse(441, 0.5), impulse(441, 0.25)], new: [impulse(441, -0.25), impulse(441, -0.125)] },
		groove: { old: [impulse(882, 1)], new: [impulse(882, -0.5)], backing: [impulse(882, 0.5)] },
	}
	const original = structuredClone(clips)
	expect(compare(directory, clips)).toEqual({ solo: 0.01, groove: 0.02 })
	expect(clips).toEqual(original)
	const read = (file) => readFileSync(join(directory, file))
	const order = read('order').toString().split(' ')
	expect(order.toSorted()).toEqual(['new', 'old'])
	const solo = read('solo.wav')
	const groove = read('groove.wav')
	expect(solo.length).toBe(44 + 2 * 441 * 4)
	expect(groove.length).toBe(44 + 2 * 882 * 2)
	// The loudest sample is 1 + 0.5, so the common gain is 0.84 / 1.5 = 0.56.
	for (const [half, version] of order.entries()) {
		const offset = 44 + half * 441 * 4 // 441 stereo frames or 882 mono frames
		const sign = version === 'old' ? 1 : -1
		expect(solo.readInt16LE(offset) / 32768).toBeCloseTo(sign * 0.28, 4)
		expect(solo.readInt16LE(offset + 2) / 32768).toBeCloseTo(sign * 0.14, 4)
		expect(groove.readInt16LE(offset) / 32768).toBeCloseTo((sign + 0.5) * 0.56, 4)
	}
	expect(() => compare(directory, clips)).toThrow('EEXIST')
	expect(read('order').toString()).toBe(order.join(' '))
	expect(read('groove.wav')).toEqual(groove)
})

test('K-weighted power lowers the 8 kHz take by about 4 dB relative to 500 Hz at equal RMS', () => {
	const directory = join(root, 'weighting')
	const tone = (hz) => Float32Array.from({ length: 4410 }, (_, i) => Math.sin((2 * Math.PI * hz * i) / 44100))
	compare(directory, { tone: { old: [tone(500)], new: [tone(8000)] } })
	const wav = readFileSync(join(directory, 'tone.wav'))
	const peak = (half) => {
		let result = 0
		for (let i = 0; i < 4410; i++) result = Math.max(result, Math.abs(wav.readInt16LE(44 + 2 * (4410 * half + i))))
		return result
	}
	const old = readFileSync(join(directory, 'order'), 'utf8').split(' ').indexOf('old')
	expect(20 * Math.log10(peak(old) / peak(1 - old))).toBeCloseTo(4, 0)
})

test('invalid comparisons leave the destination free for a corrected run', () => {
	const directory = join(root, 'invalid')
	const old = [impulse(4, 1)]
	for (const take of [[impulse(4, 0)], [impulse(4, NaN)], [impulse(3, 1)], [...old, ...old]])
		expect(() => compare(directory, { solo: { old, new: take } })).toThrow()
	expect(() => compare(directory, { groove: { old, new: old, backing: [impulse(5, 1)] } })).toThrow()
	expect(() => compare(directory, { '../escape': { old, new: old } })).toThrow()
	expect(existsSync(directory)).toBe(false)
})
