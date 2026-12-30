import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { keySteps, speakTime } from '../scripts/compare-note.js'
import { dice } from '../src/roof.js'
import { wav } from '../scripts/render.js'

const compare = (...args) => execFileSync('node', ['scripts/compare-sound.js', ...args], { encoding: 'utf8' })

test('a quiet lead-in and a different recording gain do not move the attack or level comparisons', () => {
	const dir = mkdtempSync(join(tmpdir(), 'jukebox-note-'))
	try {
		const file = join(dir, 'strike.wav')
		const samples = new Float32Array(2 * 44100)
		for (let i = 0; i < 44100; i++) {
			const t = i / 44100
			const tone = (hz) => Math.cos(2 * Math.PI * hz * t)
			const knock = t < 0.04 ? 0.25 * tone(110) : 0
			samples[44100 + i] = 0.1 * (tone(442) + 0.5 * tone(884) + knock) * (t < 0.4 ? 1 : 0.5)
		}
		writeFileSync(file, wav([samples]))
		const report = compare('sine', '--recording', 'A4', file, '--from', '0.9')
		expect(report).toContain('onset 1.0000 s')
		expect(report).toMatch(/Pitch \(Hz\)\s+442\.0\s+440\.0\s+-2\.0/)
		expect(report).toMatch(/RMS 400–800 ms\s+-6\.0/)
		expect(report).toMatch(/H2\s+-6\.0/)
		expect(report).toMatch(/Knock 0–40 ms\s+-12\.0/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test('the sweep includes both ends and reports both sides of a loud key, and silence', () => {
	const report = compare('sine', '--keys', 'Bb3', 'C4', '--velocity', '0.5')
	expect(report).toContain('3 keys at velocity 0.5')
	expect(report).toMatch(/A#3: \d+ ms\nB3: \d+ ms\nC4: \d+ ms/)
	expect(keySteps(58, [-20, -12, -20, -Infinity])).toBe('A#3 → B3: +8.0 dB\nB3 → C4: -8.0 dB\nC#4: silent')
})

test('breath alone never speaks, even when it fills both level windows before a late tone', () => {
	const samples = new Float32Array(44100)
	expect(speakTime(samples, 784)).toBeNull()
	const random = dice(1)
	for (let i = 0; i < samples.length; i++) samples[i] = 0.02 * (random() - 0.5)
	expect(speakTime(samples, 784)).toBeNull()
	for (let i = 17640; i < samples.length; i++) samples[i] += 0.1 * Math.sin((2 * Math.PI * 784 * i) / 44100)
	const ms = speakTime(samples, 784)
	expect(ms).toBeGreaterThan(385)
	expect(ms).toBeLessThan(415)
})
