import { mtof } from '../../jam/src/instruments/lib/kit.js'
import { stringsFor } from '../strum.js'
import { createLiveGuitar } from './host.js'

export const chord = stringsFor('Dm9').map(mtof)
export const stroke = chord.map((_, i) => i)

// A wide light end for touchscreens that don't report pressure. This maps the
// player's hand to the existing loss control; there is no gain envelope.
export const pressure = (depth) => 0.16 + 0.8 * depth ** 2

export function rest(guitar, depth, time = guitar.context.currentTime) {
	const damping = depth == null ? 0 : pressure(depth)
	for (const string of stroke) guitar.set({ damping }, { string, time })
}

export function strike(guitar, strings, time, strength = 0.42) {
	strings.forEach((string, i) => guitar.pluck(chord[string], strength, { string, time: time + i * 0.011, values: { ring: 2 } }))
}

// Two isolated passes, the same six seeds and level, no normalization. The
// second hand lands well after the attack and lifts before the little answer.
export const trial = { length: 2, down: 0.3, up: 0.7, depth: 0.25, reply: 1 }
export async function comparePalm(rate) {
	const audio = new OfflineAudioContext(2, rate * trial.length, rate)
	const pair = audio.createChannelMerger(2)
	pair.connect(audio.destination)
	for (let side = 0; side < 2; side++) {
		const guitar = await createLiveGuitar(audio, { strings: 6 })
		guitar.connect(pair, 0, side)
		strike(guitar, stroke, 0)
		if (side) {
			rest(guitar, trial.depth, trial.down)
			rest(guitar, null, trial.up)
		}
		strike(guitar, [5, 4], trial.reply, 0.32)
		strike(guitar, [2], trial.reply + 0.16, 0.36)
		rest(guitar, 1, 1.65)
		await guitar.flush()
	}
	const passes = await audio.startRendering()
	const result = audio.createBuffer(1, passes.length * 2, rate)
	result.copyToChannel(passes.getChannelData(0), 0)
	result.copyToChannel(passes.getChannelData(1), 0, passes.length)
	return result
}
