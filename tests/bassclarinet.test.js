import { test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'
import { renderPhysical } from '../src/dsp.js'

test('a held bass clarinet note gets brighter as well as louder on one breath', () => {
	const song = compile(readFileSync('music/below-stairs.song', 'utf8'))
	expect(song.errors).toEqual([])
	const e = song.loop.events[0]
	expect(e.breath[0].shape).toBe('<>')
	const sr = 44100
	const wave = renderPhysical('bassclarinet', sr, 65.41, e.d, e.vel, { ...song.voices[e.v], breath: e.breath }, 23)
	function band(t) {
		let p = 0,
			edge = 0
		for (let i = Math.round(t * sr); i < Math.round((t + 0.125) * sr); i++) {
			p += wave[i] ** 2
			edge += (wave[i] - wave[i - 1]) ** 2
		}
		return [p, edge / p]
	}
	const [peak, bright] = band(e.d / 2 - 0.06)
	for (const [low, dark] of [band(0.23), band(e.d - 0.17)]) {
		expect(peak).toBeGreaterThan(low * 5)
		expect(bright).toBeGreaterThan(dark * 1.6)
	}
})
