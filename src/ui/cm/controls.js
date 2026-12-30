// The live controls in the score, as text: the numbers you can drag, what a
// drag makes of one, and what the pointer is over. Every control writes text.
import { musicLine, HIT_STEP, SETTINGS, hitVelocity, PART } from '../../score.js'
import { VOICE_OPTIONS } from '../../instruments.js'
import { paint } from '../paint.js'
import { barAt } from '../link.js'
import { DRUM_STEPS, HINTS, chordNotes } from '../hints.js'

const NUMBER = '[+-]?\\d+(?:\\.\\d+)?'
const HEAD = new RegExp(`^(${SETTINGS.join('|')})(\\s+)(${NUMBER})\\s*$`, 'i')
// Settings that count whole things, from one.
const WHOLE = new Set(['beats', 'steps'])

// The numbers in `line` you can drag: a voice's or a part's options
// (vol=0.6, tempo=120) and the head's settings (tempo 100), each
// { start, end, name } in columns of the line.
export function numbersIn(line) {
	const hash = line.search(/(^|\s)#/)
	const body = hash < 0 ? line : line.slice(0, hash)
	if (new RegExp(`^\\s*(voice|${PART})\\s`, 'i').test(body))
		return [...body.matchAll(new RegExp(`(\\w+)=(${NUMBER})(?=\\s|$)`, 'g'))].map((m) => ({
			start: m.index + m[1].length + 1,
			end: m.index + m[0].length,
			name: m[1].toLowerCase(),
		}))
	const m = HEAD.exec(body)
	if (!m) return []
	const start = m[1].length + m[2].length
	return [{ start, end: start + m[3].length, name: m[1].toLowerCase() }]
}

// The steps a drag of `dx` right and `dy` down moves a number: right or up is
// more, a step every few pixels.
export const drift = (dx, dy) => Math.round((dx - dy) / 6)

// Number `value` (as written) of option `name`, moved `by` steps of its last
// digit, written with as many decimals.
export function scrub(value, by, name) {
	const places = value.split('.')[1]?.length ?? 0
	const min = VOICE_OPTIONS[name]?.range?.[0] < 0 ? -Infinity : WHOLE.has(name) ? 1 : 0
	let to = Math.max(min, Number(value) + by * 10 ** -places).toFixed(places)
	if (/^-0(\.0*)?$/.test(to)) to = to.slice(1)
	return to
}

// What's at column `col` of `line`, for the pointer: an instrument
// { start, voice, inst }, or something with a few words on it { start, tip },
// or a voice's name, both; or null. `names` are the song's voices, `drums` a
// Set of its drum voices, `insts` each voice's instrument and `muted` a Set of
// those switched off.
export function hintAt(line, col, names, drums, { insts = {}, muted = new Set() } = {}) {
	let start = 0
	let piece = null
	for (const p of paint(line, names)) {
		if (col < start + p[1].length) {
			piece = p
			break
		}
		start += p[1].length
	}
	if (!piece) return null
	const kind = piece[0]
	const voice = piece[2]
	if (kind === 'name' && voice && insts[voice])
		return { start, voice, inst: insts[voice], tip: `${muted.has(voice) ? 'Unmute' : 'Mute'} ${voice} (⌥-click or hold to solo)` }
	if (kind === 'inst') return { start, voice: /^\s*voice\s+(\S+)/i.exec(line)[1], inst: piece[1].toLowerCase() }
	const music = musicLine(line)
	if (music) {
		if (music.lane) return piece[1] === music.lane && HINTS[music.lane] ? { start, tip: HINTS[music.lane] } : null
		if (kind === 'chord') {
			const tip = chordNotes(piece[1])
			return tip && { start, tip }
		}
		if (!drums.has(music.name) || (kind !== 'note' && kind !== 'rest')) return null
		const bar = barAt(line, line.slice(0, col).split('|').length - 2)
		const inst = insts[music.name]
		// A long stack of marks can be wider than its pad.
		for (const m of piece[1].matchAll(HIT_STEP)) {
			const hit = m[0]
			const at = start + m.index
			if (hit.length > 1 && col >= at && col < at + hit.length && hitVelocity(hit) != null)
				return { start: at, tip: `${hit} · strength ${Number(hitVelocity(hit).toPrecision(4))}` }
		}
		let tip = DRUM_STEPS
		if (inst === 'brush') tip += '; hold a tap for one sweep: x---'
		if (inst === 'roof') tip = 'x a drop, o a light one, X a bough of water; hold for rain: x---'
		if (inst === 'hat' || inst === 'ohat') tip += '; O open, c closed, p foot'
		if (inst === 'ride') tip += '; x X o on the bow, b B O on the bell'
		return bar && { start: bar.start + bar.text.search(/\S|$/), tip }
	}
	const head = /\S*$/.exec(line.slice(0, col))[0]
	const name = /^\w+/.exec(head + /^\S*/.exec(line.slice(col))[0])?.[0].toLowerCase()
	// An old part= is the option tones=, not the line that heads a part.
	const key = kind === 'opt' && name === 'part' ? 'tones' : name
	return Object.hasOwn(HINTS, key) && kind !== 'name' ? { start: col - head.length, tip: HINTS[key] } : null
}

// A drum step flipped by a tap on its pad: a rest becomes a hit, anything
// else a rest.
export const flip = (step) => (step === '.' ? 'x' : '.')
