// In an isolated browser launched with --mute-audio on the dev server:
// await (await import('/tests/live-strum.browser.js')).smoke()
// No audio device: render the same four seconds through the direct and Strum paths.
import { createLiveStrum } from '../src/strum/live-blood/strum.js'
import { createStrumSound } from '../src/strum/strum-sound.js'
import { stringsFor } from '../src/strum/strum.js'

const rate = 48000
const chord = stringsFor('Em')
const first = 397

async function render(throughStrum, damp) {
	const ctx = new OfflineAudioContext(1, 4 * rate, rate)
	let guitar
	const create = (ctx, out) => (guitar = createLiveStrum(ctx, out))
	const sound = throughStrum ? createStrumSound(ctx, create) : create(ctx, ctx.destination)
	try {
		await sound.warm(chord)
		for (let stroke = 0; stroke < 8; stroke++) {
			const up = stroke % 2 === 1
			for (let i = 0; i < 6; i++) {
				const string = up ? 5 - i : i
				const time = (first + 511 * i) / rate + stroke * 0.5
				const note = { string, midi: chord[string], time, duration: 0.85, velocity: 0.56, steel: up }
				if (throughStrum) sound.pluck(ctx.destination, note, time)
				else sound.pluck(note)
			}
		}
		if (damp) {
			guitar.damp(1, 0.24)
			guitar.damp(null, 0.48) // lift before the next stroke
		}
		await guitar.flush()
		const start = performance.now()
		const samples = (await ctx.startRendering()).getChannelData(0)
		const ms = performance.now() - start
		if (!samples.every(Number.isFinite) || samples.findIndex((v) => v !== 0) !== first) throw Error('Wrong onset or invalid samples')
		return { samples, ms }
	} finally {
		sound.dispose()
	}
}

export async function smoke() {
	const { samples: free } = await render(false, false)
	const { samples: damped } = await render(false, true)
	const { samples, ms } = await render(true, false)
	if (!samples.every((v, i) => v === free[i])) throw Error('Strum changed the sound or timing')
	const energy = (x) => x.slice(0.4 * rate, 0.44 * rate).reduce((sum, v) => sum + v * v, 0)
	const dampDb = 10 * Math.log10(energy(damped) / energy(free))
	if (!(dampDb < -20) || !damped.slice(3.8 * rate).some((v) => Math.abs(v) > 0.001)) throw Error('Damping or re-pluck failed')
	return { ms, realtimeFactor: 4000 / ms, dampDb, peak: samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0) }
}
