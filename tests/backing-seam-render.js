import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { OfflineAudioContext } from 'node-web-audio-api'
import { feed, join, synthFor } from '../src/player.js'
import { loadBacking } from '../src/play/backings.js'

const rate = 22050
const half = 0.5

function schedule(audio, song, end) {
	// Fix the synth's noise offsets, plucks and room reflections only while building this graph.
	const random = Math.random
	let seed = 42
	Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
	try {
		const synth = synthFor(audio, audio.destination)
		const player = { song, session: synth.session(song), ...join(song, song.loop.dur - half, 0) }
		feed(player, end, 0)
		return player.cue.offset
	} finally {
		Math.random = random
	}
}

async function checkSeam(name, passage) {
	try {
		const text = readFileSync(`${import.meta.dir}/../music/${name}.song`, 'utf8')
		const { song, events } = loadBacking(text, passage)
		const first = half + (events[0]?.t ?? 0)
		const end = first + half
		const frames = Math.ceil(end * rate)
		const audio = new OfflineAudioContext(1, frames, rate)
		const offset = schedule(audio, song, end)
		assert(Math.abs(offset - song.loop.dur) < 0.005, `cue at ${offset}, expected ${song.loop.dur}`)
		const buffer = await audio.startRendering()
		const samples = buffer.getChannelData(0).slice()
		assert.equal(samples.length, frames)
		let peak = 0
		const start = Math.floor(first * rate)
		for (let i = 0; i < samples.length; i++) {
			if (!Number.isFinite(samples[i])) throw new Error(`Non-finite sample at ${i}`)
			if (i >= start) peak = Math.max(peak, Math.abs(samples[i]))
		}
		if (events.length) assert(peak > 0.001, `post-wrap peak ${peak} must exceed 0.001`)
	} catch (error) {
		throw new Error(`${name} / ${passage}: ${error.message}`, { cause: error })
	}
}

// Keep at most two independent graphs in flight, so one can render while the next is scheduled.
const queue = JSON.parse(await Bun.stdin.text()).values()
let completed = 0
async function render() {
	for (const [name, passage] of queue) {
		await checkSeam(name, passage)
		completed++
	}
}
await Promise.all([render(), render()])
console.log(completed)
