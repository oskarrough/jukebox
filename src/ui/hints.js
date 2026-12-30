// A few words on what a setting, option or line does, shown when you point
// at it in the score. In the guide's words, where it has them.
import { VOICE_OPTIONS, optionHint } from '../instruments.js'
import { chordToMidis, parseKey } from '../score.js'
import { prefersFlats, transposeNoteName } from '../key.js'

export const DRUM_STEPS = 'x a hit, X an accent, o a soft hit, . a rest; x? softer, x! harder'

// What an option starts at when picked, to drag from: as many decimals as a drag should move by.
export const START = {
	...Object.fromEntries(Object.entries(VOICE_OPTIONS).map(([k, o]) => [k, o.start])),
	tempo: '120',
	beats: '4',
	steps: '4',
	swing: '0.1',
	loose: '1>0',
}

export const HINTS = {
	...Object.fromEntries(Object.entries(VOICE_OPTIONS).map(([k, o]) => [k, optionHint(o)])),
	// settings, in the head or on a part
	tempo: 'Beats a minute. Try 120>80 to slow down over the part.',
	beats: 'Beats to a bar',
	steps: 'Steps to a beat',
	swing: 'Lazy off-beats',
	loose: 'How far roof and drip fall from the beat; 1>0 pulls them into time',
	reverb: 'How much room',
	key: "The song's key",
	tags: 'The first tag sets the song’s folder',
	// lines
	voice: 'A voice: its name, then its sound',
	'.wah': 'Rock the wah each beat: < opens, > closes, <> does both',
	chords: 'The chords, bar by bar, that voices written in x steps play',
	from: 'Starts as a copy of that part',
	mute: 'Drops voices',
	part: 'A part of the song, like A or B: its name, then its music below',
	play: 'Plays once, before the order',
	order: 'The parts, going round forever: *2 plays one twice, +5 or -2 transposes it',
	pattern: 'The old word for part',
	loop: 'The old word for order',
}

// The notes of chord `sym` around D4, as in Dm9: D3 F3 A3 C4 E4. Null if
// it's no chord.
export function chordNotes(sym) {
	const notes = chordToMidis(sym.replace(/^\[|\][-!?]*$/g, ''), 62)
	// spelt as the chord's own key would: Gm9 has a Bb, E has a G#
	const root = /^\[?([A-G][#b]?)(m(?!aj))?/.exec(sym)
	const flats = root ? prefersFlats(parseKey(root[1] + (root[2] ?? ''))) : false
	return notes && notes.map((m) => transposeNoteName('C0', m - 12, flats)).join(' ')
}
