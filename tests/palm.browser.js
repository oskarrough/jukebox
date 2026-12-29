// Offline only. In an isolated --mute-audio browser on the dev server:
// await (await import('/tests/palm.browser.js')).smoke()
import { comparePalm, trial } from '../tools/live-blood/palm.js'

export async function smoke() {
	const rate = 48000
	const samples = (await comparePalm(rate)).getChannelData(0)
	const half = samples.length / 2
	const free = samples.subarray(0, half)
	const touched = samples.subarray(half)
	if (!samples.every(Number.isFinite) || samples.some((x) => Math.abs(x) >= 1)) throw Error('Invalid sample or overload')
	if (!free.subarray(0, trial.down * rate).every((v, i) => v === touched[i])) throw Error('Attacks differ before contact')
	function change(at) {
		const start = Math.round(at * rate)
		const rms = (x) => Math.sqrt(x.subarray(start, start + 2400).reduce((sum, v) => sum + v * v, 0) / 2400)
		return 20 * Math.log10(rms(touched) / rms(free))
	}
	const early = change(trial.down + 0.01)
	const late = change(trial.up - 0.05)
	const reply = change(trial.reply + 0.05)
	if (!(early > -3 && late < -8 && late > -20)) throw Error('A light touch must shorten, not cut, the ring')
	if (!(Math.abs(reply) < 1)) throw Error('Damping persisted into the next pluck')
	return { early, late, reply }
}
