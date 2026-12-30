import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { bars, measure, render, sections, wav } from '../scripts/render.js'
import { compile } from '../src/score.js'

test('levels include both channels, silence and clipping before PCM clamping', () => {
	const channels = [new Float32Array([0, 2]), new Float32Array([0, -2])]
	expect(measure(channels)).toEqual({ peak: 2, energy: 8, rms: Math.sqrt(2), clipped: 2 })
	expect(measure(channels, 0, 1).rms).toBe(0)
	expect(() => measure([new Float32Array([NaN])])).toThrow('non-finite')
	const buffer = wav(channels)
	expect(buffer.readUInt32LE(40)).toBe(8)
	expect(buffer.readInt16LE(48)).toBe(32767)
	expect(buffer.readInt16LE(50)).toBe(-32768)
})

test('bar windows follow pattern tempo changes and repeated loops', () => {
	const song = compile(`voice a sine
pattern intro
tempo 120
a | C4--------------- |
pattern A
tempo 60
a | C4--------------- |
play intro
loop A`)
	expect(song.errors).toEqual([])
	expect(bars(song, 11)).toEqual([
		[0, 2],
		[2, 6],
		[6, 10],
		[10, 11],
	])
})

test('pattern windows preserve play order, repetitions, tempo and meter when starting later', () => {
	const song = compile(`voice a sine
pattern intro
tempo 120
a | C4--------------- |
pattern A
tempo 60
beats 3
a | C4----------- |
pattern B
tempo 120
a | D4--------------- |
play intro
loop A*2 B`)
	expect(song.errors).toEqual([])
	expect(sections(song, 9, 2).map(({ name, start, end, partial }) => [name, start, end, partial])).toEqual([
		['A', 0, 3, false],
		['A', 3, 6, false],
		['B', 6, 8, false],
		['A', 8, 9, true],
	])
	expect(bars(song, 9, 2)).toEqual([
		[0, 3],
		[3, 6],
		[6, 8],
		[8, 9],
	])
})

test.each(['hermannstrasse-um-drei', 'dorian'])('music/%s.song: pattern starts do not leave phantom sections or bars', (name) => {
	const song = compile(readFileSync(new URL(`../music/${name}.song`, import.meta.url), 'utf8'))
	const duration = song.intro.dur + song.loop.dur
	const all = sections(song, duration)
	for (let i = 0; i < all.length; i++) {
		const from = all[i].start
		const rest = sections(song, duration - from, from)
		expect(rest.map((section) => section.name)).toEqual(all.slice(i).map((section) => section.name))
		expect(rest.every((section) => !section.partial && section.end - section.start > 1 / 44100)).toBe(true)
		expect(bars(song, duration - from, from)).toHaveLength(all.slice(i).reduce((sum, section) => sum + section.bars, 0))
	}
})

test('a solo can reuse only its own complete hat performance, even in a partial render', async () => {
	const score = (mark) =>
		compile(`tempo 240
voice first hat rev=0
voice second ohat rev=0
pattern intro
first | x... .... .... .... |
pattern A
first | O.${mark}. .... .... .... |
second | O... .... .... .... |
play intro
loop A`)
	const song = score('p')
	expect(song.errors).toEqual([])
	const take = new Map()
	const from = song.intro.dur
	const excerpt = (song, voice, seconds, cache) => render(song, seconds, voice, from, null, cache)
	// Same onset, different pedal gestures. Keep the first track in reserve for the last comparison.
	await excerpt(song, null, 0.3, take)
	expect(take.size).toBe(1)
	const open = await excerpt(song, 1, 0.3, take)
	expect(open).toEqual(await excerpt(song, 1, 0.3))
	const changed = score('x') // same number and timing of events, but a stick instead of a pedal
	expect(await excerpt(changed, 0, 0.3, take)).toEqual(await excerpt(changed, 0, 0.3))
	expect(await excerpt(song, 0, 0.4, take)).toEqual(await excerpt(song, 0, 0.4))
	expect(take.size).toBe(1)
	const [closed, other] = await Promise.all([excerpt(song, 0, 0.3, take), excerpt(song, 1, 0.3, take)])
	expect(other).toEqual(open)
	expect(take.size).toBe(0)
	expect(closed).toEqual(await excerpt(song, 0, 0.3))
	expect(closed).not.toEqual(open)
})

