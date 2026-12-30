// Only the sounds struck at time zero. After that the regular lookahead takes over.
import { openingNotes, sameSounds, storePhysical } from './dsp.js'
import { mtof } from './synth.js'

export function prepareOpening(S, song) {
	const notes = openingNotes(S, song, mtof)
	if (!notes.length) return null
	let worker, timer, cancel
	const ready = new Promise((resolve) => {
		// Workers can be unavailable (or fail to load). Fall back to the ordinary player.
		function finish(ok) {
			clearTimeout(timer)
			worker?.terminate()
			resolve(ok)
		}
		cancel = () => finish(false)
		try {
			worker = new Worker(new URL('./opening.worker.js', import.meta.url), { type: 'module' })
			worker.onmessage = ({ data }) => {
				for (const [key, samples] of data) storePhysical(S, key, samples)
				finish(true)
			}
			worker.onerror = worker.onmessageerror = cancel
			timer = setTimeout(cancel, 2000)
			sameSounds(worker)
			worker.postMessage(notes)
		} catch {
			cancel()
		}
	})
	return { ready, cancel }
}
