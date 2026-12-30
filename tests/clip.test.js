import { expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, create, mixdown } from '../scripts/clip.js'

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
