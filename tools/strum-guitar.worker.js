// Renders Strum's guitar notes off the main thread: a long note takes tens of ms, more than a frame.
import { renderPhysical } from '../src/dsp.js'

self.onmessage = ({ data: { id, sr, freq, ring, vel, bright } }) => {
	try {
		const samples = renderPhysical('guitar', sr, freq, ring, vel, { bright })
		self.postMessage({ id, samples }, [samples.buffer])
	} catch (err) {
		self.postMessage({ id, error: String(err) })
	}
}
