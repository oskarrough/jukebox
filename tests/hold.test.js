// session.hold: one of the jukebox's own sounds held with no end yet, bent and coloured while it sounds. Rendered
// silently in node, as the other sound tests are, with chance taken out so two renders can be compared.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

// `play` is the body of a function of { session, at, other }: at(time, fn) runs fn as that moment is rendered, and
// other() is a second session on the same synth. What `measure` returns, from the wave, is what you get.
function render(inst, play, measure, seconds = 4) {
	const code = `
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { compile } from './src/score.js'
		import { createSynth, mtof } from './src/synth.js'
		import { renderAt } from './tests/fixtures/offline.js'
		Math.random = () => 0.5
		const SR = 44100
		async function take(run) {
			const { got, wave } = await renderAt(() => new OfflineAudioContext(1, SR * ${seconds}, SR), async (ctx, at) => {
			const oscs = []
			const make = ctx.createOscillator.bind(ctx)
			ctx.createOscillator = () => (oscs.push(make()), oscs.at(-1))
			const synth = createSynth(ctx, ctx.destination, { raw: true, strict: true })
			const song = compile('reverb 0\\nvoice a ${inst} rev=0\\npattern A\\na | C4 |\\nloop A')
			const got = {}
			await run({ ctx, session: synth.session(song), other: () => synth.session(song), at, got })
			return { oscs, got }
			})
			return { wave, oscs: got.oscs.length, got: got.got }
		}
		const rms = (w, a, b) => Math.sqrt(w.subarray(a * SR, b * SR).reduce((s, x) => s + x * x, 0) / ((b - a) * SR))
		const levels = (w, a, b) => Array.from({ length: Math.round((b - a) * 20) }, (_, i) => rms(w, a + i / 20, a + (i + 1) / 20))
		// how much of a pitch there is, give or take the vibrato
		const pitch = (w, midi, a, b) => Math.max(...[-10, -5, 0, 5, 10].map((c) => {
			const k = (2 * Math.PI * mtof(midi + c / 100)) / SR
			let re = 0, im = 0
			for (let i = Math.round(a * SR); i < b * SR; i++) (re += w[i] * Math.cos(k * i)), (im += w[i] * Math.sin(k * i))
			return Math.hypot(re, im) / ((b - a) * SR)
		}))
		const bright = (w, a, b) => {
			let d = 0
			for (let i = Math.round(a * SR) + 1; i < b * SR; i++) d += (w[i] - w[i - 1]) ** 2
			return Math.sqrt(d / ((b - a) * SR)) / rms(w, a, b)
		}
		const apart = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0)
		const { ${Object.keys(play)} } = { ${Object.entries(play).map(([k, f]) => `${k}: await take(${f})`)} }
		console.log(JSON.stringify((${measure})()))
		process.exit()
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8' })
	expect(r.stderr).toBe('')
	return JSON.parse(r.stdout)
}

const LOW = '{ time: 0.1, midi: 50, tone: 0.2 }'
const HIGH = '{ time: 0.1, midi: 62, tone: 0.5 }'
const MOVE = 'a.set({ midi: 57, glide: 0.25 }, 1.5); a.set({ tone: 0.9 }, 1.8)'

for (const inst of ['strings', 'sine', 'square', 'saw', 'triangle', 'pad', 'organ', 'pipe', 'choir', 'voices']) {
	test(`${inst}: one held note slides and changes colour with no new attack, and the other doesn't move by a sample`, () => {
		const got = render(
			inst,
			{
				both: `({ session }) => { const a = session.hold(${LOW}); session.hold(${HIGH}); ${MOVE} }`,
				moved: `({ session }) => { const a = session.hold(${LOW}); ${MOVE} }`,
				still: `({ session }) => { session.hold(${HIGH}) }`,
				unmoved: `({ session }) => { session.hold(${LOW}) }`,
			},
			`() => ({
				oscs: [both.oscs, moved.oscs, still.oscs],
				apart: apart(both.wave.map((x, i) => x - moved.wave[i]), still.wave),
				before: [pitch(moved.wave, 50, 0.7, 1.4), pitch(moved.wave, 57, 0.7, 1.4)],
				after: [pitch(moved.wave, 50, 3, 3.9), pitch(moved.wave, 57, 3, 3.9)],
				bright: [bright(moved.wave, 0.7, 1.4), bright(moved.wave, 3, 3.9)],
				quietest: [moved, unmoved].map((x) => Math.min(...levels(x.wave, 0.7, 3.9))),
			})`,
		)
		expect(got.oscs[1]).toBe(got.oscs[2])
		expect(got.oscs[0]).toBe(got.oscs[1] * 2)
		expect(got.apart).toBeLessThan(1e-5)
		expect(got.before[0]).toBeGreaterThan(got.before[1] * 5)
		expect(got.after[1]).toBeGreaterThan(got.after[0] * 5)
		// a sine has no harmonics to let through and a triangle few: most of theirs is the pitch going up, 1.5 times.
		// A voice keeps its vowel, which is most of its colour: see bloom-choir.test.js for what opens.
		expect(got.bright[1] / got.bright[0]).toBeGreaterThan(
			{ sine: 1.45, triangle: 1.6, organ: 2.5, pipe: 2.5, choir: 1.1, voices: 1.1 }[inst] ?? 4,
		)
		// no gap in the slide: strings dip as their three saws beat, but no deeper than when nobody moves them
		expect(got.quietest[0]).toBeGreaterThan(got.quietest[1] * 0.8)
	})
}

