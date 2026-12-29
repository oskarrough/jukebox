// An edit while the song plays (src/player.js handoff): every note after it is heard once, at the level
// it has with no edit, and a note already sounding is not struck again. Rendered offline: nothing
// reaches a speaker.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { AHEAD, EFFECTS, begin, feed, handoff, runChain, synthFor, tune } from '../src/player.js'
import { compile } from '../src/score.js'

const RATE = 44100
const DRY = Object.fromEntries(EFFECTS.map((d) => [d.id, { on: false }]))
const TICK = 0.05
const score = (voice, bar) => compile(`title Handoff\nkey Am\ntempo 96\nreverb 0\nvoice v ${voice}\n\npattern A\nv | ${bar} | % |\n`, 'A')

// Plays `song` for `seconds` the way the page does, a tick every 50 ms, with an edit at each of `edits`
// (seconds on the audio clock, between two ticks). Returns the left channel.
async function play(song, seconds, edits = []) {
	const real = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
	// The page schedules as time passes; here time is whatever the next thing scheduled says it is.
	let now = 0
	const context = new Proxy(real, { get: (t, k) => (k === 'currentTime' ? now : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) })
	const synth = synthFor(context, real.destination)
	let playing = begin(synth, context, { kind: 'radio', since: 0 }, song)
	const waiting = [...edits]
	for (let tick = 0; tick * TICK < seconds; tick++) {
		now = tick * TICK
		tune(playing, runChain(DRY), 0, now)
		feed(playing, now + AHEAD, now)
		while (waiting.length && waiting[0] < now + TICK) {
			// never backwards, not even by the last digit of a float
			now = Math.max(now, waiting.shift())
			playing = handoff(playing, synth, context, song, runChain(DRY))
		}
	}
	return (await real.startRendering()).getChannelData(0).slice()
}

// `got` against `ref` over [from, to) seconds: its level in dB, and in dB what is left of it once the
// one gain that fits best is taken out. A second strike, a few milliseconds off, would be left over.
function against(ref, got, from, to) {
	const [a, b] = [from, to].map((t) => Math.round(t * RATE))
	let rr = 0
	let gr = 0
	let gg = 0
	for (let i = a; i < b; i++) {
		rr += ref[i] * ref[i]
		gr += got[i] * ref[i]
		gg += got[i] * got[i]
	}
	const fit = gr / rr
	let left = 0
	for (let i = a; i < b; i++) left += (got[i] - fit * ref[i]) ** 2
	return { level: 10 * Math.log10(gg / rr), leftover: 10 * Math.log10(left / rr) }
}

// The note under test starts at 2.5 s, the second bar's downbeat.
const NOTE = 2.5
const SOUNDS = {
	'a held pad': [score('pad', 'A3--------------- '), 0.6],
	'a kick': [score('kick', 'x... .... .... ....'), 0.12],
}
// Well before the note, just inside what used to be left to the fading song (50 ms), and nearly on it.
const BEFORE = [0.29, 0.21, 0.1, 0.06, 0.05, 0.045, 0.02, 0.008]

for (const [name, [song, long]] of Object.entries(SOUNDS))
	test(`${name} just after an edit is heard once, at its own level`, async () => {
		expect(song.errors).toEqual([])
		const ref = await play(song, 4)
		for (const d of BEFORE) {
			const { level, leftover } = against(ref, await play(song, 4, [NOTE - d]), NOTE, NOTE + long)
			expect([d, Math.abs(level) < 0.3, leftover < -28]).toEqual([d, true, true])
		}
	})

test('a note already sounding at an edit fades and is not struck again', async () => {
	const [song] = SOUNDS['a held pad']
	const ref = await play(song, 4)
	const got = await play(song, 4, [NOTE + 0.1])
	// up to the edit it is the same note
	expect(Math.abs(against(ref, got, NOTE, NOTE + 0.1).level)).toBeLessThan(0.1)
	// then it only falls: the same waveform, quieter and quieter
	const levels = [0.15, 0.3, 0.45, 0.6].map((t) => against(ref, got, NOTE + t, NOTE + t + 0.15).level)
	expect(levels).toEqual(levels.toSorted((a, b) => b - a))
	expect(levels[0]).toBeLessThan(-1)
	expect(levels.at(-1)).toBeLessThan(-20)
})

test('two edits in a row still add up to one song', async () => {
	const [song, long] = SOUNDS['a kick']
	const ref = await play(song, 4)
	const { level, leftover } = against(ref, await play(song, 4, [NOTE - 0.12, NOTE - 0.07]), NOTE, NOTE + long)
	expect(Math.abs(level)).toBeLessThan(0.3)
	expect(leftover).toBeLessThan(-28)
})
