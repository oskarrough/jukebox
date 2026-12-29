import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { OPTIONS, compile, parse } from '../src/score.js'
import { render } from '../scripts/render.js'
import { renderPhysical } from '../src/dsp.js'
import { HINTS } from '../src/ui/hints.js'

const SR = 44100
const fixture = readFileSync(new URL('./fixtures/vibes-motor.song', import.meta.url), 'utf8')

// How far the level swings, in dB, between `from` and `to` seconds: loudest 25 ms over quietest,
// with the decay taken out by comparing each window with the mean of its neighbours a pulse away.
function swing(samples, from, to, pulse) {
	const win = Math.round(0.025 * SR)
	const level = (t) => {
		let e = 0
		const i0 = Math.round(t * SR)
		for (let i = i0; i < i0 + win; i++) e += samples[i] * samples[i]
		return 10 * Math.log10(e / win + 1e-12)
	}
	let most = 0
	for (let t = from; t < to; t += 0.01) most = Math.max(most, Math.abs(level(t) - (level(t - pulse / 2) + level(t + pulse / 2)) / 2))
	return most
}

test('motor is a vibes option, off unless asked for, and explained', () => {
	expect(OPTIONS).toContain('motor')
	expect(HINTS.motor).toBeTruthy()
	const head = 'tempo 120\nvoice v vibes'
	expect(parse(`${head}\npattern A\nv | C4 |\nloop A`).song.voiceMap.v.motor).toBeNull()
	expect(parse(`${head} motor=0\npattern A\nv | C4 |\nloop A`).song.voiceMap.v.motor).toBe(0)
	expect(parse(`${head} motor=13\npattern A\nv | C4 |\nloop A`).errors[0].msg).toBe(
		'motor takes 0 to 12 pulses a second, 0 for the motor off',
	)
	expect(parse('tempo 120\nvoice v piano motor=4\npattern A\nv | C4 |\nloop A').errors[0].msg).toContain('only vibes')
})

test('a chord on one motor pulses together; on separate fans it smears, and with the motor off it rings plain', async () => {
	const song = compile(fixture)
	expect(song.errors).toEqual([])
	const [left] = await render(song, 16)
	// Seconds 1 to 3 of each four-second pattern, clear of the attack and the damper.
	const each = swing(left, 1, 3, 1 / 5.05)
	const one = swing(left, 5, 7, 1 / 4)
	const off = swing(left, 9, 11, 1 / 4)
	const slow = swing(left, 13, 15, 1 / 1.5)
	expect(one).toBeGreaterThan(3)
	expect(one).toBeGreaterThan(each + 1)
	expect(off).toBeLessThan(1.5)
	expect(slow).toBeGreaterThan(3)
})

test('a note struck later joins the motor where it is', () => {
	const note = (disc) => renderPhysical('vibes', SR, 440, 1, 0.8, { motor: 4, disc }, 7)
	const first = note(0)
	const late = note(0.4) // struck 0.1 s on
	const rms = (s, t) => Math.hypot(...s.subarray(Math.round((t - 0.01) * SR), Math.round((t + 0.01) * SR)))
	// The tubes shut at 0.375 s and open at 0.5 s for both, counted from the first attack.
	expect(rms(first, 0.375)).toBeLessThan(0.75 * rms(first, 0.5))
	expect(rms(late, 0.275)).toBeLessThan(0.75 * rms(late, 0.4))
})

test('with the motor off a bar rings as long as the measured one: 8 s to fall 60 dB at A5', () => {
	const note = renderPhysical('vibes', SR, 880, 4.65, 0.8, { motor: 0 }, 7)
	const db = (t) => 20 * Math.log10(Math.hypot(...note.subarray(Math.round(t * SR), Math.round((t + 0.1) * SR))))
	expect(120 / (db(2.5) - db(4.5))).toBeCloseTo(8, 0)
})