// Compared until the strings stop, at 2.21 s: the library doesn't always render the filter's last ringing after that.
test('letting go drops the changes still waiting, and an earlier end wins over a later one', () => {
	const got = render(
		'strings',
		{
			plain: `({ session }) => session.hold(${LOW}).end(1.5)`,
			queued: `({ session }) => {
				const a = session.hold(${LOW})
				a.set({ midi: 70, tone: 1, level: 1 }, 1.6)
				a.set({ level: 1 }, 2.5)
				a.end(2)
				a.end(1.5)
				a.end(3)
				a.set({ level: 1, midi: 40 }, 1.7)
			}`,
		},
		'() => ({ apart: apart(plain.wave.subarray(0, 2.2 * SR), queued.wave), sounding: rms(plain.wave, 1, 1.5), left: rms(queued.wave, 2.3, 4) })',
	)
	expect(got.apart).toBeLessThan(1e-6)
	expect(got.sounding).toBeGreaterThan(0.01)
	expect(got.left).toBeLessThan(got.sounding / 1e4)
})

test('Stop silences what is held, what is waiting to start and every queued change, and holds nothing after', () => {
	const got = render(
		'strings',
		{
			stopped: `({ session, at, got }) => {
				const a = session.hold(${LOW})
				a.set({ level: 1 }, 2.5)
				a.end(3)
				session.hold({ time: 2, midi: 60 })
				at(1.5, () => {
					session.stop()
					a.set({ level: 1, midi: 60 }, 2)
					got.after = session.hold({ time: 2, midi: 60 })
				})
			}`,
			early: `({ session }) => session.hold({ time: 1, midi: 60 }).end(0.5)`,
			twoSessions: `({ session, other, at }) => { session.hold(${LOW}); other().hold(${HIGH}); at(1.5, () => session.stop()) }`,
		},
		`() => ({ after: stopped.got.after, sounding: rms(stopped.wave, 1, 1.5), left: rms(stopped.wave, 2.3, 4), early: rms(early.wave, 0, 4),
			gone: pitch(twoSessions.wave, 50, 3, 3.9), stays: pitch(twoSessions.wave, 62, 3, 3.9) })`,
	)
	expect(got.after).toBeNull()
	expect(got.sounding).toBeGreaterThan(0.01)
	expect(got.left).toBeLessThan(got.sounding / 1e4)
	expect(got.early).toBe(0)
	expect(got.stays).toBeGreaterThan(got.gone * 50)
})

test('a held note is still sounding a minute on, and a sound that cannot be held says so', () => {
	const long = render(
		'strings',
		{ a: `({ session }) => session.hold(${LOW})` },
		'() => ({ early: rms(a.wave, 2, 6), late: rms(a.wave, 56, 60) })',
		60,
	)
	expect(long.late / long.early).toBeCloseTo(1, 1)
	for (const inst of ['piano', 'cello', 'flute', 'kick'])
		expect(render(inst, { a: `({ session, got }) => { got.held = session.hold(${LOW}) }` }, '() => a.got')).toEqual({ held: null })
})

test('every held sound lets go to silence, and its tone reaches from dark to open all the way up', () => {
	for (const inst of ['pad', 'organ', 'pipe', 'choir', 'voices']) {
		const tones = render(
			inst,
			Object.fromEntries(
				[0, 0.25, 0.5, 0.75, 1].map((tone, i) => [`t${i}`, `({ session }) => session.hold({ time: 0.1, midi: 57, tone: ${tone} }).end(2)`]),
			),
			'() => [t0, t1, t2, t3, t4].map(({ wave }) => [bright(wave, 1, 2), rms(wave, 1, 2), rms(wave, 3.95, 4)])',
		)
		if (process.env.SHOW) console.log(inst, tones)
		for (let i = 1; i < tones.length; i++) expect(tones[i][0]).toBeGreaterThan(tones[i - 1][0] * 1.02)
		for (const [, on, left] of tones) expect(left).toBeLessThan(on / 1e3)
	}
})
