// Renders physical instruments off the main thread: a batch for the opening chord,
// or one note at a time as a song plays ahead.
import { ensureDspReady, renderPhysical } from './dsp.js'

function transferOf(samples) {
	if (samples?.ears) return [samples.ears[0].buffer, samples.ears[1].buffer]
	return samples?.buffer ? [samples.buffer] : []
}

let ready = false

self.onmessage = async ({ data }) => {
	if (data?.pageDsp) return
	if (!ready) {
		await ensureDspReady()
		ready = true
	}
	if (data && !Array.isArray(data)) {
		if (!data.key) return
		const samples = renderPhysical(...data.args)
		self.postMessage({ job: data.job, key: data.key, samples }, transferOf(samples))
		return
	}
	const notes = data.map(([key, args]) => [key, renderPhysical(...args)])
	self.postMessage(
		notes,
		notes.flatMap(([, samples]) => transferOf(samples)),
	)
}
