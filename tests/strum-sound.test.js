// The wiring between Strum and its guitar, silently: a stand-in guitar that only writes down what it's asked.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createStrumSound } from '../tools/strum-sound.js'

const note = { midi: 57, velocity: 0.48, duration: 1, string: 2, steel: false, time: 9 }

async function play(rendered) {
	const audio = new OfflineAudioContext(1, 44100, 44100)
	const asked = []
	const sound = createStrumSound(audio, () => ({ pluck: (n) => (asked.push(n), rendered), stop() {}, dispose() {} }))
	sound.pluck(audio.destination, note, 0.1)
	const samples = (await audio.startRendering()).getChannelData(0)
	const peak = (from, to) => Math.max(...samples.slice(from * 44100, to * 44100).map(Math.abs))
	return { asked, peak }
}

test('a rendered string plays on the guitar alone, at the time the host says', async () => {
	const { asked, peak } = await play(true)
	expect(asked).toEqual([{ ...note, time: 0.1 }])
	expect(peak(0, 1)).toBe(0)
})

test('a string still rendering is stood in for once, briefly', async () => {
	const { asked, peak } = await play(false)
	expect(asked).toHaveLength(1)
	expect(peak(0.1, 0.3)).toBeGreaterThan(0.01)
	expect(peak(0.6, 1)).toBeLessThan(0.001)
})
