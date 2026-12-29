// Renders the same playing done several ways, in node: bun crashes when several test files render in one process.
import { expect } from 'bun:test'
import { spawnSync } from 'node:child_process'

const plain = ({ v, t, d, m, vel, breath }) => ({ v, t, d, m, vel, breath })

// `ways` are { voices, notes: [{ event, at }] }. Answers, for each, how many sources started (`airs`, one a breath
// on the flute), its `peak`, and `apart`, the furthest any sample is from the first way's.
export function rendersAlike(ways, seconds) {
	const sent = ways.map(({ voices, notes }) => {
		// A slur is hidden on its events, and is one breath only while they share it: sent once, beside them.
		const runs = [...new Set(notes.map(({ event }) => event.slur?.run).filter(Boolean))]
		return {
			voices,
			runs: runs.map((run) => run.map(plain)),
			notes: notes.map(({ event, at }) => ({ event: plain(event), at, run: runs.indexOf(event.slur?.run), i: event.slur?.i })),
		}
	})
	const code = `
		import { readFileSync } from 'node:fs'
		import { OfflineAudioContext } from 'node-web-audio-api'
		import { createSynth } from './src/synth.js'
		const { ways, seconds } = JSON.parse(readFileSync(0, 'utf8'))
		let first
		const out = []
		for (const { voices, runs, notes } of ways) {
			for (const run of runs) run.forEach((e, i) => Object.defineProperty(e, 'slur', { value: { run, i } }))
			// The same "random" air each time, so the same playing gives the same samples.
			let seed = 1
			Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
			const audio = new OfflineAudioContext(1, Math.ceil(seconds * 44100), 44100)
			let airs = 0
			const make = audio.createBufferSource.bind(audio)
			audio.createBufferSource = () => (airs++, make())
			// Into no room, whose echoes would only blur the comparison.
			const session = createSynth(audio, audio.destination, { strict: true }).session({ voices }, audio.destination, audio.createGain())
			for (const { event, at, run, i } of notes) session.play(run < 0 ? event : runs[run][i], at + 0.02)
			// A copy: the library frees its own while it is read.
			const wave = (await audio.startRendering()).getChannelData(0).slice()
			first ??= wave
			const most = (f) => wave.reduce((m, x, i) => Math.max(m, Math.abs(f(x, i))), 0)
			out.push({ airs, peak: most((x) => x), apart: most((x, i) => x - first[i]) })
		}
		console.log(JSON.stringify(out))
	`
	const r = spawnSync('node', ['--input-type=module', '-e', code], { encoding: 'utf8', input: JSON.stringify({ ways: sent, seconds }) })
	expect(r.stderr).toBe('')
	return JSON.parse(r.stdout)
}
