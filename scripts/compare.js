import { randomInt } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measure, wav } from './render.js'

// The two BS.1770 K-weighting stages at render.js's 44.1 kHz. Compare mean square
// across the whole clip, without loudness gating. This isn't a LUFS reading.
function filter(input, b0, b1, b2, a1, a2) {
	const output = new Float64Array(input.length)
	for (let i = 0; i < input.length; i++)
		output[i] = b0 * input[i] + b1 * (input[i - 1] ?? 0) + b2 * (input[i - 2] ?? 0) - a1 * (output[i - 1] ?? 0) - a2 * (output[i - 2] ?? 0)
	return output
}

export function weigh(channel) {
	const shelf = filter(channel, 1.5308412300503476, -2.650979995154729, 1.1690790799215869, -1.6636551132560204, 0.7125954280732254)
	return filter(shelf, 1, -2, 1, -1.9891696736297957, 0.9891990357870394)
}

function power(channels) {
	let energy = 0
	for (const channel of channels) for (const sample of weigh(channel)) energy += sample * sample
	return energy / (channels.length * channels[0].length)
}

// Each stem is an array of 44.1 kHz channels, like render(). A starts at zero;
// return B's start in seconds per WAV. Only the private order file identifies A and B.
export function compare(directory, clips) {
	const order = randomInt(2) ? ['old', 'new'] : ['new', 'old']
	const starts = {}
	const pairs = new Map()
	let peak = 0
	for (const [name, { old, new: take, backing }] of Object.entries(clips)) {
		const frames = old[0]?.length
		const stems = backing ? [old, take, backing] : [old, take]
		if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw Error('Use a lowercase clip name with digits or hyphens')
		if (!frames || stems.some((stem) => stem.length !== old.length || stem.some((channel) => channel.length !== frames)))
			throw Error(`${name}: expected matching channels and lengths`)
		const match = Math.sqrt(power(old) / power(take))
		if (!Number.isFinite(match) || !match) throw Error(`${name}: cannot match silent or invalid stems`)
		const pair = old.map((channel, c) => {
			const samples = new Float32Array(2 * frames)
			for (const [half, tag] of order.entries()) {
				const source = tag === 'old' ? channel : take[c]
				const gain = tag === 'old' ? 1 : match
				for (let i = 0; i < frames; i++) samples[half * frames + i] = gain * source[i] + (backing?.[c][i] ?? 0)
			}
			return samples
		})
		peak = Math.max(peak, measure(pair).peak)
		pairs.set(name, pair)
		starts[name] = frames / 44100
	}
	if (!peak) throw Error('Nothing to compare')
	// Never reshuffle an existing audition or change its backing between halves.
	mkdirSync(directory, { mode: 0o700 })
	writeFileSync(join(directory, 'order'), order.join(' '), { flag: 'wx', mode: 0o600 })
	const gain = 0.84 / peak
	for (const [name, pair] of pairs) {
		for (const channel of pair) for (let i = 0; i < channel.length; i++) channel[i] *= gain
		writeFileSync(join(directory, name + '.wav'), wav(pair), { flag: 'wx' })
	}
	return starts
}
