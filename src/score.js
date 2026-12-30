// The score parser, started from Simon Willison's Scrimshaw Jukebox
// (https://tools.simonwillison.net/scrimshaw-jukebox, Apache License 2.0, see LICENSE here).
// Ours now: change it to whatever the game needs.
import { stepTime, tempoAt, tempoMap } from './tempo.js'
import { INSTRUMENTS, VOICE_OPTIONS } from './instruments.js'
import { HANDS, dice, near } from './roof.js'
import { pace, parseFoot } from './wah.js'
import { STROKES, grip as handGrip, ligadoString, playHands, shakeStrings, stringsFor } from './guitar-hand.js'

const names = (drum) => INSTRUMENTS.filter((i) => i.drum === drum).map((i) => i.name)
const MELODIC = names(false)
const DRUMS = names(true)

const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
// q is a half-flat, a quarter tone down: Eq4 is the E half-flat of maqam Rast
// and Bayati. Its midi number is fractional and the synth plays it as such.
const NOTE_RE = /^([A-Ga-g])(##|bb|#|b|q)?([0-8])$/
const ACC = { '': 0, '#': 1, '##': 2, b: -1, bb: -2, q: -0.5 }

function noteToMidi(s) {
	const m = NOTE_RE.exec(s)
	if (!m) return null
	return 12 * (+m[3] + 1) + PC[m[1].toLowerCase()] + ACC[m[2] || '']
}

// Every setting the head takes, as in tempo 120; tempo, beats, steps and
// swing also work inside a pattern, and on its line as tempo=90.
const SETTINGS = ['title', 'key', 'tempo', 'beats', 'steps', 'swing', 'reverb', 'tags', 'about', 'composer', 'by', 'game', 'street', 'at']
const PATTERN_OPTIONS = ['tempo', 'beats', 'steps', 'swing', 'loose']

// The words that head a part and the order the parts go round in, as regex
// source. `pattern` and `loop` are what they were called, and scores out there
// still say so: read both, write only the new ones.
const PART = '(?:part|pattern)'
const ORDER = '(?:order|loop)'

// The reader and editor share the same line, even while its bars are being written.
// In clav.wah@2, name is clav.wah (the key in raw and where), owner is clav,
// lane is .wah and patch is @2. Keep the spaces and first | for the painter.
const MUSIC = /^(?<indent>\s*)(?<name>(?<owner>[A-Za-z_]\w*)(?<lane>\.\w+)?)(?<patch>@\d+)?(?<gap>\s*)(?<bars>\|.*)$/
export const musicLine = (line) => MUSIC.exec(line)?.groups

// Every option a voice line takes, as in vol=0.8.
const OPTIONS = Object.keys(VOICE_OPTIONS)
const TONES = Object.keys(VOICE_OPTIONS.tones.choices)
const DEFAULTS = Object.fromEntries(
	OPTIONS.filter((k) => k !== 'oct' && VOICE_OPTIONS[k].initial !== undefined).map((k) => [k, VOICE_OPTIONS[k].initial]),
)

// Instruments that sound best an octave or two down: their chords and roots
// sit around D2 unless center= says otherwise.
const LOW = new Set([
	'808',
	'logdrum',
	'ebass',
	'upright',
	'fretless',
	'synbass',
	'tuba',
	'bassoon',
	'timpani',
	'cello',
	'bassclarinet',
	'eguitar',
])

// Each chord as semitones above its root; 12 and up are the colours a
// pianist plays above the octave: 14 the 9th, 17 the 11th, 21 the 13th.
const CHORDS = {
	'': [0, 4, 7],
	maj: [0, 4, 7],
	m: [0, 3, 7],
	min: [0, 3, 7],
	5: [0, 7],
	6: [0, 4, 7, 9],
	m6: [0, 3, 7, 9],
	7: [0, 4, 7, 10],
	m7: [0, 3, 7, 10],
	maj7: [0, 4, 7, 11],
	mmaj7: [0, 3, 7, 11],
	9: [0, 4, 7, 10, 14],
	m9: [0, 3, 7, 10, 14],
	maj9: [0, 4, 7, 11, 14],
	add9: [0, 4, 7, 14],
	madd9: [0, 3, 7, 14],
	'6/9': [0, 4, 7, 9, 14],
	'm6/9': [0, 3, 7, 9, 14],
	// An 11 leaves out the 3rd, a 13 the 11th, as pianists do.
	11: [0, 7, 10, 14, 17],
	m11: [0, 3, 7, 10, 14, 17],
	13: [0, 4, 7, 10, 14, 21],
	m13: [0, 3, 7, 10, 14, 21],
	maj13: [0, 4, 7, 11, 14, 21],
	sus2: [0, 2, 7],
	sus4: [0, 5, 7],
	sus: [0, 5, 7],
	'7sus4': [0, 5, 7, 10],
	'9sus4': [0, 5, 7, 10, 14],
	dim: [0, 3, 6],
	dim7: [0, 3, 6, 9],
	m7b5: [0, 3, 6, 10],
	aug: [0, 4, 8],
	'+': [0, 4, 8],
	'7b9': [0, 4, 7, 10, 13],
	'7#9': [0, 4, 7, 10, 15],
	'maj7#11': [0, 4, 7, 11, 18],
}

function pcOf(letter, acc) {
	return (PC[letter.toLowerCase()] + ACC[acc || ''] + 12) % 12
}

// `key C`, `key Dm`, `key F#`. Existing songs may omit it.
export function parseKey(s) {
	if (s == null || s === '') return null
	const m = /^([A-G])(#|b)?\s*(maj|major|min|minor|m)?$/i.exec(String(s).trim())
	if (!m) return null
	const letter = m[1].toUpperCase()
	const acc = m[2] || ''
	const mode = (m[3] || '').toLowerCase()
	const minor = mode === 'm' || mode === 'min' || mode === 'minor'
	const pc = (PC[letter.toLowerCase()] + (ACC[acc] || 0) + 12) % 12
	return { letter, acc, minor, pc, name: letter + acc + (minor ? 'm' : '') }
}
function placeNear(pc, lo) {
	return lo + ((((pc - lo) % 12) + 12) % 12)
}

// Dm7, C/E, C6/9: its root, its kind and the note after the slash.
const CHORD_RE = /^([A-G])(#|b)?(.*?)(?:\/([A-G])(#|b)?)?$/
function parseChord(sym) {
	const m = CHORD_RE.exec(sym)
	if (!m || !Object.hasOwn(CHORDS, m[3])) return null
	return { root: pcOf(m[1], m[2]), ivs: CHORDS[m[3]], bass: m[4] ? pcOf(m[4], m[5]) : null }
}

// A power chord on electric guitar as a hand takes it: root on the low strings, fifth and octave above.
// Null for any other chord or sound.
function grip(sym, { inst, center }) {
	const root = inst === 'eguitar' && /^([A-G](?:#|b)?)5$/.exec(sym)
	if (!root) return null
	const low = noteToMidi(root[1] + '2') + 12 * Math.round((center - 38) / 12)
	return [low, low + 7, low + 12]
}

// [Dm7] or [C/E] -> midi notes voiced in a window around `center`. Chords
// with colours above the octave are voiced the way a pianist would; the
// rest as they always were, every note within a few steps of `center`.
function chordToMidis(sym, center) {
	const c = parseChord(sym)
	if (!c) return null
	if (c.ivs.some((iv) => iv >= 12)) return voicing(c, center)
	const lo = center - 6
	const set = new Set(c.ivs.map((iv) => placeNear((c.root + iv) % 12, lo)))
	if (c.bass != null) set.add(placeNear(c.bass, lo - 12))
	return [...set].sort((a, b) => a - b)
}

// The best way to play chord `c` near `center`: every note within 14 steps
// of it, colours above the root's octave, close rather than spread, seldom
// two a semitone apart. After `prev`, the one the hands move least to reach;
// with nothing before, root at the bottom.
function voicing(c, center, prev) {
	const notes = c.ivs.map((iv) => ({ pc: (c.root + iv) % 12, colour: iv >= 12, root: iv === 0 }))
	const places = notes.map((n) => {
		const out = []
		for (let m = placeNear(n.pc, center - 14); m <= center + 14; m += 12) out.push(m)
		return out
	})
	let best = null
	let least = Infinity
	const pick = (k, chosen) => {
		if (k < notes.length) {
			for (const m of places[k]) pick(k + 1, [...chosen, m])
			return
		}
		const root = notes.some((n) => n.root) ? chosen[notes.findIndex((n) => n.root)] : null
		if (root != null && notes.some((n, i) => n.colour && chosen[i] <= root + 12)) return
		const sorted = [...chosen].sort((a, b) => a - b)
		let cost = 0
		for (let i = 1; i < sorted.length; i++) {
			const gap = sorted[i] - sorted[i - 1]
			if (gap < 1) return
			cost += gap === 1 ? 4 : 3 * Math.max(0, gap - 5)
		}
		const middle = (sorted[0] + sorted.at(-1)) / 2
		if (prev?.length) {
			const near = (a, list) => Math.min(...list.map((b) => Math.abs(a - b)))
			cost += sorted.reduce((n, a) => n + near(a, prev), 0) + prev.reduce((n, b) => n + near(b, sorted), 0)
			cost += 0.3 * Math.abs(middle - center)
		} else cost += Math.abs(middle - center) + (root == null || sorted[0] === root ? 0 : 6)
		if (cost < least) [best, least] = [sorted, cost]
	}
	pick(0, [])
	if (!best) {
		const lo = center - 6
		best = [...new Set(c.ivs.map((iv) => placeNear((c.root + iv) % 12, lo) + (iv >= 12 ? 12 : 0)))].sort((a, b) => a - b)
	}
	if (c.bass != null && c.bass !== best[0] % 12) best = [placeNear(c.bass, best[0] - 12), ...best]
	return best
}

// Whose strings take :down, :up and :mute. The other strokes are guitar's alone; :half, :scrape and :gate cleanguitar's.
const STRUMMED = new Set(['guitar', 'cleanguitar'])
const SHAPED = new Set(['flute', 'trumpet', 'sax', 'bassclarinet', 'cello', 'eguitar'])
const BREATH_TAGS = new Set(['vib', 'novib', 'flutter', 'scoop', 'palm', 'mute', 'half', 'scrape', 'gate', ...STROKES])
// A share of the note, as in gate=, on one stroke: :gate=0.4.
export const GATE_SRC = ':gate=(?:\\d*\\.\\d+|\\d+)(?![\\d.])'
export const TAG_SRC = ':(?:novib|vib|flutter|scoop|palm|mute|half|scrape|picado|thumb|down|up)(?![A-Za-z=])'
const VALID_MARK_SRC = `(?:[!?<>]|${TAG_SRC}|${GATE_SRC})`
const MARK_SRC = '(?:[!?<>]|:[A-Za-z]+(?:=[\\d.]*)?)'
const T_HOLD = new RegExp(`^(${MARK_SRC}*)(-+)(${MARK_SRC}*)$`)
const T_REST = /^(\.+)(-*)$/
const NOTE_SRC = '[A-Ga-g](?:##|bb|#|b|q)?[0-8]'
const T_NOTE = new RegExp(`^(~?)(\\[[^\\]]+\\]|${NOTE_SRC}(?:\\+${NOTE_SRC})*)(${MARK_SRC}*)(-*)(${MARK_SRC}*)$`)
// Strict note, hold and rest token matchers shared by key transposition and editor helpers.
const HOLD_TOKEN = new RegExp(`^(${VALID_MARK_SRC}*)(-+)(${VALID_MARK_SRC}*)$`)
const NOTE_TOKEN = new RegExp(`^(~?)(\\[[^\\]]+\\]|${NOTE_SRC}(?:\\+${NOTE_SRC})*)(${VALID_MARK_SRC}*)(-*)(${VALID_MARK_SRC}*)$`)
const REST_TOKEN = T_REST

// A bar of steps like a drum lane's, x... ..x. x---, on a voice that takes
// notes: it plays the chord row's chord in that rhythm, - holding.
export const FOLLOW_BAR = /^[.\-\s]*[xXo][!?]*(?:[.\-\s]|[xXo][!?]*)*$/
// One match per step, including its whole touch. Don't strip spaces before
// scanning: x? is a soft hit, x ? is a hit followed by a stray mark.
export const HIT_STEP = /[xXo][!?]*|\S/gu
const HIT = { x: 0.8, X: 1.05, o: 0.42 }

// What's wrong with a word that should be a note.
const noteMsg = (s) => (/^[A-Ga-g](##|bb|#|b|q)?$/.test(s) ? 'Needs an octave, like C4' : `No note called ${s}`)

const steps = (n) => (n === 1 ? '1 step' : `${n} steps`)

export function hitVelocity(hit) {
	const base = HIT[hit[0]]
	return base && velFrom(hit.slice(1), base)
}

function velFrom(marks, v = 0.8) {
	for (const ch of marks) v *= ch === '!' ? 1.25 : 0.6
	return Math.min(1.35, v)
}

// < and > cover the dashes in their own word. C4--<---- is two words run together, and on eguitar
// ---< would lean in from the first dash, not the last. Says so, and reads on as it was meant.
function placeMarks(tok, inst, err) {
	if (!SHAPED.has(inst) || !/-[<>]/.test(tok)) return [tok]
	const apart = tok.replace(/-([<>]+)(?=-)/g, '- $1')
	const words = apart.split(' ')
	if (!words.every((w) => T_HOLD.test(w) || T_NOTE.test(w))) return [tok]
	const sign = /-([<>]+)/.exec(tok)[1]
	if (words.length > 1) {
		err(`${sign} covers the dashes after it, as a word of its own: put a space before it`, { kind: 'marks', word: tok, to: apart })
		return words.flatMap((w) => placeMarks(w, inst, err))
	}
	if (inst !== 'eguitar') return words
	const to = tok.replace(/(-+)([<>]+)/, '$2$1')
	err(`${sign} goes before the dashes it covers`, { kind: 'marks', word: tok, to })
	return [to]
}

function parseMarks(raw, err, inst, word, hold) {
	let dyn = ''
	let shape = ''
	let vib = null
	let flutter = false
	let scoop = false
	let palm = false
	let stroke = null
	let mute = false
	let half = false
	let scrape = false
	let gate = null
	for (const m of raw.matchAll(/[!?<>]|:[A-Za-z]+(?:=[\d.]*)?/g)) {
		const tok = m[0]
		if (tok === '!' || tok === '?') dyn += tok
		else if (tok === '<' || tok === '>') {
			if (!shape.endsWith(tok) && shape.length < 2) shape += tok
		} else {
			const [tag, value] = tok.slice(1).toLowerCase().split('=')
			if (!BREATH_TAGS.has(tag))
				err(
					`No mark called ${tok} (use :vib or :novib on flute and trumpet, :flutter on flute, :scoop on trumpet, :palm on eguitar, :picado, :thumb, :down, :up or :mute on guitar, :down, :up, :mute, :half, :scrape or :gate=0.4 on cleanguitar)`,
					{
						kind: 'mark',
						word: tok,
					},
				)
			else if (tag === 'gate') {
				gate = Number(value || NaN)
				if (!(gate >= 0.05 && gate <= 1)) {
					err(':gate takes 0.05 to 1, how much of this note sounds, like :gate=0.4', { kind: 'mark', word })
					gate = null
				}
			} else if (value != null) err(`Only :gate takes a number, not :${tag}`, { kind: 'mark', word })
			else if (tag === 'mute') mute = true
			else if (tag === 'half') half = true
			else if (tag === 'scrape') scrape = true
			else if (STROKES.includes(tag)) {
				if (stroke) err('One stroke for each note', { kind: 'mark', word })
				stroke = tag
			} else if (tag === 'palm') palm = true
			else if (tag === 'flutter') flutter = true
			else if (tag === 'scoop') scoop = true
			else vib = tag
		}
	}
	if (scoop && (hold || inst !== 'trumpet')) err('Only trumpet plays :scoop, written on the note you strike', { kind: 'mark', word })
	if (palm && (hold || inst !== 'eguitar')) err('Only eguitar plays :palm, written on the note you strike', { kind: 'mark', word })
	if ((stroke || mute) && (hold || !STRUMMED.has(inst)))
		err('Only guitar plays :picado, :thumb, :down, :up and :mute (cleanguitar the last three), written on the note you strike', {
			kind: 'mark',
			word,
		})
	else if ((half || scrape || gate != null) && (hold || inst !== 'cleanguitar'))
		err('Only cleanguitar plays :half, :scrape and :gate, written on the note you strike', { kind: 'mark', word })
	else if ((half || scrape) && !stroke) err(':half and :scrape go with a stroke, like :down:half', { kind: 'mark', word })
	else if (half && mute) err(':half is halfway to :mute. Keep one', { kind: 'mark', word })
	else if (inst === 'cleanguitar' && (stroke === 'picado' || stroke === 'thumb'))
		err('cleanguitar is played with a pick: use :down or :up, and :mute, :half or :scrape with either', { kind: 'mark', word })
	else if (mute && !stroke) err(':mute goes with a stroke, like :down:mute', { kind: 'mark', word })
	if (inst !== 'flute') {
		const unsupported = (msg) => err(msg, { kind: 'mark', word })
		if (hold && dyn) unsupported(`On ${inst}, put ? or ! on the note you strike. Strike it again to change loudness`)
		else if (flutter || (vib && inst !== 'trumpet'))
			unsupported('Only flute plays :flutter, and only flute and trumpet :vib and :novib. Remove the tag or switch sound')
		else if (shape && !SHAPED.has(inst)) unsupported(`${inst} can't swell or fade mid-note. Use ? or ! on the note instead`)
	}
	return { dyn, shape, vib, flutter, scoop, palm, stroke, mute, half, scrape, gate, hasBreath: !!(shape || vib || flutter) }
}

/* ------------------------------------------------------------------ parse */
function parse(text) {
	const errors = []
	// Each error says what kind it is and, when it can, the `word` it's about
	// and which `bar` on the line, from 0, so the page can point at it and fix it.
	const err = (ln, msg, about) => errors.push({ line: ln, msg, ...about })
	// Read the whole value: a numeric prefix can hide a glide or a fade.
	const inRange = (ln, name, val, lo, hi, def, what = `${lo} to ${hi}`) => {
		const n = Number(val)
		if (val !== '' && isFinite(n) && n >= lo && n <= hi && (!['beats', 'steps', 'oct'].includes(name) || Number.isInteger(n))) return n
		err(ln, `${name} takes ${what}`, { kind: 'value', word: val || name })
		return def
	}
	function timing(ln, name, val) {
		switch (name) {
			case 'tempo': {
				const speeds = val.split('>').map(Number)
				if (speeds.every((n) => n >= 20 && n <= 400)) return speeds.every((n) => n === speeds[0]) ? speeds[0] : speeds
				err(ln, 'tempo takes 20 to 400 BPM, or a change like 132>90', { kind: 'value', word: val || name })
				return 120
			}
			case 'beats':
				return inRange(ln, name, val, 1, 16, 4, 'a whole number from 1 to 16')
			case 'steps':
				return inRange(ln, name, val, 1, 12, 4, 'a whole number from 1 to 12')
			case 'swing':
				return inRange(ln, name, val, 0, 0.75, 0)
			case 'loose': {
				// loose=1>0: loose at the start of the pattern, in time by its end
				const [from, to = from, more] = val.split('>').map((s) => (s === '' ? NaN : Number(s)))
				if (more === undefined && [from, to].every((n) => n >= 0 && n <= 1)) return [from, to]
				err(ln, 'loose takes 0 to 1, or a change like 1>0', { kind: 'value', word: val })
				return [0, 0]
			}
		}
	}
	const song = {
		title: 'Untitled',
		composer: '',
		about: '',
		street: '',
		at: [],
		game: '',
		tags: [],
		tempo: 120,
		beats: 4,
		steps: 4,
		swing: 0,
		reverb: 0.3,
		key: null,
		voices: [],
		voiceMap: {},
		patterns: {},
		patternOrder: [],
		play: [],
		loop: [],
	}
	let cur = null
	const lines = String(text).split(/\r?\n/)

	lines.forEach((raw, i) => {
		const ln = i + 1
		const line = raw.replace(/(^|\s)#.*$/, '').trim()
		if (!line) return

		const music = musicLine(line)
		if (music) {
			const { name, patch } = music
			if (!cur) {
				err(ln, 'No part above', { kind: 'outside' })
				return
			}
			const cells = music.bars
				.slice(1)
				.split('|')
				.map((s) => s.trim())
			while (cells.length && cells[cells.length - 1] === '') cells.pop()
			const bars = []
			cells.forEach((b, k) => {
				if (b === '') err(ln, 'Empty bar', { kind: 'empty-bar', bar: k })
				else bars.push(b)
			})
			const at = patch ? +patch.slice(1) : 0
			if (patch && at < 1) err(ln, 'Bars start at 1', { kind: 'at0', word: name + patch })
			if (name === 'chords') {
				cur.chords.push({ bars, ln, at })
				return
			}
			;(cur.raw[name] ??= []).push({ bars, ln, at })
			if (!cur.voiceOrder.includes(name)) cur.voiceOrder.push(name)
			return
		}

		const words = line.split(/\s+/)
		const kw = words[0].toLowerCase()
		const restStr = line.slice(words[0].length).trim()
		const target = cur ? cur.opts : song

		switch (kw) {
			case 'title':
				song.title = restStr || song.title
				break
			case 'composer':
			case 'by':
				song.composer = restStr
				break
			case 'about':
				song.about = restStr
				break
			case 'street':
				song.street = restStr
				break
			case 'game':
				song.game = restStr.toLowerCase()
				break
			case 'tags':
				song.tags = restStr.toLowerCase().split(/\s+/).filter(Boolean)
				break
			case 'at':
				song.at = restStr.toLowerCase().split(/\s+/).filter(Boolean)
				break
			case 'tempo':
			case 'beats':
			case 'steps':
			case 'swing':
				target[kw] = timing(ln, kw, restStr)
				break
			case 'reverb':
				song.reverb = inRange(ln, kw, restStr, 0, 1, 0.3)
				break
			case 'key': {
				const k = parseKey(restStr)
				if (!k) err(ln, restStr ? `No key called ${restStr}` : 'Needs a key, like Dm', { kind: 'key', word: restStr || 'key' })
				else song.key = k
				break
			}
			case 'voice':
				parseVoice(words.slice(1), ln)
				break
			case 'part':
			case 'pattern': {
				const name = words[1]
				if (!name || !/^[A-Za-z_]\w*$/.test(name)) {
					err(ln, name ? 'Names use letters, digits and _' : 'Needs a name', { kind: 'pattern-name', word: name ?? words[0] })
					cur = null
					return
				}
				if (song.patterns[name]) err(ln, `${name} is already a part`, { kind: 'pattern-twice', word: name })
				cur = { name, ln, from: null, opts: {}, raw: {}, chords: [], voiceOrder: [], mute: new Set() }
				for (let k = 2; k < words.length; k++) {
					const w = words[k]
					if (w.toLowerCase() === 'from') {
						cur.from = words[++k]
						continue
					}
					const kv = /^(\w+)=(.+)$/.exec(w)
					if (!kv) {
						const bare = /^(\w+)\W?/.exec(w)?.[1].toLowerCase()
						const lone = PATTERN_OPTIONS.includes(bare) && w === bare && words[k + 1]
						err(ln, PATTERN_OPTIONS.includes(bare) ? 'Missing =' : `No option called ${w}`, { kind: 'pattern-word', word: w })
						if (lone) k++
						continue
					}
					const key = kv[1].toLowerCase()
					if (PATTERN_OPTIONS.includes(key)) cur.opts[key] = timing(ln, key, kv[2])
					else err(ln, `No option called ${kv[1]}`, { kind: 'pattern-opt', word: kv[1] })
				}
				song.patterns[name] = cur
				if (!song.patternOrder.includes(name)) song.patternOrder.push(name)
				break
			}
			case 'mute':
				if (!cur) err(ln, 'No part above', { kind: 'outside' })
				else words.slice(1).forEach((w) => cur.mute.add(w))
				break
			case 'play':
			case 'order':
			case 'loop': {
				cur = null
				const list = kw === 'play' ? song.play : song.loop
				for (const w of words.slice(1)) {
					const m = /^([A-Za-z_]\w*?)([+-]\d+)?(?:\*(\d+))?$/.exec(w)
					if (!m) {
						err(ln, 'Like A, A*2 or A+5', { kind: 'refs', word: w })
						continue
					}
					list.push({ name: m[1], trans: m[2] ? parseInt(m[2], 10) : 0, times: m[3] ? Math.min(64, parseInt(m[3], 10)) : 1, ln })
				}
				break
			}
			default:
				// Inside a part, a word on its own is most likely a voice.
				if (kw.startsWith('tempo=')) err(ln, 'Write tempo 120 or tempo 120>90 without the =', { kind: 'value', word: words[0] })
				else if (!cur) err(ln, `No setting called ${words[0]}`, { kind: 'line', word: words[0] })
				else if (song.voiceMap[words[0]]) err(ln, 'Missing |', { kind: 'bars', word: words[0] })
				else err(ln, `No voice called ${words[0]}`, { kind: 'line', word: words[0], music: true })
		}
	})

	function parseVoice(w, ln) {
		const [name, inst] = w
		if (!name || !inst) {
			err(ln, name ? 'No sound' : 'Needs a name and a sound', { kind: 'voice-line', word: name ?? 'voice' })
			return
		}
		if (!/^[A-Za-z_]\w*$/.test(name)) {
			err(ln, 'Names use letters, digits and _', { kind: 'name', word: name })
			return
		}
		const instL = inst.toLowerCase()
		const isDrum = DRUMS.includes(instL)
		if (!isDrum && !MELODIC.includes(instL)) {
			err(ln, `No sound called ${inst}`, { kind: 'inst', word: inst })
			return
		}
		const v = { name, inst: instL, drum: isDrum, ...DEFAULTS, center: LOW.has(instL) ? 38 : 62, ln }
		let oct = 0
		for (let i = 2; i < w.length; i++) {
			const opt = w[i]
			const kv = /^(\w+)=(.+)$/.exec(opt)
			if (!kv) {
				// vol 0.8 or vol:0.8: one slip, not two.
				const bare = /^(\w+)\W?/.exec(opt)?.[1].toLowerCase()
				const known = OPTIONS.includes(bare) || bare === 'part'
				err(ln, known ? 'Missing =' : `No option called ${opt}`, { kind: 'opt-form', word: opt })
				if (known && opt === bare && w[i + 1]) i++
				continue
			}
			// part= is what tones= was called.
			const k = kv[1].toLowerCase() === 'part' ? 'tones' : kv[1].toLowerCase(),
				val = kv[2]
			if (!Object.hasOwn(VOICE_OPTIONS, k)) {
				err(ln, `No option called ${kv[1]}`, { kind: 'opt', word: kv[1] })
				continue
			}
			const option = VOICE_OPTIONS[k]
			const { only, choices, range, initial } = option
			if (only && !option.legacy && !only.includes(instL)) {
				const who = only.length === 1 ? `${only[0]} takes` : `${only.slice(0, -1).join(', ')} and ${only.at(-1)} take`
				err(ln, `${option.hint}: only ${who} it`, { kind: 'opt', word: k })
			} else if (choices) {
				const word = val.toLowerCase()
				if (Object.hasOwn(choices, word)) v[k] = word === option.usual ? initial : word
				else {
					const values = Object.keys(choices)
						.join(', ')
						.replace(/, (\w+)$/, ' or $1')
					err(ln, `${k} takes ${values}`, { kind: k === 'tones' ? 'tones' : 'value', word: val })
				}
			} else if (k === 'center') {
				const m = noteToMidi(val)
				if (m == null) err(ln, noteMsg(val), { kind: 'center', word: val })
				else v.center = m
			} else {
				const span = range.join(' to ')
				let what = span + (option.detail ?? '')
				let fallback = option.fallback ?? initial ?? Number(option.start)
				if (k === 'vol' && /[<>]/.test(val)) what = `one volume from ${span}. For a fade, use separate voices at different volumes`
				if (k === 'pan' && /[<>]/.test(val)) what = `one position from ${span}. For movement, use separate voices at different positions`
				if (k === 'oct') what = `whole octaves from ${span}. For smaller shifts use trans= in semitones`
				if (k === 'spot') {
					fallback = instL === 'upright' ? 0.4 : 0.33
					what = span + (instL === 'upright' ? ', by the bridge to up over the fingerboard' : ', the centre of the head to its rim')
				}
				const value = inRange(ln, k, val, ...range, fallback, what)
				if (k === 'oct') oct = value
				else v[k] = value
			}
		}
		v.trans += 12 * oct
		if (name === 'chords') err(ln, 'chords is the chord row', { kind: 'twice', word: name })
		else if (song.voiceMap[name]) err(ln, `${name} is already a voice`, { kind: 'twice', word: name })
		else {
			song.voiceMap[name] = v
			song.voices.push(v)
		}
	}

	// Pump follows the song's kick, so there has to be one, and it can't pump itself.
	const kicked = song.voices.some((v) => v.inst === 'kick')
	for (const v of song.voices)
		if (v.pump && (v.inst === 'kick' || !kicked))
			err(v.ln, v.inst === 'kick' ? 'A kick cannot pump itself' : 'pump needs a voice that plays kick', { kind: 'pump', word: 'pump' })

	return { song, errors }
}

/* ------------------------------------------------------- pattern bodies */
function parseMelodicBars(bars, barSteps, voice, ctx) {
	const events = []
	// Dashes before the pattern's first note hold the one the pattern before ended on: its length here, and
	// any marks on it. It has no strength of its own, so `vel` is null until compile() joins the two.
	const carry = { step: 0, len: 0, vel: null }
	let last = carry
	const out = []
	bars.forEach((barSrc, bi) => {
		const start = bi * barSteps
		const err = (msg, about) => ctx.err(msg, { bar: bi, ...about })
		const trimmed = barSrc.trim()
		if (bi === 0) ctx.orphan = () => noHold((FOLLOW_BAR.test(trimmed) ? /^-+/ : /^\S+/).exec(trimmed)[0])
		const noHold = (word) => err('No note to hold. Strike one, or rest with dots', { kind: 'hold', word })
		if (trimmed === '%') {
			const prev = events.filter((e) => e.step >= start - barSteps && e.step < start)
			if (bi === 0) err('No bar to repeat', { kind: 'repeat', word: '%' })
			prev.forEach((e) =>
				events.push(Object.assign({}, e, { step: e.step + barSteps, ...(e.spans ? { spans: e.spans.map((s) => ({ ...s })) } : {}) })),
			)
			last = events.length ? events[events.length - 1] : null
			return
		}
		if (trimmed === '_') {
			last = null
			return
		}
		if (trimmed === '=') {
			if (last && last.step + last.len === start) {
				if (last.spans) last.spans.push({ off: last.len, len: barSteps, shape: '', vib: null, flutter: false, vel: last.spans.at(-1).vel })
				last.len += barSteps
			} else noHold('=')
			return
		}
		if (FOLLOW_BAR.test(trimmed)) {
			if (!ctx.chords) err('No chords to follow', { kind: 'nochords' })
			let k = 0
			for (const [hit] of trimmed.matchAll(HIT_STEP)) {
				const ch = hit[0]
				if (ch === '-') {
					if (last && last.step + last.len === start + k) last.len++
					else if (k === 0) noHold(trimmed.match(/^-+/)[0])
				} else if (ch === '.') last = null
				else events.push((last = { step: start + k, len: 1, vel: hitVelocity(hit), follow: true }))
				k++
			}
			if (k !== barSteps) {
				err(`${steps(k)}, needs ${barSteps}`, { kind: 'steps', used: k, need: barSteps })
				for (const e of events) if (e.step >= start + barSteps) e.len = 0
				if (last && last.step + last.len > start + barSteps) last.len = Math.max(1, start + barSteps - last.step)
			}
			return
		}
		let pos = start
		const tokens = trimmed.split(/\s+/).flatMap((tok) => placeMarks(tok, voice.inst, err))
		const counts = []
		let markedHold = false
		for (const tok of tokens) {
			const before = pos
			let m
			if ((m = T_HOLD.exec(tok))) {
				if (m[1] || m[3]) markedHold = true
				const marks = parseMarks(m[1] + m[3], err, voice.inst, tok, true)
				const len = m[2].length
				if (last && last.step + last.len === pos) {
					if (last.follow && (voice.inst === 'flute' ? marks.dyn || marks.hasBreath : marks.shape && SHAPED.has(voice.inst)))
						err('To shape a held chord, write it out as notes instead of x steps', { kind: 'mark', word: tok })
					const off = last.len
					const prevVel = last.spans ? last.spans.at(-1).vel : last.vel
					const vel = marks.dyn ? velFrom(marks.dyn) : prevVel
					if (marks.hasBreath || marks.dyn || last.spans) {
						if (!last.spans) last.spans = [{ off: 0, len: off, shape: '', vib: null, flutter: false, vel: last.vel }]
						last.spans.push({ off, len, shape: marks.shape, vib: marks.vib, flutter: marks.flutter, vel })
					}
					last.len += len
				} else noHold(tok)
				pos += len
			} else if ((m = T_REST.exec(tok))) {
				pos += m[1].length + m[2].length
				last = null
			} else if ((m = T_NOTE.exec(tok))) {
				const head = m[2]
				let notes
				if (head[0] === '[') {
					notes = grip(head.slice(1, -1), voice) ?? chordToMidis(head.slice(1, -1), voice.center)
					if (!notes) {
						err(`No chord called ${head.slice(1, -1)}`, { kind: 'chord', word: head })
						notes = []
					}
				} else {
					notes = head.split('+').map(noteToMidi)
				}
				const marks = parseMarks(m[3] + m[5], err, voice.inst, tok, false)
				if (marks.stroke && notes.length) {
					const c = head[0] === '[' && parseChord(head.slice(1, -1))
					if (c) notes = handGrip(c)
					notes = [...new Set(notes)].sort((x, y) => x - y)
					if (marks.stroke === 'picado' && notes.length > 1)
						err(':picado is one note at a time. Use :down, :up or :thumb for a chord', { kind: 'mark', word: tok })
					else if (!stringsFor(notes)) err('No hand can hold that on six strings, E2 to B5', { kind: 'mark', word: tok })
				}
				const len = 1 + m[4].length
				const vel = velFrom(marks.dyn)
				const previous = last
				last = {
					step: pos,
					len,
					notes,
					vel,
					glide: m[1] === '~',
					palm: marks.palm,
					scoop: marks.scoop,
					stroke: marks.stroke,
					mute: marks.mute,
					half: marks.half,
					scrape: marks.scrape,
					gate: marks.gate,
				}
				if (last.glide && last.scoop) err('~ and :scoop both slide into the note. Keep one', { kind: 'mark', word: tok })
				// After a stroke, ~ is the left hand's: the string rings on at the new length.
				if (last.glide && !marks.stroke && previous?.struck) {
					const { struck, then } = previous
					const about = { kind: 'mark', word: tok }
					last.struck = struck
					last.then = [...then, notes[0]]
					last.ligado = true
					if (notes.length > 1) err('~ after a stroke is one finger of the left hand, so one note', about)
					else if (previous.mute) err('A string under :mute has nothing left to slur. Take :mute off the stroke', about)
					else if (notes.length && !ligadoString(struck, last.then))
						err('No finger can slur to that note on the same string. Strike it, or stay within five frets', about)
				} else if (marks.stroke && notes.length && voice.inst === 'guitar') Object.assign(last, { struck: notes, then: [] })
				if (marks.hasBreath) last.spans = [{ off: 0, len, shape: marks.shape, vib: marks.vib, flutter: marks.flutter, vel }]
				if (notes.length) events.push(last)
				pos += len
			} else if (tok === '%' || tok === '_' || tok === '=') {
				err(`${tok} needs a bar of its own`, { kind: 'alone', word: tok })
			} else if (FOLLOW_BAR.test(tok)) {
				err('x steps need a bar of their own', { kind: 'alone', word: tok })
			} else {
				err(noteMsg(tok), { kind: 'note', word: tok })
			}
			counts.push(pos - before)
		}
		const used = pos - start
		if (used !== barSteps) {
			// A hold like ---> takes three steps. Show the actual counts, not a guess about which token to change.
			let msg = `${steps(used)}, needs ${barSteps}`
			if (markedHold) msg += ': ' + tokens.map((tok, i) => `${tok} = ${counts[i]}`).join(', ')
			err(msg, { kind: 'steps', used, need: barSteps, markedHold })
			// clip anything spilling into the next bar so later bars stay aligned
			for (const e of events) if (e.step >= start + barSteps) e.len = 0
			if (last && last.step + last.len > start + barSteps && used > barSteps) {
				last.len = Math.max(1, start + barSteps - last.step)
				if (last.spans)
					last.spans = last.spans.filter((s) => s.off < last.len).map((s) => ({ ...s, len: Math.min(s.len, last.len - s.off) }))
			}
		}
	})
	for (const e of events) if (e.len > 0) out.push(...(e.follow ? follow(e, voice, ctx) : [e]))
	if (carry.len) ctx.carry = { len: carry.len, spans: carry.spans, orphan: ctx.orphan }
	return out
}

// A hit on an x step, as the notes of the chord row's chord: struck again
// where the chord changes while it's held, silent where there is none.
function follow(e, voice, ctx) {
	const at = ctx.chords
	if (!at) return []
	const out = []
	for (let s = e.step; s < e.step + e.len; s++) {
		const sym = at[Math.min(s, at.length - 1)]
		const held = out.at(-1)
		if (held && held.sym === sym && held.step + held.len === s) held.len++
		else if (sym) out.push({ step: s, len: 1, vel: e.vel, sym, notes: chordTones(sym, voice, ctx.played, s === e.step) })
	}
	return out
}

// The notes of chord `sym` that `voice` plays, moving as little as it can
// from what it played before (`played`, kept per voice).
function chordTones(sym, voice, played, struck) {
	const c = parseChord(sym)
	const before = played[voice.name]
	const rootless = voice.tones === 'rootless' && c.ivs.length > 2 ? { root: c.root, ivs: c.ivs.filter((iv) => iv % 12), bass: null } : c
	const notes = before?.sym === sym ? before.notes : (grip(sym, voice) ?? voicing(rootless, voice.center, before?.notes))
	const up = before?.sym === sym && struck ? (before.up + 1) % notes.length : 0
	played[voice.name] = { sym, notes, up }
	if (voice.tones === 'root') return [placeNear(c.bass ?? c.root, voice.center - 7)]
	if (voice.tones === 'top') return [notes.at(-1)]
	if (voice.tones === 'up') return [notes[up]]
	return notes
}

// The chord row: which chord sounds on each step, null where none does.
// Chords in a bar share it evenly; - holds the one before a share longer,
// . is a share with none. The last chord rings on to the pattern's end.
function parseChordBars(bars, barSteps, ctx) {
	const at = []
	bars.forEach((barSrc, bi) => {
		const err = (msg, about) => ctx.err(msg, { bar: bi, ...about })
		const toks = barSrc.trim().split(/\s+/)
		const start = bi * barSteps
		if (toks.length === 1 && toks[0] === '%') {
			if (bi === 0) err('No bar to repeat', { kind: 'repeat', word: '%' })
			for (let k = 0; k < barSteps; k++) at.push(at[start - barSteps + k] ?? null)
			return
		}
		if (toks.length === 1 && toks[0] === '_') {
			for (let k = 0; k < barSteps; k++) at.push(null)
			return
		}
		let sym = null
		toks.forEach((tok, i) => {
			if (tok === '.') sym = null
			else if (tok !== '-') {
				sym = parseChord(tok) ? tok : null
				if (!sym) err(`No chord called ${tok}`, { kind: 'chord', word: tok, row: true })
			}
			const to = start + Math.round(((i + 1) * barSteps) / toks.length)
			while (at.length < to) at.push(sym)
		})
	})
	return at
}

// A hi-hat voice is one pair. Its usual x, X, o strikes are closed on hat and open on ohat.
// Dashes after a hit make it last: a brush sweeps, a roof gets a shower.
export const HELD_DRUMS = new Set(['brush', 'roof'])

export const HAT_MARKS = { O: 'open', c: 'closed', p: 'foot' }

// The ride's bow and bell share one ringing plate and the same three strengths.
export const RIDE_MARKS = { b: HIT.x, B: HIT.X, O: HIT.o }

function parseDrumBars(bars, barSteps, voice, ctx) {
	const ride = voice.inst === 'ride'
	const pair = voice.inst === 'hat' || voice.inst === 'ohat'
	const events = []
	bars.forEach((barSrc, bi) => {
		const start = bi * barSteps
		const err = (msg, about) => ctx.err(msg, { bar: bi, ...about })
		const s = barSrc.trim()
		if (s === '%') {
			if (bi === 0) err('No bar to repeat', { kind: 'repeat', word: '%' })
			events.filter((e) => e.step >= start - barSteps && e.step < start).forEach((e) => events.push({ ...e, step: e.step + barSteps }))
			return
		}
		if (s === '_') return
		let k = 0
		for (const [hit] of s.matchAll(HIT_STEP)) {
			const ch = hit[0]
			if (k < barSteps) {
				if (HIT[ch]) events.push({ step: start + k, len: 1, vel: hitVelocity(hit) })
				else if (ch === '-' && HELD_DRUMS.has(voice.inst)) {
					// Removing a stroke on the pad leaves its dashes silent.
					const stroke = events.at(-1)
					if (stroke && stroke.step + stroke.len === start + k) stroke.len++
				} else if (pair && HAT_MARKS[ch]) events.push({ step: start + k, len: 1, vel: HIT.x, hat: HAT_MARKS[ch] })
				else if (ride && RIDE_MARKS[ch]) events.push({ step: start + k, len: 1, vel: RIDE_MARKS[ch], ride: 'bell' })
				else if (ch !== '.' && ch !== '-')
					err(pair ? 'Hat steps are x X o O c p .' : ride ? 'Ride steps are x X o b B O .' : 'Steps are x X o .', { kind: 'hit', word: ch })
			}
			k++
		}
		if (k !== barSteps) err(`${steps(k)}, needs ${barSteps}`, { kind: 'steps', used: k, need: barSteps })
	})
	return events
}

/* ---------------------------------------------------------------- excerpt */
// The notes starting in [a, b) of `entries`, [event, its time] pairs in order,
// as copies timed from `a` and cut off at `b`. The copies of a slur make a
// slur of their own, so it sounds on one breath and ends inside the window.
function excerpt(entries, a, b) {
	const runs = new Map()
	return entries
		.filter(([, t]) => t >= a && t < b)
		.map(([e, t]) => {
			const d = Math.min(e.d, b - t)
			const copy = { ...e, t: t - a, d }
			// A ligado goes on past its first note, and one cut into has begun before it.
			const rings = e.slur ? b - t : d
			if (e.hand) copy.hand = e.hand.map((h) => ({ ...h, d: Math.max(0.02, Math.min(h.d, rings - h.at + (h.hand.skip ?? 0))) }))
			if (e.breath) copy.breath = e.breath.filter((s) => s.at < d).map((s) => ({ ...s, d: Math.min(s.d, d - s.at) }))
			if (e.slur) {
				if (!runs.has(e.slur.run)) runs.set(e.slur.run, [])
				const run = runs.get(e.slur.run)
				// an ordinary property, so it survives being copied again to play
				copy.slur = { run, i: run.push(copy) - 1 }
			}
			return copy
		})
}

/* ------------------------------------------------------------------ loose */
// What falls instead of being played, and how many beats either side of its step it can land when it's fully loose.
const FALLING = { roof: 1.2, drip: 0.8 }

// Where a drop lands. `loose` is [from, to] over the pattern, which starts at `start` and lasts `dur`: a loose drop misses
// its step and its place on the roof, and a loose bough comes down as separate drops. The same score always lands the same.
function land(ev, voice, loose, start, dur, pattern, where) {
	const tempo = tempoAt(pattern, ev.t - start)
	const r = dice([...where].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261))
	const roof = voice.inst === 'roof'
	const x = (ev.t - start) / dur
	const now = loose ? loose[0] + (loose[1] - loose[0]) * x * x * (3 - 2 * x) : 0
	const take = () => Math.floor(r() * 1000)
	if (ev.rain) return [ev]
	// Off either end of the pattern, it lands as far inside.
	const late = (beats) => {
		const t = Math.abs(ev.t - start + (now * beats * near(r) * 60) / tempo)
		return start + (t < dur ? t : Math.max(0, 2 * dur - t - 0.001))
	}
	if (roof && ev.vel > 0.95) {
		if (now < 0.01) return [{ ...ev, lands: { kind: 'bough', take: take() } }]
		return Array.from({ length: HANDS }, () => ({ ...ev, t: late(FALLING.roof), lands: { kind: 'hand', take: take() } }))
	}
	if (now) ev.t = late(FALLING[voice.inst])
	if (roof) ev.lands = r() < now ? { kind: 'stray', take: take() } : { kind: 'drop', take: 2 * Math.floor(r() * 2) + (ev.st % 2) }
	return [ev]
}

/* ---------------------------------------------------------------- compile */
// With `only`, the song loops that one pattern.
function compile(text, only) {
	const { song, errors } = parse(text)
	const err = (ln, msg, about) => errors.push({ line: ln, msg, ...about })

	const resolved = {}
	function resolve(name, stack) {
		if (resolved[name]) return resolved[name]
		const p = song.patterns[name]
		if (!p) return null
		let raw = {},
			opts = {},
			order = [],
			chords = [],
			mute = new Set()
		if (p.from) {
			if (stack.includes(p.from)) {
				err(p.ln, `${name} builds on itself`, { kind: 'self', word: p.from })
			} else {
				const base = resolve(p.from, stack.concat(name))
				if (!base) err(p.ln, `No part called ${p.from}`, { kind: 'nopattern', word: p.from, from: true })
				else {
					raw = Object.assign({}, base.raw)
					opts = Object.assign({}, base.opts)
					order = base.order.slice()
					chords = base.chords
					mute = new Set(base.mute)
				}
			}
		}
		for (const v of p.voiceOrder) {
			raw[v] = patch(p.raw[v], raw[v])
			mute.delete(v)
			if (!order.includes(v)) order.push(v)
		}
		if (p.chords.length) chords = patch(p.chords, chords)
		p.mute.forEach((v) => mute.add(v))
		Object.assign(opts, p.opts)
		return (resolved[name] = { name, ln: p.ln, raw, opts, order, chords, mute })
	}

	// A line written voice@N | … | replaces bars from N on and keeps the rest,
	// from this pattern's plain lines if it has any, else from the base pattern.
	function patch(lines, inherited) {
		const whole = lines.filter((l) => !l.at)
		const patches = lines.filter((l) => l.at)
		if (!patches.length) return lines
		const base = whole.length ? whole : inherited || []
		const bars = base.flatMap((l) => l.bars.map((b, k) => ({ bars: [b], ln: l.ln, k: (l.k ?? 0) + k })))
		for (const l of patches)
			l.bars.forEach((b, k) => {
				for (let i = bars.length; i < l.at - 1 + k; i++) bars.push({ bars: ['_'], ln: l.ln, k: -1 })
				bars[l.at - 1 + k] = { bars: [b], ln: l.ln, k }
			})
		return bars
	}

	const compiled = {}
	const reported = new Set()
	function compilePattern(name) {
		if (compiled[name]) return compiled[name]
		const r = resolve(name, [])
		if (!r) return null
		const tempo = r.opts.tempo || song.tempo
		const beats = r.opts.beats || song.beats
		const steps = r.opts.steps || song.steps
		const swing = r.opts.swing != null ? r.opts.swing : song.swing
		const barSteps = beats * steps
		const perVoice = {}
		// The voices that open on dashes, holding what the pattern before ended on.
		const carries = {}
		// Where each voice's bars are written: the line, and which bar on it.
		const where = {}
		let nBars = 0
		// Each bar's error goes on the line that holds the bar.
		const placed = (name, lines) => ({
			err: (m, about) => {
				const w = where[name][about.bar]
				// Report an inherited mistake once, unless a different meter changes the count.
				if (w && ['steps', 'hold', 'mark'].includes(about.kind)) {
					const key = `${w.ln}:${w.k}:${about.kind}:${about.need ?? about.word}:${m}`
					if (reported.has(key)) return
					reported.add(key)
				}
				err(w ? w.ln : lines[0].ln, m, { ...about, bar: w?.k })
			},
		})
		let chords = null
		if (r.chords.length) {
			const bars = r.chords.flatMap((l) => l.bars)
			where.chords = r.chords.flatMap((l) => l.bars.map((_, k) => ({ ln: l.ln, k: (l.k ?? 0) + k })))
			chords = parseChordBars(bars, barSteps, placed('chords', r.chords))
			nBars = bars.length
		}
		const played = {}
		const feet = {}
		for (const vName of r.order) {
			if (r.mute.has(vName)) continue
			// clav.wah is the foot on that voice's pedal.
			const [owner, lane] = vName.split('.')
			const voice = song.voiceMap[owner]
			const lines = r.raw[vName]
			if (!voice) {
				err(lines[0].ln, `No voice called ${owner}`, { kind: 'novoice', word: owner })
				continue
			}
			if (lane && lane !== 'wah') {
				err(lines[0].ln, `Only .wah has a line of its own, like ${owner}.wah`, { kind: 'lane', word: vName })
				continue
			}
			const bars = [].concat(...lines.map((l) => l.bars))
			where[vName] = lines.flatMap((l) => l.bars.map((_, k) => ({ ln: l.ln, k: (l.k ?? 0) + k })))
			if (lane) {
				feet[owner] = parseFoot(bars, barSteps, placed(vName, lines).err)
				nBars = Math.max(nBars, bars.length)
				continue
			}
			const ctx = { ...placed(vName, lines), chords, played }
			perVoice[vName] = voice.drum ? parseDrumBars(bars, barSteps, voice, ctx) : parseMelodicBars(bars, barSteps, voice, ctx)
			if (ctx.carry) carries[vName] = ctx.carry
			nBars = Math.max(nBars, bars.length)
		}
		if (!nBars) err(r.ln, 'Empty part', { kind: 'empty', word: name })
		const row = []
		if (chords)
			for (let k = 0; k < Math.max(1, nBars) * barSteps; k++) {
				const sym = chords[Math.min(k, chords.length - 1)]
				const held = row.at(-1)
				if (held && held.sym === sym && held.step + held.len === k) held.len++
				else if (sym) row.push({ step: k, len: 1, sym })
			}
		return (compiled[name] = {
			name,
			...tempoMap(tempo, Math.max(1, nBars) * beats),
			beats,
			steps,
			swing,
			loose: r.opts.loose,
			barSteps,
			bars: Math.max(1, nBars),
			perVoice,
			carries,
			feet,
			where,
			chords: row,
			ln: r.ln,
		})
	}

	const voices = song.voices
	const vIndex = {}
	voices.forEach((v, i) => {
		vIndex[v.name] = i
	})
	const lastMidi = {}
	const pumped = song.voices.some((v) => v.pump)

	// When each step of pattern `p` starts, in seconds from the pattern's own start.
	const clockOf = (p) => {
		const sw = p.steps % 2 === 0 ? p.swing : 0
		return (s) => stepTime(p, s + (s % 2 === 1 ? sw : 0))
	}

	// Which patterns' opening dashes have found a note to hold.
	const met = new Set()
	// Holds `ringing` ({ ev, held }, a note that sounds to the end of its pattern) on through the dashes that open `p`, in
	// `p`'s own time. True when it's still ringing at the end of `p`.
	function runOn(ringing, p, vName) {
		const carry = p.carries[vName]
		met.add(carry)
		const { ev } = ringing
		const voice = song.voiceMap[vName]
		const timeOf = clockOf(p)
		let spans = carry.spans ?? [{ off: 0, len: carry.len, shape: '', vib: null, flutter: false, vel: null }]
		if (SHAPED.has(voice.inst) && (carry.spans || ev.breath)) {
			if (!ev.breath) {
				// The first span is the plain dashes before any mark, so the unmarked note simply runs on through them.
				ev.breath = [{ at: 0, d: ringing.held + timeOf(spans[0].len), shape: '', vib: null, flutter: false, vel: 1 }]
				spans = spans.slice(1)
			}
			for (const { off, len, vel, ...marks } of spans) {
				if (!len) continue
				const at = timeOf(off)
				ev.breath.push({
					at: ringing.held + at,
					d: timeOf(off + len) - at,
					...marks,
					vel: vel == null ? ev.breath.at(-1).vel : vel / ev.vel,
				})
			}
		}
		ringing.held += timeOf(carry.len)
		ev.d = Math.max(0.02, ringing.held * voice.gate)
		// Joined in the middle, this note is heard from there; see ringingAt in player.js.
		ev.carried = true
		return carry.len === p.bars * p.barSteps
	}

	const byTime = (a, b) => a.t - b.t || a.v - b.v
	function timeline(refs) {
		const events = [],
			sections = [],
			patterns = []
		let t = 0
		// The notes sounding where the pattern before ends, by voice name.
		let ringing = {}
		// Where each pedal goes, by voice: { t, end, from, to, back }.
		const moves = voices.map(() => [])
		for (const ref of refs) {
			const p = compilePattern(ref.name)
			if (!p) {
				err(ref.ln, `No part called ${ref.name}`, { kind: 'nopattern', word: ref.name })
				continue
			}
			const timeOf = clockOf(p)
			const total = p.bars * p.barSteps
			const dur = stepTime(p, total)
			for (let rep = 0; rep < ref.times; rep++) {
				const sIdx = sections.length
				sections.push({
					name: ref.name,
					trans: ref.trans,
					start: t,
					dur,
					bars: p.bars,
					...(p.bend ? { bend: p.bend } : { barDur: stepTime(p, p.barSteps) }),
					tempo: p.tempo,
					beats: p.beats,
					steps: p.steps,
					where: p.where,
					// The chord row: each chord's step in the pattern, its length and name.
					chords: p.chords,
					ln: p.ln,
				})
				patterns.push(p)
				for (const vName in p.feet) {
					const mine = moves[vIndex[vName]]
					const late = (song.voiceMap[vName].offset ?? 0) / 1000
					for (const { step, len, more, ...move } of p.feet[vName]) {
						const from = t + timeOf(step) + late
						const end = t + timeOf(step + len) + late
						if (!more) mine.push({ ...move, t: from, end })
						// Dashes take a move on, over a bar line or into the next part.
						else if (mine.length && Math.abs(mine.at(-1).end - from) < 1e-6) mine.at(-1).end = end
					}
				}
				const evs = []
				const before = ringing
				ringing = {}
				for (const vName in p.perVoice) {
					const voice = song.voiceMap[vName]
					const vi = vIndex[vName]
					// a glide slides from this voice's previous note
					let prev = lastMidi[vi]
					// the last written note of a flute or a flamenco hand, and the run of notes on one breath or one string
					let held = null
					let run = null
					if (before[vName] && p.carries[vName]) {
						if (runOn(before[vName], p, vName)) ringing[vName] = before[vName]
						else if (voice.inst === 'flute') {
							held = { ev: before[vName].ev, end: p.carries[vName].len }
							run = held.ev.slur?.run ?? null
						}
					}
					for (const e of p.perVoice[vName]) {
						if (e.step >= total) continue
						const t0 = timeOf(e.step)
						const d = timeOf(Math.min(total, e.step + e.len)) - t0
						// b and st: the bar in the pattern, and the step in it
						const ev = { t: t + t0, d, v: vi, vel: e.vel, s: sIdx, b: Math.floor(e.step / p.barSteps), st: e.step % p.barSteps }
						if (e.hat) ev.hat = e.hat
						if (e.ride) ev.ride = e.ride
						if (voice.inst === 'brush' && e.len > 1) {
							ev.sweep = true
							ev.d = d * voice.gate
						}
						if (voice.inst === 'roof' && e.len > 1) ev.rain = true
						if (voice.echo) ev.sd = p.bend ? (stepTime(p, e.step + voice.echo) - stepTime(p, e.step)) / voice.echo : 60 / p.tempo / p.steps
						// a kick tells the voices that pump how long a beat is
						if (pumped && voice.inst === 'kick') ev.bt = p.bend ? stepTime(p, e.step + p.steps) - stepTime(p, e.step) : 60 / p.tempo
						if (!voice.drum) {
							ev.m = e.notes.map((n) => n + voice.trans + ref.trans)
							ev.d = Math.max(0.02, d * (e.gate ?? voice.gate))
							if (e.gate != null) ev.gated = true
							// Joining halfway through a bend should pick up a held note, too.
							if (p.bend && e.len > 1) ev.carried = true
							if (e.glide && prev != null) ev.g = prev
							if (e.palm) ev.palm = true
							if (e.scoop) ev.scoop = true
							if (e.stroke) ev.stroke = e.stroke
							if (e.mute) ev.mute = true
							if (e.half) ev.half = true
							if (e.scrape) ev.scrape = true
							prev = ev.m[ev.m.length - 1]
							if (e.step + e.len >= total) ringing[vName] = { ev, held: d }
							// Breath marks on winds, or one continuous bow stroke on cello.
							if (e.spans && SHAPED.has(voice.inst)) {
								const segs = []
								for (const sp of e.spans) {
									if (e.step + sp.off >= total) break
									const s0 = timeOf(e.step + sp.off) - t0
									const s1 = timeOf(Math.min(total, e.step + sp.off + sp.len)) - t0
									const sd = s1 - s0
									if (sd <= 0.001) continue
									segs.push({ at: s0, d: sd, shape: sp.shape, vib: sp.vib, flutter: sp.flutter, vel: sp.vel / e.vel })
								}
								if (segs.length) ev.breath = segs
							}
							if (voice.inst === 'flute' || e.stroke || e.ligado) {
								// a ~ note touching the one before is slurred to it, on one breath or one string
								const slurred = (e.ligado || (e.glide && !e.stroke && ev.m.length === 1 && held?.ev.m.length === 1)) && held?.end === e.step
								if (!slurred) run = null
								else {
									if (!run) slur(held.ev, (run = []))
									slur(ev, run)
								}
								held = { ev, end: e.step + e.len }
							}
						}
						if (FALLING[voice.inst]) evs.push(...land(ev, voice, p.loose, t, dur, p, `${sIdx} ${vi} ${e.step}`))
						else evs.push(ev)
					}
				}
				evs.sort(byTime)
				for (const ev of evs) {
					if (ev.m) lastMidi[ev.v] = ev.m[ev.m.length - 1]
					events.push(ev)
				}
				t += dur
			}
		}
		// Shift the whole voice in seconds, after swing, tempo bends and loose
		// landings. Attacks can overtake a neighbour across a pattern boundary.
		if (voices.some((v) => v.offset)) {
			for (const ev of events) {
				const ms = voices[ev.v].offset
				if (ms) ev.t += ms / 1000
			}
			events.sort(byTime)
		}
		return { events, sections, dur: t, patterns, ringing, moves }
	}

	function hands({ events, sections }) {
		// A string rings until a finger comes back to it, across patterns too.
		voices.forEach((v, i) => {
			if (!STRUMMED.has(v.inst)) return
			const mine = events.filter((e) => e.v === i)
			if (mine.some((e) => e.stroke)) playHands(mine, (e) => v.trans + sections[e.s].trans, v.action === 'low', v.inst === 'cleanguitar')
			// A knock on a guitar set up low shakes what is ringing on it. On any other the golpe stays as it was.
			if (v.action === 'low')
				shakeStrings(
					events.filter((e) => voices[e.v].inst === 'golpe'),
					mine,
				)
		})
	}

	// Not enumerable: a plain copy of one event plays that note alone.
	function slur(ev, run) {
		Object.defineProperty(ev, 'slur', { value: { run, i: run.push(ev) - 1 } })
	}

	let playRefs = song.play,
		loopRefs = song.loop
	if (!playRefs.length && !loopRefs.length) {
		loopRefs = song.patternOrder.map((n) => ({ name: n, trans: 0, times: 1, ln: song.patterns[n].ln }))
	}
	if (only && song.patterns[only]) {
		playRefs = []
		loopRefs = [{ name: only, trans: 0, times: 1, ln: song.patterns[only].ln }]
	}
	const { patterns: _, ringing: introEnd, moves: introMoves, ...intro } = timeline(playRefs)
	const { patterns, ringing: loopEnd, moves: loopMoves, ...loop } = timeline(loopRefs)
	// Round to the start of the loop, from the intro and from the loop's own end: once round at most.
	for (const end of [introEnd, loopEnd])
		for (const vName in end) for (const p of patterns) if (!p.carries[vName] || !runOn(end[vName], p, vName)) break
	voices.forEach((v, i) => {
		const written = Object.values(song.patterns).some((p) => p.raw[`${v.name}.wah`])
		// A foot line or touch= is a pedal too, with the heel down.
		if (written || v.touch) v.wah ??= 0
		if (!introMoves[i].length && !loopMoves[i].length) return
		const mine = ({ events, dur }, moves) => ({ events: events.filter((e) => e.v === i), moves: moves[i], dur })
		pace(mine(intro, introMoves), mine(loop, loopMoves), v.wah)
	})
	hands(intro)
	hands(loop)
	// Opening dashes are silent wherever the pattern before ends on a rest, so a section can be moved without breaking the
	// score. Dashes that no pattern in the song could ever hold a note through are a mistake.
	const orphans = Object.values(compiled).flatMap((p) => Object.entries(p.carries).filter(([, carry]) => !met.has(carry)))
	// A pattern that's a step short can look as if it ends on a rest, so this waits until the rest is right.
	if (orphans.length && !only && !errors.length) {
		// Unplayed patterns count too, without reporting what's wrong in them.
		const held = new Set()
		for (const name of song.patternOrder) {
			const p = compilePattern(name)
			for (const vName in p?.perVoice)
				if (!song.voiceMap[vName].drum && p.perVoice[vName].some((e) => e.step + e.len >= p.bars * p.barSteps)) held.add(vName)
		}
		errors.length = 0
		for (const [vName, carry] of orphans) if (!held.has(vName)) carry.orphan()
	}
	const empty = !intro.dur && !loop.dur
	if (empty && !errors.length) errors.push({ line: 1, msg: 'Nothing to play yet', kind: 'nothing' })

	errors.sort((a, b) => a.line - b.line)
	return {
		title: song.title,
		composer: song.composer,
		about: song.about,
		street: song.street,
		at: song.at,
		game: song.game,
		tags: song.tags,
		// Nothing to play yet: a new song, before its first pattern.
		empty,
		tempo: Array.isArray(song.tempo) ? song.tempo[0] : song.tempo,
		beats: song.beats,
		steps: song.steps,
		reverb: song.reverb,
		key: song.key,
		voices,
		intro,
		loop,
		errors,
		patternCount: song.patternOrder.length,
	}
}

export {
	parse,
	compile,
	excerpt,
	noteToMidi,
	chordToMidis,
	parseChord,
	voicing,
	CHORD_RE,
	NOTE_TOKEN,
	HOLD_TOKEN,
	REST_TOKEN,
	MELODIC,
	DRUMS,
	LOW,
	CHORDS,
	TONES,
	OPTIONS,
	SETTINGS,
	PATTERN_OPTIONS,
	PART,
	ORDER,
}
