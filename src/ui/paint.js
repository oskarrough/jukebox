// Colours for the score: splits a line of a .song into pieces, each with a
// kind the page paints, and the voice it belongs to when it has one. The
// pieces always join back into the line, character for character.
import { GATE_SRC, HOLD_TOKEN, NOTE_TOKEN, SETTINGS, TAG_SRC } from '../score.js'

const HEAD = new RegExp(`^(${SETTINGS.join('|')})\\b`, 'i')
const BREATH_PART = new RegExp(`(<|>|${TAG_SRC}|${GATE_SRC})|([^<>:]+|:)`, 'g')

function paintMarks(text, base, voice, push) {
	for (const p of text.matchAll(BREATH_PART)) {
		if (p[1]) push('opt', p[1])
		else push(base, p[2], voice)
	}
}

// [kind, text, voice?] for each piece of `line`, with `voices` the names in
// the song.
export function paint(line, voices) {
	const out = []
	const push = (kind, text, voice) => text && out.push([kind, text, voice])
	// A # starts a comment at the start of a line or after a space; in C#4 it's a sharp.
	const found = line.match(/(^|\s)#/)
	const hash = found ? found.index + found[1].length : -1
	const body = hash < 0 ? line : line.slice(0, hash)
	const comment = hash < 0 ? '' : line.slice(hash)
	const words = (s, kind, voice) => {
		for (const m of s.matchAll(/(\s+)|(\S+)/g)) push(m[1] ? 'space' : kind, m[0], voice)
	}
	let m
	if ((m = body.match(/^(\s*)(voice)(\s+)(\S+)(\s+)(\S+)(.*)$/i))) {
		push('space', m[1])
		push('word', m[2])
		push('space', m[3])
		push('name', m[4], m[4])
		push('space', m[5])
		push('inst', m[6])
		for (const o of m[7].matchAll(/(\s+)|(\w+)(=)(\S*)|(\S+)/g)) {
			if (o[1]) push('space', o[1])
			else if (o[2]) {
				push('opt', o[2] + o[3])
				push('value', o[4])
			} else push('value', o[5])
		}
	} else if ((m = body.match(/^(\s*)(part|pattern|order|loop|play|mute)\b(.*)$/i))) {
		push('space', m[1])
		push('word', m[2])
		words(m[3], m[2].toLowerCase() === 'mute' ? 'name' : 'part')
	} else if ((m = body.match(/^(\s*)(chords)(@\d+)?(\s*)(\|.*)$/))) {
		// The chord row: its chords, and - . % _ between them.
		push('space', m[1])
		push('word', m[2])
		push('opt', m[3])
		push('space', m[4])
		for (const n of m[5].matchAll(/(\|)|(\s+)|([-%_]+)|(\.+)|([^\s|]+)/g)) {
			if (n[1]) push('bar', n[1])
			else if (n[2]) push('space', n[2])
			else if (n[3]) push('same', n[3])
			else if (n[4]) push('rest', n[4])
			else push('chord', n[5])
		}
	} else if ((m = body.match(/^(\s*)(\w+)(\.wah)(@\d+)?(\s*)(\|.*)$/))) {
		// The foot on a voice's wah: where it goes, and how long it takes.
		push('space', m[1])
		push('name', m[2])
		push('opt', m[3])
		push('opt', m[4])
		push('space', m[5])
		for (const n of m[6].matchAll(/(\|)|(\s+)|([-%_=]+)|(\.+(?!\d))|([<>]+)|([^\s|<>-]+?(?=\.*(?:[\s|<>-]|$)))/g)) {
			const kind = ['bar', 'space', 'same', 'rest', 'opt', 'value'][n.slice(1).findIndex((x) => x != null)]
			push(kind, n[0])
		}
	} else if ((m = body.match(/^(\s*)(\S+?)(@\d+)?(\s*)(\|.*)$/))) {
		const voice = voices.includes(m[2]) ? m[2] : null
		push('space', m[1])
		push('name', m[2], voice)
		push('opt', m[3])
		push('space', m[4])
		for (const n of m[5].matchAll(/(\|)|(\s+)|([%_=])|(\.+)|((?:[^\s|.]|\.(?=\d))+)/g)) {
			if (n[1]) push('bar', n[1])
			else if (n[2]) push('space', n[2])
			else if (n[3]) push('same', n[3])
			else if (n[4]) push('rest', n[4])
			else if (NOTE_TOKEN.test(n[5])) paintMarks(n[5], /^~?\[/.test(n[5]) ? 'chord' : 'note', voice, push)
			else if (HOLD_TOKEN.test(n[5])) paintMarks(n[5], 'note', voice, push)
			else if (/^\[[^\]]*\][-]*$/.test(n[5])) push('chord', n[5], voice)
			else push('note', n[5], voice)
		}
	} else if ((m = body.match(HEAD)) && !/^\s/.test(body)) {
		push('word', m[0])
		push('value', body.slice(m[0].length))
	} else push('value', body)
	push('comment', comment)
	return out
}
