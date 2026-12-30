// Hearing a kept loop, silently: what reaches the synth, when, and what it stands in for.
import { afterEach, expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { compile } from '../src/score.js'
import { createSynth } from '../src/synth.js'
import { createListening } from '../src/ui/listening.js'
import { createKeptPlayer } from '../src/keep/keep-play.js'

const song = compile('key Am\nvoice lead glock\npattern a\nlead | A4 ... C5 ... E5 ... .... |\nplay a\nloop a')
const take = { ...song, intro: { ...song.intro, events: [] } }
const track = {}
let player
afterEach(() => player.stop())

// A real synth on an offline clock that stands still, writing down each strike instead of sounding it.
function rig(extra) {
	const audio = new OfflineAudioContext(2, 44100, 44100)
	audio.resume = () => {}
	const synth = createSynth(audio, audio.destination)
	const { session } = synth
	const struck = []
	synth.session = (...args) => ({ ...session(...args), play: (e, at) => struck.push({ e, at }) })
	const seen = []
	const { playAlong } = createListening(synth, audio)
	player = createKeptPlayer({ audio, playAlong, changed: () => seen.push(player.take), ...extra })
	return { struck, seen }
}

test('stopped, it plays alone from the top of the loop, downbeat first, holding nothing back', async () => {
	const { struck, seen } = rig()
	await player.play(track, take, null)
	expect(struck[0].e).toBe(take.loop.events[0])
	expect(struck[0].at).toBeCloseTo(0.06, 6)
	expect(player.holds(track)).toBe(false)
	player.stop()
	expect(player.take).toBeNull()
	expect(seen).toEqual([take, null])
})

test('while the song plays, it lands on the song’s clock and stands in for its own track only', async () => {
	const { struck } = rig()
	// The song began long enough ago to be on the third note of its second turn.
	const third = take.loop.events[2]
	const start = 0.1 - (song.intro.dur + song.loop.dur + third.t)
	await player.play(track, take, start)
	expect(struck.map(({ e }) => e)).toEqual([third])
	expect(struck[0].at).toBeCloseTo(0.1, 6)
	expect(player.holds(track)).toBe(true)
	expect(player.holds({})).toBe(false)
	player.stop()
	expect(player.holds(track)).toBe(false)
})

test('Strum’s strings go to Strum’s guitar once it has loaded, and never start after a stop', async () => {
	const plucked = []
	const renders = []
	const strumSound = () => ({
		warm: () => new Promise((done) => renders.push(done)),
		pluck: (_, note) => plucked.push(note),
		dispose() {},
	})
	const { struck } = rig({ strumSound })
	const events = take.loop.events.map((e, string) => ({ ...e, string, steel: true }))
	const strummed = { ...take, voices: [{ ...song.voices[0], inst: 'guitar' }], loop: { ...take.loop, events } }
	const rendered = () => renders.splice(0).forEach((done) => done())
	const dropped = player.play(track, strummed, null)
	player.stop()
	rendered()
	await dropped
	expect(plucked).toEqual([])
	const heard = player.play(track, strummed, null)
	expect(plucked).toEqual([])
	rendered()
	await heard
	expect(plucked[0]).toMatchObject({ midi: 69, string: 0, steel: true })
	expect(struck).toEqual([])
})
