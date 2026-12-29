// The real Bloom drawn over the jukebox's real choir and voices, silently: a low soft chord grows to its ninth and
// changes harmony on the voices already singing.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

// what a vowel is made of: where the mouth rings, and between
const VOWEL = { choir: [730, 1090, 2440], voices: [380, 820, 2500] }

for (const inst of ['choir', 'voices']) {
	test(`${inst}: a chord grows to the ninth and changes harmony, on the same voices and the same vowel`, () => {
		const code = `
			import { OfflineAudioContext } from 'node-web-audio-api'
			import bloom from './jam/src/instruments/bloom.js'
			import { compile } from './src/score.js'
			import { createSynth } from './src/synth.js'
			import { renderAt } from './tests/fixtures/offline.js'
			Math.random = () => 0.5
			const [SR, DUR] = [44100, 0.125]
			const song = compile('reverb 0\\\\nvoice a ${inst} rev=0\\\\npattern A\\\\na | C4 |\\\\nloop A')
			const AM = { tones: [57, 60, 64, 67, 71] }
			const F = { tones: [53, 57, 60, 64, 67] }
			// ys by step, chord by step; without: leave out the nth note asked for
			const take = async (ys, chord, { from = 0, without = -1, only = false } = {}) => {
				const { got, wave } = await renderAt(() => new OfflineAudioContext(1, SR * 9, SR), (ctx) => {
					let oscs = 0
					const make = ctx.createOscillator.bind(ctx)
					ctx.createOscillator = () => (oscs++, make())
					const session = createSynth(ctx, ctx.destination, { raw: true, strict: true }).session(song)
					const notes = []
					const clock = { steps: 64, stepDur: DUR, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
					const params = Object.fromEntries(Object.entries(bloom.params).map(([k, v]) => [k, v.value]))
					const surface = bloom.create({ audio: ctx, clock, params, chord, holdNote(start) {
						const note = { start, at: start.time, ends: [], midis: [start.midi] }
						const skip = only ? notes.length !== without : notes.length === without
						notes.push(note)
						const h = skip ? null : session.hold(start)
						return {
							set: (x, t) => ('midi' in x && note.midis.push(x.midi), h?.set(x, t)),
							end: (t) => (note.ends.push(t), h?.end(t)),
						}
					} })
					surface.setState({ ys: Array.from({ length: 64 }, (_, i) => ys(i)), fs: Array(64).fill(null) })
					for (let i = from; i < 64; i++) surface.step(i, i * DUR, DUR)
					return { notes: notes.map(({ at, ends, midis }) => ({ at, ends, midis })), oscs: () => oscs }
				})
				return { ...got, oscs: got.oscs(), wave }
			}
			const rms = (w, a, b) => Math.sqrt(w.subarray(a * SR, b * SR).reduce((s, x) => s + x * x, 0) / ((b - a) * SR))
			// the level of a stretch of the spectrum, in dB
			const band = (w, a, b, at) => {
				let sum = 0
				for (let f = at * 0.85; f <= at * 1.15; f += 3) {
					const k = (2 * Math.PI * f) / SR
					let re = 0, im = 0
					for (let i = Math.round(a * SR); i < b * SR; i++) (re += w[i] * Math.cos(k * i)), (im += w[i] * Math.sin(k * i))
					sum += (re * re + im * im) / ((b - a) * SR) ** 2
				}
				return 10 * Math.log10(sum)
			}
			const vowel = (w, a, b) => ${JSON.stringify(VOWEL[inst])}.map((f) => band(w, a, b, f))
			const apart = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0)
			// two seconds low and soft, two rising, then open; A minor turns to F at step 48
			const rise = (i) => (i < 16 ? 0.92 : i < 32 ? 0.92 - ((i - 16) / 16) * 0.87 : 0.05)
			const turn = (i) => (i < 48 ? AM : F)
			const grown = await take(rise, turn)
			// the same F sung from the start, by voices that never moved
			const fresh = await take(() => 0.05, () => F)
			// the ninth let go at step 40, with it and without it
			const shed = (i) => (i < 40 ? 0.4 : 0.6)
			const whole = await take(shed, () => AM)
			const lacking = await take(shed, () => AM, { without: 5 })
			const ninth = await take(shed, () => AM, { without: 5, only: true })
			console.log(JSON.stringify({
				notes: grown.notes, oscs: grown.oscs,
				levels: Array.from({ length: 64 }, (_, i) => rms(grown.wave, 0.8 + i / 8, 0.8 + (i + 1) / 8)),
				vowels: { low: vowel(grown.wave, 1, 2), open: vowel(grown.wave, 4.8, 5.9), turned: vowel(grown.wave, 6.8, 7.9), fresh: vowel(fresh.wave, 6.8, 7.9) },
				shed: { ends: whole.notes.map((n) => n.ends), apart: apart(whole.wave.map((x, i) => x - ninth.wave[i]), lacking.wave), left: rms(ninth.wave, 6.2, 8), was: rms(ninth.wave, 3, 5) },
			}))
			process.exit()
		`.replaceAll('\\\\n', '\\n')
		const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
		expect(r.stderr).toBe('')
		const got = JSON.parse(r.stdout)
		if (process.env.SHOW) console.log(inst, JSON.stringify(got, null, 1))
		// the four that start it sing to the end; the seventh, ninth and shimmer join; nobody starts twice
		expect(got.notes.map((n) => n.at)).toEqual([0, 0, 0, 0, ...got.notes.slice(4).map((n) => n.at)])
		expect(got.notes.length).toBe(7)
		expect(got.oscs).toBe(7 * 3)
		for (const n of got.notes) expect([n.ends.length, n.midis.length]).toEqual([0, 2])
		// no hole anywhere, the turn included
		for (let i = 1; i < 56; i++) expect(got.levels[i]).toBeGreaterThan(got.levels[i - 1] * 0.5)
		const { low, open, turned, fresh } = got.vowels
		expect(open[2] - open[0]).toBeGreaterThan(low[2] - low[0] + 6)
		// bent there, it's the vowel you'd have if you'd started there
		turned.forEach((db, i) => expect(Math.abs(db - fresh[i])).toBeLessThan(2))
		// letting the ninth go takes the ninth away and nothing else
		expect(got.shed.ends.map((e) => e.length)).toEqual([0, 0, 0, 0, 0, 1])
		expect(got.shed.apart).toBeLessThan(1e-5)
		expect(got.shed.left).toBeLessThan(got.shed.was / 1e3)
	})
}
