// Only the sounds struck at time zero. After that the regular lookahead takes over.
import { openingNotes, prepareBatch } from './dsp.js'
import { mtof } from './synth.js'

export function prepareOpening(S, song) {
	const notes = openingNotes(S, song, mtof)
	if (!notes.length) return null
	return prepareBatch(S, notes) ?? { ready: Promise.resolve(false), cancel() {} }
}
