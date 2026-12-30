// Every instrument a voice can play, by group, with a line on how it sounds
// (read from src/synth.js). The guide, the instrument picker and the song
// reference read this; a new instrument in the synth gets its line here.
// Drum lanes take x X o . steps; every other group plays notes.

// The tone controls a sound responds to. Most sustained sounds use all
// five; on a struck or plucked note list just the ones you can hear.
const plucked = ['gate', 'bright']
const damped = [...plucked, 'rel']
const sliding = [...damped, 'glide']
const sustained = [...sliding, 'att']

export const GROUPS = [
	[
		'Keys and mallets',
		[
			['rhodes', 'tine electric piano with tremolo, growls hit hard', sliding],
			['clavinet', 'funky struck string, dry, stops as you let go', plucked],
			['piano', 'concert grand piano, felt hammer and warm spruce', damped],
			['organ', 'electric organ with a quick vibrato'],
			['pipe', 'pipe organ with an octave below, big room'],
			['harpsichord', 'bright quill pluck with an octave on top', plucked],
			['accordion', 'three reeds tuned apart, a musette'],
			['steeldrum', 'steel pan, a ringing strike', plucked],
			['marimba', 'wrapped mallet, harder strikes bring out the wood', ['bright']],
			['vibes', 'physical vibraphone, yarn mallet and motor fan', damped],
			['celesta', 'soft bell keys, a short glassy ring', ['bright']],
			['glock', 'glockenspiel, bright ringing metal', ['bright']],
			['xylophone', 'hard wooden bars, short and dry', ['bright']],
			['drip', 'water drips in tin cans, tuned by the note', []],
			['musicbox', 'tiny high tines in a long room', ['bright']],
			['bell', 'church bell, rings for seconds', ['gate']],
			['timpani', 'orchestral kettle drum, tuned by the note', ['gate']],
		],
	],
	[
		'Strings',
		[
			['strings', 'string section, slow bow and vibrato'],
			['fiddle', 'solo violin with a wide vibrato'],
			['cello', 'bowed physical cello, rosin bite and warm wood', sliding],
			['pizz', 'plucked strings, short and dark', plucked],
			['harp', 'concert harp, soft pluck, long ring', plucked],
			['guitar', 'physical acoustic guitar, with flamenco strokes', sliding],
			['eguitar', 'electric guitar through a small, pushed amp', sliding],
			['cleanguitar', 'clean electric guitar, chops short or rings', sliding],
			['drive', 'overdriven electric guitar; drive= adds dirt'],
			['wah', 'funk guitar through a wah that opens each pick', plucked],
			['banjo', 'bright twang, quick to die', ['gate']],
			['oud', 'fretless lute, paired strings, round body', plucked],
			['saz', 'bağlama, brighter and shorter than the oud', plucked],
			['qanun', 'zither, three strings a note, ringing', plucked],
		],
	],
	[
		'Winds and brass',
		[
			['flute', 'breathy flute with a slow vibrato'],
			['ney', 'reed flute, more breath than tone, scoops up'],
			['clarinet', 'hollow, woody reed'],
			['bassclarinet', 'bass clarinet, low reed that growls on a swell'],
			['oboe', 'thin, nasal reed'],
			['bassoon', 'dark low reed'],
			['brass', 'brass section, brighter played louder'],
			['trumpet', 'physical lip-reed trumpet, blooms played louder'],
			['sax', 'tenor saxophone, cane reed and smoky conical bore'],
			['horn', 'French horn, round and soft'],
			['tuba', 'low, round brass bass'],
		],
	],
	[
		'Voices',
		[
			['choir', 'choir singing ah, slow to swell'],
			['voices', 'soft oo pad, slow to swell'],
			['chop', 'one clipped sung syllable, cut at the note end'],
		],
	],
	[
		'Bass',
		[
			['808', 'sliding sine sub with a thump; drive= for phonk'],
			['logdrum', 'amapiano log drum, hollow, falls into pitch', sliding],
			['ebass', 'picked electric bass, bright and round', plucked],
			['fretless', 'fretless bass, warm, sings with vibrato'],
			['upright', 'physical double bass, woody pluck and slap growl', sliding],
			['synbass', 'saw and square, a filter that snaps shut'],
		],
	],
	[
		'Synths',
		[
			['moog', 'mono analog lead, made for ~ slides'],
			['pad', 'detuned saws, slow swell; a small att= stabs'],
			['chip', 'game console square with a little vibrato'],
			['cowbell808', 'the 808 cowbell as notes, C#5 its stock pitch', sliding],
			['sine', 'plain sine wave, pure'],
			['square', 'plain square wave, hollow'],
			['saw', 'plain saw wave, buzzy'],
			['triangle', 'plain triangle wave, soft'],
		],
	],
	[
		'Drums',
		[
			['kick', 'round electronic kick'],
			['akick', 'acoustic bass drum, 2D physical drumhead'],
			['snare', 'snare, a noise crack over a tuned body'],
			['asnare', 'acoustic snare, 2D head with rattling wires'],
			['brush', 'snare brush: tap x, sweep x---', ['gate']],
			['golpe', 'a guitarist’s nail on the top, o the fingertip'],
			['atom', 'acoustic maple tom, 2D head with pitch drop'],
			['rim', 'rimshot click'],
			['clap', 'hand clap, three quick hits and a tail'],
			['hat', 'closed hi-hat, O opens, p closes by foot'],
			['ohat', 'open hi-hat, c strikes closed, p shuts by foot'],
			['ride', 'ride, x X o on the bow, b B O on the bell'],
			['crash', 'crash cymbal, a hard stroke blooms late'],
			['tomlo', 'low tom'],
			['tommid', 'mid tom'],
			['tomhi', 'high tom'],
			['shaker', 'shaker'],
			['tamb', 'tambourine'],
			['cowbell', 'cowbell, one pitch'],
			['clave', 'claves, a high wooden click'],
			['block', 'wood block'],
			['guiro', 'güiro scrape'],
			['roof', 'rain on tin: x a drop, X a bough, x--- rain'],
			['tri', 'triangle, high and ringing'],
			['conga', 'open hand; o plays softly, X slaps'],
			['tumba', 'low conga; X slaps'],
			['bongo', 'high bongo; X slaps'],
			['bongolo', 'low bongo; X slaps'],
			['timbale', 'timbale, bright metal shell'],
			['cuica', 'samba friction drum; X sings high, o low'],
			['bodhran', 'Irish frame drum, deep'],
			['dum', 'darbuka centre stroke, deep'],
			['tek', 'darbuka rim stroke, sharp'],
			['riq', 'small frame drum with jingles'],
			['gong', 'gong, long and low'],
			['thunder', 'a thunder roll, seconds long'],
			['surf', 'a wave breaking, seconds long'],
		],
	],
]

