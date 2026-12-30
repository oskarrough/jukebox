// Jam plays the jukebox's sounds without a song. Rendered offline: nothing reaches a speaker.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { measure } from '../scripts/render.js'
import { shared } from '../jam/scripts/lib/files.js'
import { registry } from '../jam/src/instruments/index.js'
import { ready, sound } from '../jam/src/instruments/lib/sounds.js'

const RATE = 44100
const dir = new URL('../jam/src/instruments/', import.meta.url)
const used = new Map() // every sound('name', trim) in Jam's instruments
for (const file of readdirSync(dir).filter((f) => f.endsWith('.js')))
	for (const [, name, db] of readFileSync(new URL(file, dir), 'utf8').matchAll(/jukebox\('(\w+)', (-?[\d.]+)\)/g))
		used.set(`${name} ${db}`, [name, +db])

// Plays into a seat of its own and returns that seat's samples, and those of the seat beside it.
async function render(notes, seconds = 6) {
	const audio = new OfflineAudioContext(2, seconds * RATE, RATE)
	const merger = audio.createChannelMerger(2)
	merger.connect(audio.destination)
	const [out, beside] = [0, 1].map((i) => {
		const gain = audio.createGain()
		gain.connect(merger, 0, i)
		return gain
	})
	notes({ audio, out }, { audio, out: beside })
	const buffer = await audio.startRendering()
	return [0, 1].map((i) => buffer.getChannelData(i).slice())
}

test('Jam plays twelve jukebox sounds', () => {
	expect([...new Set([...used.values()].map(([name]) => name))].toSorted()).toEqual(
		['808', 'celesta', 'chip', 'glock', 'harp', 'logdrum', 'marimba', 'musicbox', 'organ', 'rhodes', 'synbass', 'upright'].toSorted(),
	)
})

for (const [name, db] of used.values())
	test(`${name} at ${db} dB sounds in its own seat, starts on time and ends`, async () => {
		await ready
		const midi = ['synbass', '808', 'logdrum', 'upright'].includes(name) ? 40 : 69
		const [seat, beside] = await render((ctx) => sound(name, db)(ctx, midi, 0.5, 0.25, 0.7))
		expect(measure([seat], 0, 0.5 * RATE - 1).peak).toBe(0)
		const { peak } = measure([seat], 0.5 * RATE, 1 * RATE)
		expect(peak).toBeGreaterThan(0.03)
		expect(peak).toBeLessThan(1)
		expect(measure([seat], 5.9 * RATE, 6 * RATE).peak).toBeLessThan(0.001)
		expect(measure([beside]).peak).toBe(0)
	})

test('a sound keeps each trim it is given, on one seat', async () => {
	await ready
	const level = async (db) =>
		measure(
			[
				(
					await render((ctx) => {
						sound('organ', -40)(ctx, 69, 0, 0.1, 0.7) // someone else's trim first
						sound('organ', db)(ctx, 69, 1, 1, 0.7)
					})
				)[0],
			],
			1.2 * RATE,
			1.8 * RATE,
		).rms
	expect(20 * Math.log10((await level(-4)) / (await level(-10)))).toBeCloseTo(6, 0)
})

test('the files Jam borrows are the theme, the synth and all the synth imports', () => {
	expect([...shared.keys()].toSorted()).toEqual([
		'/src/amp.js',
		'/src/dsp-wasm.js',
		'/src/dsp.js',
		'/src/hat.js',
		'/src/synth.js',
		'/src/theme.css',
	])
	const paths = readFileSync(new URL('../.github/workflows/jam.yml', import.meta.url), 'utf8')
	for (const path of shared.keys()) expect(paths).toContain(path.slice(1)) // a new sound deploys Jam too
})

test('parts saved before each note had its own sound keep the one their seat had', () => {
	const audio = new OfflineAudioContext(1, 1, RATE)
	const ink = (id, voice, state) => {
		const part = registry.get(id).create({ audio, clock: { steps: 16 }, params: { voice } })
		part.setState(state)
		return part.state.ink
	}
	expect(ink('bass', 'upright', { riff: '0..3' })).toBe('4444')
	expect(ink('tide', 'harp', { tide: 'z'.repeat(256) })).toBe('3'.repeat(256))
})
