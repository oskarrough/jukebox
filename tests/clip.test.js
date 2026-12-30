import { expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import * as notation from '../src/score.js'
import { mistakes } from '../src/ui/lint.js'
import { build, create, explain, lifts, loudness, mixdown, open } from '../scripts/clip.js'

const blood = process.env.BLOOD || existsSync(join(homedir(), '.blood', 'bin', 'blood'))

test.skipIf(!blood)(
	'a clip can add an export in its own file or beside an existing model',
	async () => {
		const folder = mkdtempSync(join(tmpdir(), 'jukebox-clip-'))
		try {
			create(folder)
			const model = (name) =>
				`@export("dsp_${name}")\npub fn dsp_${name}(mut out: [f32], level: f32) -> u32 {\n    out[0] = level\n    1u32\n}\n`
			writeFileSync(join(folder, 'dsp', 'ping.blood'), `namespace jukebox.dsp\n\n${model('ping')}`)
			appendFileSync(join(folder, 'dsp', 'cello.blood'), `\n${model('pong')}`)
			build(folder)
			const { DSP_WASM_B64 } = await import(join(folder, 'src', 'dsp-wasm.js'))
			const { exports } = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(DSP_WASM_B64, 'base64')))
			for (const name of ['dsp_ping', 'dsp_pong']) {
				const at = exports.blood_alloc(16, 16) >>> 0
				expect(exports[name](at, 4, 0.5)).toBe(1)
				expect(new Float32Array(exports.memory.buffer, at, 1)[0]).toBe(0.5)
			}
		} finally {
			rmSync(folder, { recursive: true, force: true })
		}
	},
	150000,
)

test('every score mistake comes at once, with its place in clip.js and what to write', async () => {
	const score = `voice stab piano
voice drip marimba
pattern A
stab | [G#3 D4 G4]- . [G#3, D4]--- .... .... . | [Dm7]--- [C5]--- ........ |
drip | A5 .. D6 .... C6 .. F5 .... ... | A5--- .... .... |`
	const source = `// one lick\nconst score = \`${score}\``
	const wrong = explain(score, source, { ...notation, mistakes })
	expect(wrong).toHaveLength(4)
	expect(wrong[0]).toBe(
		'clip.js:5, stab, bar 1: brackets take the name of a chord, like [Dm7]\n    [G#3 D4 G4]\n    Write the notes as: G#3+D4+G4',
	)
	expect(wrong[1]).toContain('G#3+D4')
	expect(wrong[2]).toMatch(/^clip.js:6, drip, bar 1: 19 steps, needs 16\n.*\n    Cut to 16 steps: A5 .. D6 .... C6 .. F5 ....$/)
	expect(wrong[3]).toMatch(/^clip.js:6, drip, bar 2: 12 steps, needs 16\n.*\n    Fill with rests: A5--- .... .... ....$/)

	// The score needn't be exported, or even be one plain string.
	const folder = mkdtempSync(join(tmpdir(), 'jukebox-clip-'))
	try {
		create(folder)
		expect((await open(folder)).seconds).toBe(10)
		writeFileSync(join(folder, 'clip.js'), `const tempo = 90\nconst score = \`tempo \${tempo}\n${score}\`\nexport const parts = {}`)
		await expect(open(folder)).rejects.toThrow('4 to fix in the score; nothing was built')
		expect(readdirSync(folder).filter((name) => name.startsWith('clip'))).toEqual(['clip.js'])
	} finally {
		rmSync(folder, { recursive: true, force: true })
	}
})

test('one gain sets the peak and keeps the balance between parts and sections', () => {
	const part = (quiet, loud) => [0, 1].map(() => Float32Array.from({ length: 4410 }, (_, i) => (i === 100 ? quiet : i === 200 ? loud : 0)))
	const { mix, gain } = mixdown([part(0.1, 0), part(0, 4)], 4410)
	expect(Math.max(...mix[0])).toBeCloseTo(10 ** (-1 / 20), 5)
	expect(mix[0][200] / mix[0][100]).toBeCloseTo(40, 3)
	expect(gain).toBeCloseTo(10 ** (-1 / 20) / 4, 5)
	expect(mix[1][4409]).toBe(0)
	expect(() => mixdown([part(0, 0)], 4410)).toThrow('silent')
	expect(() => mixdown([part(NaN, 0)], 4410)).toThrow('non-finite')
})

test('a model in units of its own starts as loud as an instrument at the same vol, and versions keep their difference', () => {
	const tone = (level) => [0, 1].map(() => Float32Array.from({ length: 44100 }, (_, i) => level * Math.sin(i / 14)))
	const part = (level, loudest) => ({ own: new Map([['', tone(level * loudest)]]), played: new Map(), loudest })
	const after = (level, gain, lift) => loudness(tone(level * gain * 10 ** (lift / 20)))
	const parts = {
		huge: part(300, 1),
		half: part(0.001, 0.5),
		slack: part(0.1, 1),
		tight: part(0.05, 1),
		band: { own: new Map(), played: new Map([['', tone(1)]]), loudest: 0 },
	}
	const lift = lifts(parts, [['slack', 'tight']], 44100)
	expect(after(300, 1, lift.huge)).toBeCloseTo(-12, 1)
	expect(after(0.001, 0.5, lift.half)).toBeCloseTo(-18, 1)
	expect(lift.slack).toBe(lift.tight)
	expect(lift).not.toHaveProperty('band')
	expect(() => lifts(parts, [['slak']], 44100)).toThrow('No part called slak')
})