test('Node CLI renders the real synth, intro and loop, and writes an unnormalized stereo WAV', () => {
	const folder = mkdtempSync(join(tmpdir(), 'jukebox-render-'))
	try {
		const file = join(folder, 'fixture.song')
		writeFileSync(
			file,
			`tempo 240
voice organ organ vol=0.5
voice quiet sine vol=0
pattern intro
organ | _ |
pattern A
organ | [C]--------------- |
quiet | C4--------------- |
play intro
loop A`,
		)
		const result = spawnSync('node', ['scripts/render.js', file, '--voices'], { encoding: 'utf8' })
		expect(result.stderr).toBe('')
		expect(result.status).toBe(0)
		expect(result.stdout).toContain('(2.00s, stereo 44.1 kHz, no normalization)')
		expect(result.stdout).toContain('quiet: peak silent, RMS silent, no clipping, share 0.0%')
		expect(result.stdout).toMatch(/Solo RMS by pattern .*weighted dBFS/)
		expect(result.stdout).toMatch(/^Pattern +Start\(s\) +organ +quiet$/m)
		expect(result.stdout).toMatch(/^intro +0\.00 +\. +\.$/m)
		// With the first half silent, the organ in A is 3 dB above its whole-render RMS.
		const whole = result.stdout.match(/organ: peak .*?, RMS (-[\d.]+) dBFS/)
		const active = result.stdout.match(/^A +1\.00 +(-[\d.]+) +\.$/m)
		expect(Math.abs(Number(active[1]) - Number(whole[1]) - 3.01)).toBeLessThan(0.11)
		expect(result.stdout.indexOf('Overall (finished mix)')).toBeLessThan(result.stdout.indexOf('Rendering voice 1/2'))
		expect(result.stdout).toMatch(/Rendered voice 1\/2 .*\n  organ: peak .*\nRendering voice 2\/2 \(quiet\)/)
		expect(result.stdout).toContain('intro: RMS silent (0.00–1.00s)')
		expect(result.stdout).toMatch(/A: RMS -[\d.]+ dBFS \(1.00–2.00s\)/)
		expect(result.stdout).toContain('one or both are silent')
		expect(result.stdout).toMatch(/RMS by bar: _[1-9] /)
		const buffer = readFileSync(join(folder, 'renders', 'fixture.wav'))
		expect(buffer.toString('ascii', 0, 4)).toBe('RIFF')
		expect(buffer.readUInt16LE(22)).toBe(2)
		expect(buffer.readUInt32LE(24)).toBe(44100)
		expect(buffer.length).toBe(44 + 2 * 44100 * 4)
		expect(buffer.subarray(44, 44 + 44100 * 4).every((byte) => byte === 0)).toBe(true)
		expect(buffer.subarray(44 + 44100 * 4).some((byte) => byte !== 0)).toBe(true)
		const mix = spawnSync('node', ['scripts/render.js', file], { encoding: 'utf8' })
		expect(mix.status).toBe(0)
		expect(mix.stdout).toContain('Overall (finished mix)')
		expect(mix.stdout).not.toContain('Rendering voice')
		expect(mix.stdout).not.toContain('Voices (solo')
		expect(mix.stdout).not.toContain('Solo RMS by pattern')

		const part = spawnSync('node', ['scripts/render.js', file, '--seconds', '2.5', '--from', 'A', '--voices'], { encoding: 'utf8' })
		expect(part.stderr).toBe('')
		expect(part.status).toBe(0)
		expect(part.stdout).toContain('Rendering mix: 2.50s from A')
		expect(part.stdout).toContain('Intro vs loop: skipped')
		expect(part.stdout).not.toContain('intro: RMS')
		expect(part.stdout.match(/A: RMS/g)).toHaveLength(3)
		expect(part.stdout).toContain('(2.00–2.50s; partial)')
		expect(part.stdout.match(/^A\*? +[\d.]+ +-[\d.]+ +\.$/gm)?.map((row) => row.split(/ +/).slice(0, 2))).toEqual([
			['A', '0.00'],
			['A', '1.00'],
			['A*', '2.00'],
		])
		const excerpt = readFileSync(join(folder, 'renders', 'fixture.wav'))
		expect(excerpt.length).toBe(44 + 2.5 * 44100 * 4)
		expect(excerpt.subarray(44, 44 + 44100 * 4).some((byte) => byte !== 0)).toBe(true)

		const report = spawnSync('node', ['scripts/render.js', file, '--from', 'A', '--seconds', '0.5', '--voices', '--no-wav'], {
			encoding: 'utf8',
		})
		expect(report.status).toBe(0)
		expect(report.stdout).toContain('Overall (finished mix)')
		expect(report.stdout).toContain('Solo RMS by pattern')
		expect(report.stdout).toContain('share 100.0%')
		expect(report.stdout).not.toContain('WAV:')
		expect(readFileSync(join(folder, 'renders', 'fixture.wav')).equals(excerpt)).toBe(true)

		const rest = spawnSync('node', ['scripts/render.js', file, '--from', 'A', '--voices'], { encoding: 'utf8' })
		expect(rest.status).toBe(0)
		expect(rest.stdout).toContain('(1.00s, stereo 44.1 kHz, no normalization)')
		expect(rest.stdout).toContain('Rendering voice 1/2 (organ): 1.00s from A')

		for (const flags of [
			['--seconds', '0'],
			['--seconds', '601'],
			['--seconds', 'NaN'],
		]) {
			const invalid = spawnSync('node', ['scripts/render.js', file, ...flags], { encoding: 'utf8' })
			expect(invalid.status).toBe(1)
			expect(invalid.stderr).toContain('Render length')
		}
		for (const flags of [['--from'], ['--seconds'], ['--voices', '--voices'], ['--no-wav', '--no-wav'], ['--unknown']]) {
			const invalid = spawnSync('node', ['scripts/render.js', file, ...flags], { encoding: 'utf8' })
			expect(invalid.status).toBe(1)
			expect(invalid.stderr).toContain('Usage:')
		}
		const missing = spawnSync('node', ['scripts/render.js', file, '--from', 'missing'], { encoding: 'utf8' })
		expect(missing.status).toBe(1)
		expect(missing.stderr).toContain('No played pattern called missing')
	} finally {
		rmSync(folder, { recursive: true, force: true })
	}
})

