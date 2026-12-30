// In an isolated --mute-audio browser on the dev server:
// await (await import('/tests/palm.browser.js')).smoke()
import { createLiveStrum } from '../src/strum/live-blood/strum.js'
import { createStrumSound } from '../src/strum/strum-sound.js'
import { stringsFor } from '../src/strum/strum.js'

export async function smoke() {
	const rate = 48000
	const audio = new OfflineAudioContext(2, 2 * rate, rate)
	const pair = audio.createChannelMerger(2)
	pair.connect(audio.destination)
	const chord = stringsFor('Dm9')
	for (let side = 0; side < 2; side++) {
		const out = audio.createGain()
		out.connect(pair, 0, side)
		let guitar
		const sound = createStrumSound(audio, (ctx, input) => (guitar = createLiveStrum(ctx, input)))
		await sound.warm()
		const strike = (string, time) => sound.pluck(out, { string, midi: chord[string], velocity: 0.5, duration: 1.5 }, time)
		chord.forEach((_, i) => strike(i, i * 0.011))
		strike(5, 1)
		strike(4, 1.011)
		if (side) {
			sound.damp(0.25, 0.3)
			sound.damp(null, 0.7)
		}
		await guitar.flush()
	}
	const passes = await audio.startRendering()
	const free = passes.getChannelData(0)
	const touched = passes.getChannelData(1)
	for (const samples of [free, touched])
		if (!samples.every(Number.isFinite) || samples.some((x) => Math.abs(x) >= 1)) throw Error('Invalid sample or overload')
	if (!free.subarray(0, 0.3 * rate).every((v, i) => v === touched[i])) throw Error('Attacks differ before contact')
	function change(at) {
		const start = Math.round(at * rate)
		const rms = (x) => Math.sqrt(x.subarray(start, start + 2400).reduce((sum, v) => sum + v * v, 0) / 2400)
		return 20 * Math.log10(rms(touched) / rms(free))
	}
	const early = change(0.31)
	const late = change(0.65)
	const reply = change(1.05)
	if (!(early > -3 && late < -8 && late > -20)) throw Error('A light touch must shorten, not cut, the ring')
	if (!(Math.abs(reply) < 1)) throw Error('Damping persisted into the next pluck')
	return { early, late, reply }
}
