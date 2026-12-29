import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { render } from '../scripts/render.js'
import { physicalVoice, renderPhysical } from '../src/dsp.js'

const SR = 44100
const rms = (x, a, b) => Math.hypot(...x.subarray(Math.round(a * SR), Math.round(b * SR))) / Math.sqrt((b - a) * SR)
const dB = (x) => 20 * Math.log10(x)

test('a cello keeps < and > as one bow stroke; other bowed and plucked sounds ignore them', () => {
	const song = (inst) => compile(`reverb 0\nvoice a ${inst}\npattern A\na | C3<--- ---- ---- >---- |\nloop A`)
	expect(song('cello').errors).toEqual([])
	expect(song('cello').loop.events[0].breath.map((b) => b.shape)).toEqual(['<', '', '', '>'])
	expect(song('upright').loop.events[0].breath).toBeUndefined()
})

test('one stroke swells and tapers in a single render, tops out as the unmarked note, and is cached apart from it', () => {
	const note = (breath) => renderPhysical('cello', SR, 130.81, 4, 0.8, { breath }, 7)
	const plain = note(null)
	const swell = note([{ at: 0, d: 4, shape: '<>' }])
	expect(dB(rms(swell, 1.8, 2.2) / rms(swell, 0.3, 0.55))).toBeGreaterThan(6)
	expect(dB(rms(swell, 1.8, 2.2) / rms(swell, 3.5, 3.75))).toBeGreaterThan(6)
	expect(Math.abs(dB(rms(swell, 1.8, 2.2) / rms(plain, 1.8, 2.2)))).toBeLessThan(1)
	// marks a cello doesn't play leave the note exactly as it was
	expect(note([{ at: 0, d: 4, shape: '', vib: 'vib' }])).toEqual(plain)

	const ctx = {
		sampleRate: SR,
		createBuffer: (_, length) => ({ duration: length / SR, getChannelData: () => new Float32Array(length) }),
		createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
	}
	const S = { ctx }
	const play = physicalVoice('cello')
	play(S, null, 0, 1, 130.81, 0.8, { breath: null })
	play(S, null, 0, 1, 130.81, 0.8, { breath: [{ at: 0, d: 1, shape: '<' }] })
	play(S, null, 0, 1, 130.81, 0.8, { breath: [{ at: 0, d: 1, shape: '>' }] })
	play(S, null, 0, 1, 130.81, 0.8, { breath: [{ at: 0, d: 1, shape: '<' }] })
	expect(S.dsp.size).toBe(3)
})

test('the bow phrase plays even, then shaped: the same notes, quieter at the ends of each stroke and as full in the middle', async () => {
	const song = compile(readFileSync(new URL('./fixtures/cello-bow.song', import.meta.url), 'utf8'))
	expect(song.errors).toEqual([])
	const [left] = await render(song, 32)
	// bar 1 of each half is G2 for four seconds: even at 0 s, <> at 16 s
	expect(Math.abs(dB(rms(left, 17.8, 18.2) / rms(left, 1.8, 2.2)))).toBeLessThan(1.5)
	expect(dB(rms(left, 0.4, 0.7) / rms(left, 16.4, 16.7))).toBeGreaterThan(4)
	expect(dB(rms(left, 3.4, 3.7) / rms(left, 19.4, 19.7))).toBeGreaterThan(4)
})
