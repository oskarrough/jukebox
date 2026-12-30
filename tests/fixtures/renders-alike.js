// Renders the same playing done several ways, offline.
import { OfflineAudioContext } from 'node-web-audio-api'
import { createSynth } from '../../src/synth.js'

function start({ voices, notes }, seconds) {
	const audio = new OfflineAudioContext(1, Math.ceil(seconds * 44100), 44100)
	const out = { audio, airs: 0 }
	const make = audio.createBufferSource.bind(audio)
	audio.createBufferSource = () => (out.airs++, make())
	// The same "random" air each time, so the same playing gives the same samples. Put back before anything waits.
	const { random } = Math
	let seed = 1
	Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
	try {
		// Into no room, whose echoes would only blur the comparison.
		const session = createSynth(audio, audio.destination, { strict: true }).session({ voices }, audio.destination, audio.createGain())
		for (const { event, at } of notes) session.play(event, at + 0.02)
	} finally {
		Math.random = random
	}
	return out
}

// `ways` are { voices, notes: [{ event, at }] }. Answers, for each, how many sources started (`airs`, one a breath
// on the flute), its `peak`, and `apart`, the furthest any sample is from the first way's.
export async function rendersAlike(ways, seconds) {
	let first
	const all = []
	for (const way of ways) {
		const { audio, airs } = start(way, seconds)
		// A copy: the library frees its own while it is read.
		const wave = (await audio.startRendering()).getChannelData(0).slice()
		first ??= wave
		const most = (f) => wave.reduce((m, x, i) => Math.max(m, Math.abs(f(x, i))), 0)
		all.push({ airs, peak: most((x) => x), apart: most((x, i) => x - first[i]) })
	}
	return all
}