test('event levels follow the solo through a loop, stopping before the next hit or the cut', () => {
	const folder = mkdtempSync(join(tmpdir(), 'jukebox-events-'))
	try {
		const file = join(folder, 'events.song')
		writeFileSync(
			file,
			`tempo 240
voice drum kick rev=0
voice keys sine vol=0
pattern intro
keys | C4--------------- |
pattern A
drum | oX.. .... .... .... |
keys | ---- D4+F4----------- |
play intro
loop A`,
		)
		const run = (...args) =>
			spawnSync('node', ['scripts/render.js', file, '--from', 'A', '--seconds', '1.04', '--no-wav', '--events', ...args], {
				encoding: 'utf8',
			})
		const all = run('--voices')
		expect(all.status).toBe(0)
		expect(all.stdout).toContain('Solo RMS by pattern')
		expect(all.stdout.match(/Rendering voice/g)).toHaveLength(2)
		const rows = all.stdout
			.split('\n')
			.filter((line) => /^\d+\.\d+ +A /.test(line))
			.map((line) => line.split(/ +/))
		expect(rows.map((row) => row.slice(0, 8))).toEqual([
			['0.000', 'A', '1', '1', 'drum', 'kick', '0.42', '62.5'],
			['0.063', 'A', '1', '2', 'drum', 'kick', '1.05', '120.0'],
			['0.250', 'A', '1', '5', 'keys', 'D4+F4', '0.80', '120.0'],
			['1.000', 'A', '1', '1', 'drum', 'kick', '0.42', '40.0'],
		])
		expect(Number(rows[0][9])).toBeLessThan(Number(rows[1][9]))
		expect(rows[2].slice(8)).toEqual(['silent', 'silent', 'silent'])
		const one = run('keys')
		expect(one.status).toBe(0)
		expect(one.stdout).toContain('D4+F4')
		expect(one.stdout).not.toContain('drum')
		expect(one.stdout).not.toContain('Solo RMS by pattern')
		expect(run('unknown').stderr).toContain('No voice called unknown')
	} finally {
		rmSync(folder, { recursive: true, force: true })
	}
})
