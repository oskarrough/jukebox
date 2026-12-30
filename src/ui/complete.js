// Suggestions while you write, on every line: settings, voice, pattern, play
// and loop at the start of a line, the song's voices inside a pattern,
// instruments and options on a voice line, pattern names on play and loop
// lines. Read from the text, so they're there before it compiles. Where the
// next word comes from a fixed list, the whole list is there once you reach
// it, before you type. On an empty line only the likeliest next thing is
// offered, for the ghost after the caret, unless you ask for them all.
import { musicLine, CHORDS, DRUMS, LOW, MELODIC, PATTERN_OPTIONS, SETTINGS, noteToMidi, parse, ORDER, PART } from '../score.js'
import { prefersFlats, transposeNoteName } from '../key.js'
import { DISABLED_SOUNDS, INSTRUMENTS as SOUNDS, VOICE_OPTIONS, choiceHint } from '../instruments.js'
import { tonic } from '../bricks.js'
import { barSize } from './ruler.js'
import { HINTS, START } from './hints.js'

const enabled = (name) => !DISABLED_SOUNDS.has(name)
export const INSTRUMENTS = [...MELODIC, ...DRUMS].filter(enabled)
// The instruments in the guide's order, each with its group and how it sounds.
const LISTED = SOUNDS.map((i) => i.name).filter(enabled)
const ABOUT = Object.fromEntries(SOUNDS.map((i) => [i.name, { group: i.group, hint: i.sound }]))
const about = (w) => ABOUT[w] ?? {}
const told = (w) => ({ hint: HINTS[w] })

