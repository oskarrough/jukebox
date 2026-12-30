import { expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { keepExports, mixdown } from '../scripts/clip.js'

const root = '@export("dsp_root")\npub fn root(flag: u32) -> u32 { dsp_old(1.0f32) }'

test('a private model’s exports are kept without listing them by hand', () => {
	const model = `@export("dsp_old")
pub fn dsp_old(x: f32) {}
@export("dsp_new")
pub fn dsp_new(
    mut out: [f32],
    hits: [f32],
    handle: u64,
    depth: f64,
) -> u32 {`
	const kept = keepExports([model, root])
	expect(kept).toContain('let _ = dsp_new(mut s0, s1, 0u64, 0.0f64)')
	expect(kept).not.toContain('dsp_old')
	expect(() => keepExports(['@export("dsp_odd")\npub fn dsp_odd(x: str) {'])).toThrow('x: str')
})

test('the shared models need nothing kept, and dsp_root is where a clip expects it', () => {
	const dir = new URL('../dsp/', import.meta.url)
	const sources = readdirSync(dir).map((name) => readFileSync(new URL(name, dir), 'utf8'))
	expect(keepExports(sources)).toContain('pub fn keep_clip_exports() {\n\n}')
	expect(sources.join('\n')).toContain('if flag == 0x4a42_4453u32 {\n')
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
