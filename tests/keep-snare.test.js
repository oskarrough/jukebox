import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { openingNotes, renderPhysical, storePhysical } from '../src/dsp.js'
import { feed, join } from '../src/player.js'
import { compile } from '../src/score.js'
import { createSynth, mtof } from '../src/synth.js'
import { createTrack } from '../src/track/instrument.js'
import { keep } from '../src/keep/keep.js'
import { createTake, yours } from '../src/track/take.js'

// Capture the samples each strike actually plays, before the ringing tails overlap.
function stage() {
	const audio = new OfflineAudioContext(1, 1, 44100)
	const synth = createSynth(audio, audio.destination, { strict: true })
	const make = audio.createBufferSource.bind(audio)
	const sources = []
	audio.createBufferSource = () => {
		const source = make()
		sources.push(source)
		return source
	}
	return { audio, synth, sources }
}
const samples = (source) => Buffer.from(source.buffer.getChannelData(0).slice().buffer)

test('a kept snare roll replays the same strokes after a reload and a midway start', () => {
	const bed = compile('tempo 120\nvoice kick kick\npattern a\nkick | x... .... .... .... | % | % | % |\nloop a')
	const take = createTake()
	const { audio, synth, sources } = stage()
	const clock = { steps: 64, stepDur: 0.125, startTime: 0, playing: true, now: () => 0, pos: () => 0 }
	const track = createTrack('Kit', 'drums', { audio, clock })
	track.instrument = track.instrument.change({ row: 1, sound: { inst: 'asnare' } })
	expect(track.audition().event.snareSlot).toBeUndefined()
	track.instrument = track.instrument.change({ row: 0 })
	const live = synth.session(track)
	const other = synth.session(track)
	// Seven close hits, a rest, then two more. Another hand plays a little louder between ours.
	const hits = [0, 1, 2, 3, 4, 5, 6, 8, 9].map((step) => {
		const n = track.note({ track, surface: 'drums', row: 1, time: step / 8, velocity: 0.8 })
		live.play(n.event, n.time)
		other.play(track.note({ track, row: 1, velocity: 0.817 }).event, n.time + 0.06)
		const [hit, neighbour] = sources.splice(0)
		expect(hit.buffer).not.toBe(neighbour.buffer)
		take.add(n, n.voice)
		return samples(hit)
	})
	const slots = [0, 1, 2, 3, 4, 5, 6, 0, 1]
	expect(hits.map((hit) => hits.findIndex((first) => first.equals(hit)))).toEqual(slots)
	take.show(1, true)
	const held = JSON.parse(JSON.stringify(keep(yours.take, track, bed)))
	expect(held.loop.events.map((e) => e.snareSlot)).toEqual(slots)
	// A fresh synth gets the opening from a worker, not the live player's cache.
	const replay = stage()
	for (const [key, args] of openingNotes(replay.synth.S, held, mtof)) {
		const bank = renderPhysical(...args)
		storePhysical(replay.synth.S, key, structuredClone(bank, { transfer: [bank.buffer] }))
	}
	feed({ song: held, session: replay.synth.session(held), ...join(held, 0.2, 0) }, 9.2, 0)
	const expected = [...hits.slice(2), ...hits]
	expect(replay.sources).toHaveLength(expected.length)
	for (const [i, source] of replay.sources.entries()) expect(samples(source).equals(expected[i])).toBe(true)
})