// A space can open a slot just before the next option, even before
// there's a space on the other side. Only add the separator on acceptance.
function voiceSuggestions(sound, voice, rest, after, pos, all) {
	const suffix = /^\S/.test(after)
	if (suffix && !/\s$/.test(rest) && !/^(?:\w+=|#)/.test(after)) return null
	const value = /\s(\w+)=(\w*)$/.exec(rest)
	const written = (w) => (w.toLowerCase() === 'part' ? 'tones' : w.toLowerCase())
	const name = value && written(value[1])
	const option = sound.options.includes(name) && VOICE_OPTIONS[name]
	if (option?.choices && !Object.hasOwn(option.choices, value[2].toLowerCase())) {
		const prefix = value[2].toLowerCase()
		const items = Object.keys(option.choices)
			.filter((w) => w.startsWith(prefix))
			.map((w) => ({
				word: w,
				insert: w + (/^\s/.test(after) ? '' : ' '),
				hint: choiceHint(option, w),
				choice: name,
			}))
		return items.length ? { start: pos - prefix.length, end: pos, items } : null
	}
	const slot = /\s(\w*)$/.exec(rest)
	if (!slot && !all) return null
	const prefix = slot?.[1].toLowerCase() ?? ''
	const used = new Set([...(rest + ' ' + after).split(/\s+#/)[0].matchAll(/\s(\w+)=/g)].map((m) => written(m[1])))
	const items = sound.options
		.filter((w) => !used.has(w) && w.startsWith(prefix))
		.map((w) => ({
			word: w,
			insert: `${slot ? '' : ' '}${w}=${START[w] ?? ''}${suffix ? ' ' : ''}`,
			hint: w === 'wah' ? `Heel to toe · 0 to 1. Move it in a part with ${voice}.wah` : HINTS[w],
			choice: w === 'wah' || w === 'touch' ? w : undefined,
			beforeSpace: suffix,
		}))
	return items.length ? { start: pos - prefix.length, end: pos, items, free: !prefix } : null
}

// A note to hear `inst` by: the key's root, or a drum hit.
export function sample(inst, key) {
	if (DRUMS.includes(inst)) return 'x'
	return `${key.letter}${key.acc}${LOW.has(inst) ? 2 : 4}`
}

// Hear the suggested edit on the actual voice, even before the song compiles.
// For wah=, hold still for one beat, then rock the pedal. For touch=, play soft then hard.
export function optionScore(line, option, text, key) {
	const foot = musicLine(line)
	if (foot) {
		const voice = parse(text).song.voiceMap[foot.owner]
		if (!voice) return null
		line = text.split('\n')[voice.ln - 1]
	}
	const [, name, inst] = /^\s*voice\s+(\S+)\s+(\S+)/i.exec(line) ?? []
	if (!inst) return null
	let bar = `${name} | E3!!--- .... |`
	if (foot || option === 'wah' || option === 'touch') {
		const drum = DRUMS.includes(inst.toLowerCase())
		const hard = drum ? 'X...' : 'E3!---'
		const soft = drum ? 'o...' : 'E3??---'
		bar = `${name} | ${option === 'touch' ? soft : hard} ${hard} |`
		if (foot) bar += `\n${name}.wah | <>--- <>--- |`
		// A loop starts where the pedal ended. Return it to the suggested setting.
		if (option === 'wah') bar += `\n${name}.wah | .... ${START.wah}<>--- |`
	} else if (option === 'part') bar = `chords | ${tonic(key)} |\n${name} | x- x- x- .. |`
	return `beats 2\n${line}\npart A\n${bar}`
}

// What could finish the word ending at `pos` in `text`: { start, end, items,
// quiet, likely, free }, each item { word, insert, inst, group, hint }; or
// null. Quiet ones are only for the ghost, not worth a menu. `likely`: the
// first item is the likeliest, for the ghost. `free`: nothing has to be
// written here, so none is picked yet. `key` is the song's key; `all` asks
// for every choice at the caret, even on an empty line.
export function suggest(text, pos, key, all = false) {
	const lineStart = text.lastIndexOf('\n', pos - 1) + 1
	const before = text.slice(lineStart, pos)
	if (/(^|\s)#/.test(before)) return null
	const voice = /^\s*voice\s+(\S+)\s+(\S+)(.*)$/i.exec(before)
	if (voice && (voice[3] || all)) {
		const sound = SOUNDS.find((i) => i.name === voice[2].toLowerCase())
		if (sound) return voiceSuggestions(sound, voice[1], voice[3], text.slice(pos).split('\n', 1)[0], pos, all)
	}
	if (/\S/.test(text[pos] ?? '')) return null
	const word = /[\w.]*$/.exec(before)[0]
	const start = pos - word.length
	// Nothing written yet in a slot that's been reached: after its space, or asked for.
	const blank = !word && (all || /\s$/.test(before))
	const above = text.slice(0, lineStart).split('\n').slice(0, -1)
	const names = (re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))]
	const voices = names(/^[ \t]*voice[ \t]+(\S+)/gim)
	const patterns = names(new RegExp(`^[ \\t]*${PART}[ \\t]+(\\S+)`, 'gim'))
	// The words starting with the one being written, each written in as `write` has it.
	const offer = (list, write = (w) => w + ' ', { say = () => ({}), likely = false, free = false } = {}) => {
		const lower = word.toLowerCase()
		const items = [...new Set(list)]
			.filter((w) => w.toLowerCase().startsWith(lower) && w !== word)
			.map((w) => ({ word: w, insert: write(w), inst: INSTRUMENTS.includes(w), ...say(w) }))
		return items.length ? { start, end: pos, items, quiet: false, likely: likely && !word, free: free && !word } : null
	}
	// Only the next thing, written in at the caret.
	const next = (insert) => (insert ? { start: pos, end: pos, items: [{ word: insert, insert }], quiet: true } : null)
	const last = (re) => above.findLastIndex((l) => re.test(l))
	const meter = (song) => {
		const head = new RegExp(`^\\s*${PART}\\s+(\\S+)`, 'i')
		return barSize(song, head.exec(above.findLast((l) => head.test(l)) ?? '')?.[1])
	}
	const fresh = !above.length || !above.at(-1).trim()
	let m

	if (/^\s*[\w.]*$/.test(before)) {
		const pattern = last(new RegExp(`^\\s*${PART}\\b`, 'i'))
		const tail = last(new RegExp(`^\\s*(play|${ORDER})\\b`, 'i'))
		const lines = (list, likely, write = (w) => w + ' ') => {
			if (word) return offer(list, write, { say: told })
			if (all) return offer(likely ? [likely, ...list] : list, write, { say: told, likely: !!likely, free: true })
			return next(likely && write(likely))
		}
		// The head, before the first pattern.
		if (pattern < 0) {
			const used = new Set(above.map((l) => /^(\w+)/.exec(l)?.[1].toLowerCase()))
			return lines([...SETTINGS.filter((s) => !used.has(s)), 'voice', 'part', 'play', 'order'], voices.length && fresh ? 'part' : 'voice')
		}
		// After a play or loop line.
		if (tail > pattern) return lines(['part', 'play', 'order'], fresh && 'part')
		// A foot line is optional: never take the place of the next voice's ghost.
		const written = new Set(above.slice(pattern + 1).map((l) => musicLine(l)?.name))
		const likely = fresh ? 'part' : voices.find((v) => !written.has(v))
		const bars = (w) => w + (voices.includes(w) || w === 'chords' ? ' | ' : ' ')
		if (!word && !blank) return next(likely && bars(likely))
		const list = [...voices, 'chords', 'mute', 'part', 'play', 'order']
		// Don't suggest replacing a line of notes with a foot line.
		if (!text.slice(pos).split('\n', 1)[0].trim()) list.push(...voices.map((v) => `${v}.wah`))
		let foot
		const say = (w) => {
			if (!w.endsWith('.wah')) return voices.includes(w) ? {} : told(w)
			foot ??= wahBar(meter(parse(text).song))
			return { insert: `${w} | ${foot} |`, hint: HINTS['.wah'], choice: '.wah' }
		}
		const menu = offer(!word && likely ? [likely, ...list] : list, bars, { say, likely: !!likely, free: true })
		// Enter after a complete voice name mustn't turn its notes into pedal moves.
		if (menu?.items[0].choice === '.wah' && voices.includes(word)) menu.free = true
		return menu
	}
	// Picking an instrument for the name names the voice after it: shaker, shaker2.
	if (/^\s*voice\s+\w*$/i.test(before) && (word || blank)) {
		const named = (inst) => {
			const base = inst === '808' ? 'sub' : inst
			let name = base
			for (let n = 2; voices.includes(name); n++) name = base + n
			return `${name} ${inst} `
		}
		return offer(LISTED, named, { say: about, free: true })
	}
	if ((m = /^\s*voice\s+(\S+)\s+\w*$/i.exec(before))) {
		// A voice called kick probably plays a kick; those come first.
		const name = m[1].toLowerCase()
		const near = LISTED.filter((w) => w.startsWith(name) || name.startsWith(w))
		const s = offer([...near, ...LISTED], undefined, { say: about, likely: near.length > 0, free: !near.length })
		for (const item of s?.items ?? []) if (near.includes(item.word)) item.group = ''
		return s
	}
	if (new RegExp(`^\\s*${PART}\\s+\\w*$`, 'i').test(before))
		return word ? null : next([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !patterns.includes(l)))
	if ((m = new RegExp(`^\\s*${PART}\\s+(\\S+)\\s+from\\s+\\w*$`, 'i').exec(before))) {
		const others = patterns.filter((p) => p !== m[1])
		if (word) return offer(others)
		return blank ? offer([others.at(-1), ...others].filter(Boolean), undefined, { likely: true }) : null
	}
	if (new RegExp(`^\\s*${PART}\\s+\\S+\\s`, 'i').test(before))
		return word || blank
			? offer(['from', ...PATTERN_OPTIONS], (w) => (w === 'from' ? 'from ' : `${w}=${START[w]}`), { say: told, free: true })
			: null
	if ((m = new RegExp(`^\\s*(play|${ORDER})\\s(.*?)\\w*$`, 'i').exec(before))) {
		if (word) return offer(patterns)
		if (!blank) return null
		const prev = /(\w+)\S*\s*$/.exec(m[2])?.[1]
		const likely = patterns[prev ? patterns.indexOf(prev) + 1 : 0]
		return offer(likely ? [likely, ...patterns] : patterns, undefined, { likely: !!likely, free: true })
	}
	if (/^\s*mute\s/i.test(before)) {
		const muted = before.split(/\s+/)
		return word || blank
			? offer(
					voices.filter((v) => !muted.includes(v)),
					undefined,
					{ free: true },
				)
			: null
	}
	const music = musicLine(before)
	if (!music) return null
	if (music.name === 'chords') {
		const chord = /[A-G][#b]?\S*$/.exec(music.bars)
		if (chord) return chordNames(chord[0], pos, key)
		if (/\S/.test(text.slice(pos).split('\n')[0])) return null
	}
	if (!music.bars.slice(1).trim()) {
		const { song } = parse(text)
		const bar = music.name === 'chords' ? progression(key) : firstBar(song.voiceMap[music.owner], music.lane, meter(song), key)
		return bar && next(`${before.endsWith('|') ? ' ' : ''}${bar} |`)
	}
	return null
}

// The chords that could finish `written` on the chord row: the one the key
// makes on that root first, then its richer kinds, then the rest.
const KINDS = ['', 'm', '7', 'm7', 'maj7', 'm9', 'maj9', '9', 'm11', 'sus2', 'sus4', '6/9', 'add9', 'dim', '13']
function chordNames(written, pos, key) {
	const [, root] = /^([A-G][#b]?)/.exec(written)
	const pc = noteToMidi(`${root}4`) % 12
	const from = (((pc - (key?.pc ?? 0)) % 12) + 12) % 12
	// The scale's chords, from its root: major, or minor from the 3rd below.
	const own = key?.minor
		? { 0: 'm', 2: 'dim', 3: '', 5: 'm', 7: 'm', 8: '', 10: '' }
		: { 0: '', 2: 'm', 4: 'm', 5: '', 7: '', 9: 'm', 11: 'dim' }
	const first = own[from]
	const richer = first === 'm' ? ['m7', 'm9', 'm11'] : first === '' ? ['maj7', '7', '6/9', 'maj9'] : first === 'dim' ? ['m7b5'] : []
	const kinds = [...new Set([...(first == null ? [] : [first, ...richer]), ...KINDS])].filter((k) => k in CHORDS)
	const items = kinds
		.map((k) => root + k)
		.filter((w) => w.startsWith(written) && w !== written)
		.slice(0, 8)
		.map((w) => ({ word: w, insert: `${w} ` }))
	return items.length ? { start: pos - written.length, end: pos, items, quiet: false } : null
}

// Four bars of chords to start from, the ones most songs in the key use.
function progression(key) {
	const flats = prefersFlats(key)
	const at = (semis, kind) => transposeNoteName(`${key.letter}${key.acc}4`, semis, flats).slice(0, -1) + kind
	return (key.minor ? [at(0, 'm'), at(8, ''), at(3, ''), at(10, '')] : [at(0, ''), at(7, ''), at(9, 'm'), at(5, '')]).join(' | ')
}

// Rock the pedal once a beat, even in a part that borrows its meter.
const wahBar = ({ beats, steps }) =>
	Array(beats)
		.fill('<>' + '-'.repeat(steps - 1))
		.join(' ')

// A first bar: a hit on every beat for a drum, the key's chord a note a beat for anything else.
function firstBar(voice, lane, { beats, steps }, key) {
	if (!voice) return null
	if (lane) return lane === '.wah' ? wahBar({ beats, steps }) : null
	const root = sample(voice.inst, key)
	const chord = [0, key.minor ? 3 : 4, 7, key.minor ? 3 : 4]
	return Array.from({ length: beats }, (_, i) =>
		voice.drum ? 'x' + '.'.repeat(steps - 1) : transposeNoteName(root, chord[i % 4], prefersFlats(key)) + '-'.repeat(steps - 1),
	).join(' ')
}