// A voice option is defined here once for the reader, the guide and the score.
// `start` keeps the precision to drag by. `initial` is what the voice has
// without the option (null leaves it to the sound). `only` is a score rule;
// `legacy` keeps accepting an option on sounds that ignore it.
const melodic = (name, drum) => !drum
const number = (range, initial, start, hint, extra) => ({ range, initial, start, hint, ...extra })
export const VOICE_OPTIONS = {
	vol: number([0, 2], 0.8, '0.8', 'How loud'),
	pan: number([-1, 1], 0, '0.0', 'Left to right'),
	offset: number([-50, 50], undefined, '0', 'Milliseconds early (−) or late (+)', {
		detail: ' milliseconds, negative for early and positive for late',
	}),
	rev: number([0, 1], null, '0.2', 'How much reverb'),
	oct: number([-4, 4], 0, '0', 'Whole octaves up or down', { offer: melodic }),
	trans: number([-48, 48], 0, '0', 'Semitones up or down', { offer: melodic }),
	gate: number([0.05, 1], 1, '0.5', 'How much of each note sounds'),
	glide: number([0.005, 2], 0.07, '0.07', 'Seconds a ~ slide takes'),
	bright: number([0.1, 4], 1, '1.0', 'Dark to bright'),
	att: number([0.001, 4], null, '0.01', 'Seconds to fade in'),
	rel: number([0.005, 6], null, '0.2', 'Seconds to ring out', { fallback: 0.1 }),
	center: { start: 'D3', hint: 'The note chords sit around', offer: melodic },
	drive: number([0, 4], 0, '1.0', 'More gain and grit', { only: ['drive', '808', 'logdrum', 'eguitar', 'cleanguitar'], legacy: true }),
	echo: number([0, 16], 0, '3', 'Steps between echoes', { detail: ' steps, like echo=3' }),
	tail: number([0, 0.9], 0.5, '0.5', 'How much of each echo comes back', { detail: ', how much of each echo comes back' }),
	pump: number([0, 1], 0, '0.5', 'How far a kick turns it down', {
		offer: (name) => name !== 'kick',
		detail: ', how far the kick ducks it',
	}),
	wah: number([0, 1], null, '0.3', 'Where a foot rests on a wah pedal', {
		fallback: 0,
		detail: ', heel to toe: where the foot rests on the pedal',
	}),
	touch: number([0, 1], 0, '0.6', 'How far a hard note opens the wah', { detail: ', how far a hard note opens the wah' }),
	crush: number([0, 1], 0, '0.5', 'Share one dirty channel', {
		detail: ', how hard it’s driven into the channel all crushed voices share',
	}),
	motor: number([0, 12], null, '4', 'Pulses per second, 0 for off', {
		only: ['vibes'],
		fallback: 0,
		detail: ' pulses a second, 0 for the motor off',
	}),
	spot: number([0, 1], null, '0.7', 'Stick: centre to rim. Bass: bridge to neck', { only: ['asnare', 'atom', 'upright'] }),
	near: number([0.2, 3], 0.65, '0.65', 'Metres from the amp after <', {
		only: ['eguitar'],
		detail: ' metres, how close < brings the guitar to its amp',
	}),
	action: {
		only: ['guitar'],
		hint: 'How high the strings sit above the frets',
		initial: null,
		usual: 'normal',
		choices: { low: 'Flamenco buzz on hard strokes', normal: 'Clear, ringing strings' },
	},
	tones: {
		offer: melodic,
		hint: 'Which chord notes an x plays',
		initial: 'chord',
		choices: {
			chord: 'The whole chord',
			root: 'The root, or the bass note after /',
			rootless: 'Leave the root to the bass',
			top: 'The highest note',
			up: 'Climb one chord note per hit',
		},
	},
}

export function optionHint(option) {
	return option.range ? `${option.hint} · ${option.range.join(' to ')}` : option.hint
}
export function choiceHint(option, word) {
	return option.choices[word] + (word === (option.usual ?? option.initial) ? ' · default' : '')
}

// The options you can hear on each instrument, in menu order.
export const INSTRUMENTS = GROUPS.flatMap(([group, list]) =>
	list.map(([name, sound, tone]) => {
		const drum = group === 'Drums'
		const options = Object.keys(VOICE_OPTIONS).filter((k) => {
			if (sustained.includes(k)) return (tone ?? (drum ? [] : sustained)).includes(k)
			const { only, offer } = VOICE_OPTIONS[k]
			return only ? only.includes(name) : !offer || offer(name, drum)
		})
		options.sort((a, b) => (VOICE_OPTIONS[a].only?.length ?? Infinity) - (VOICE_OPTIONS[b].only?.length ?? Infinity))
		return { name, group, drum, sound, options }
	}),
)
// Sounds kept for existing scores, but disabled in UI pickers for now.
export const DISABLED_SOUNDS = new Set(['brush'])
