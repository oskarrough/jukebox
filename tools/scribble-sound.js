// One dry strike under a whole drawing. C4 is also the original speed of a file.
import { isRingingDrum, isPhysical } from '../src/dsp.js'
import { prepareOpening } from '../src/opening.js'
import { createSynth } from '../src/synth.js'
import { sampleSound } from './sample-sound.js'

const ROOT = 60

// A hat might only fill 50 ms of the render. Spread its audible body across the
// sheet, not the silence after it. The live channel supplies the instrument's level.
function body(audio, buffer) {
	const pcm = buffer.getChannelData(0)
	let peak = 0
	for (const x of pcm) peak = Math.max(peak, Math.abs(x))
	if (!peak) throw new Error('Empty Scribble source')
	const audible = (x) => Math.abs(x) >= peak * 0.06
	const first = pcm.findIndex(audible)
	const last = pcm.findLastIndex(audible)
	const clip = audio.createBuffer(1, last - first + 1, buffer.sampleRate)
	const out = clip.getChannelData(0)
	for (let i = 0; i < out.length; i++) out[i] = pcm[first + i] / peak
	return clip
}

export function createScribbleSound(audio, Offline = globalThis.OfflineAudioContext) {
	let selected, opening, source
	let ready = Promise.resolve(false)
	let disposed = false
	function clear() {
		selected = null
		opening?.cancel()
		opening = null
		source?.dispose()
		source = null
	}
	async function render(voice) {
		if (voice !== selected) return false
		// Yield the pointer event before building the offline graph. A quick
		// run through the picker doesn't build graphs for choices already gone.
		await new Promise((resolve) => setTimeout(resolve, 0))
		if (voice !== selected) return false
		const rate = Math.min(44100, audio.sampleRate)
		const offline = new Offline(1, rate, rate)
		const unconnected = offline.createGain()
		const synth = createSynth(offline, unconnected, { strict: true })
		const event = { v: 0, m: [ROOT], t: 0, d: 0.85, vel: 0.8 }
		const song = { voices: [voice], intro: { dur: 1, events: [event] } }
		// Use the player's opening worker. Never fall back to a synchronous
		// physical render in the page if a worker fails or a pick is superseded.
		if (isPhysical(voice.inst) && !isRingingDrum(voice.inst)) {
			opening = prepareOpening(synth.S, song)
			if (!opening || !(await opening.ready) || voice !== selected) return false
			opening = null
		}
		const session = synth.session(song, offline.destination, unconnected)
		session.play(event, 0)
		const rendered = await offline.startRendering()
		if (voice !== selected) return false
		source = sampleSound(audio, body(audio, rendered), ROOT, voice.inst)
		return true
	}
	return {
		prepare(voice) {
			if (disposed || !voice || voice.inst === 'sample') {
				clear()
				return Promise.resolve(false)
			}
			// Snapshot the guitar's live brightness getter, not just its name.
			if (selected?.inst === voice.inst && selected.bright === voice.bright && selected.spot === voice.spot) return ready
			clear()
			const pick = { ...voice, vol: 1, pan: 0, rev: 0, motor: null }
			selected = pick
			// Only one render in flight: startRendering itself can't be cancelled.
			ready = ready.then(async () => {
				try {
					if (await render(pick)) return true
				} catch (error) {
					console.warn('Scribble source:', error)
				}
				if (selected === pick) clear()
				return false
			})
			return ready
		},
		play(channel, note, at) {
			if (!source) return false
			source.play(channel, note, at)
			return true
		},
		stop() {
			source?.stop()
		},
		dispose() {
			disposed = true
			clear()
		},
	}
}
