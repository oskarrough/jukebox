// A single cold kit hit can block a swipe for longer than the whole scheduling lead.
import { renderPhysical } from './dsp.js'

self.onmessage = ({ data }) => {
	const notes = data.map(([key, args]) => [key, renderPhysical(...args)])
	self.postMessage(
		notes,
		notes.map(([, samples]) => samples.buffer),
	)
}
