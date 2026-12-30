import { describe, expect, test } from 'bun:test'
import { drift, flip, hintAt, numbersIn, scrub } from '../src/ui/cm/controls.js'
import { OPTIONS, compile, musicLine, parse } from '../src/score.js'
import { INSTRUMENTS, VOICE_OPTIONS } from '../src/instruments.js'
import { START } from '../src/ui/hints.js'
import { optionScore, suggest } from '../src/ui/complete.js'
import { inherited, repeats } from '../src/ui/cm/meaning.js'

describe('numbers you can drag', () => {
	test("a voice's options", () => {
		const line = 'voice keys   rhodes  vol=0.4  pan=-0.35 gate=0.9 tones=top'
		expect(numbersIn(line).map((n) => [n.name, line.slice(n.start, n.end)])).toEqual([
			['vol', '0.4'],
			['pan', '-0.35'],
			['gate', '0.9'],
		])
	})
	test("a pattern's settings and the head's", () => {
		const line = 'part B from A tempo=120 swing=0.1'
		expect(numbersIn(line).map((n) => line.slice(n.start, n.end))).toEqual(['120', '0.1'])
		expect(numbersIn('tempo    106')).toEqual([{ start: 9, end: 12, name: 'tempo' }])
	})
	test('not in comments, music or words', () => {
		expect(numbersIn('voice saz saz # vol=0.5')).toEqual([])
		expect(numbersIn('saz | D4- D4 |')).toEqual([])
		expect(numbersIn('title    Tempo 30')).toEqual([])
		expect(numbersIn('  tempo 100')).toEqual([])
	})
})

describe('a drag moves a number by its last digit', () => {
	test('keeping its decimals', () => {
		expect(scrub('0.6', 2, 'vol')).toBe('0.8')
		expect(scrub('0.85', -5, 'vol')).toBe('0.80')
		expect(scrub('106', 4, 'tempo')).toBe('110')
	})
	test('no lower than it can go', () => {
		expect(scrub('0.2', -5, 'vol')).toBe('0.0')
		expect(scrub('0.2', -5, 'pan')).toBe('-0.3')
		expect(scrub('-0.1', 1, 'pan')).toBe('0.0')
		expect(scrub('2', -5, 'beats')).toBe('1')
	})
})

describe('what the pointer is over', () => {
	const names = ['kick', 'keys']
	const drums = new Set(['kick'])
	test('an instrument, to hear', () => {
		expect(hintAt('voice keys rhodes vol=0.4', 13, names, drums)).toEqual({ start: 11, voice: 'keys', inst: 'rhodes' })
	})
	test('an option, a chord, a drum bar', () => {
		expect(hintAt('voice keys rhodes vol=0.4', 19, names, drums).tip).toMatch(/loud/)
		expect(hintAt('chords | Dm9 |', 10, names, drums).tip).toBe('D3 F3 A3 C4 E4')
		expect(hintAt('kick | x... x... |', 9, names, drums)).toEqual({ start: 7, tip: expect.stringMatching(/hit/) })
	})
	test('nothing on a name or a melody', () => {
		expect(hintAt('voice keys rhodes', 7, names, drums)).toBeNull()
		expect(hintAt('keys | C4- D4 |', 8, names, drums)).toBeNull()
	})
})

test('a pad flips a rest to a hit and a hit to a rest', () => {
	expect(['.', 'o', 'x', 'X'].map(flip)).toEqual(['x', '.', '.', '.'])
})

test("a voice's name says it mutes, and plays its instrument", () => {
	const chips = { insts: { saz: 'saz' }, muted: new Set(['keys']) }
	expect(hintAt('voice saz saz vol=0.8', 7, ['saz'], new Set(), chips)).toEqual({
		start: 6,
		voice: 'saz',
		inst: 'saz',
		tip: 'Mute saz (⌥-click or hold to solo)',
	})
	expect(hintAt('saz | D4 |', 1, ['saz'], new Set(), chips).inst).toBe('saz')
	expect(hintAt('keys | C4 |', 1, ['keys'], new Set(), { ...chips, insts: { keys: 'rhodes' } }).tip).toMatch(/^Unmute keys/)
})

describe('the shorthand, said plainly', () => {
	const song = ['part A', 'chords | C | F |', 'kick | x... |', 'keys | C4 |', '', 'part A2 from A', 'kick | x.x. |', '', 'order A A2'].join(
		'\n',
	)
	test('a pattern built on another shows the lines it does not write', () => {
		const r = inherited(song)
		expect(r.map((b) => [b.name, b.lines.map((l) => l.voice)])).toEqual([['A2', ['chords', 'keys']]])
		expect(song.slice(r[0].at - 13, r[0].at)).toBe('kick | x.x. |')
	})
	test('a muted voice or a chain', () => {
		const t = song.replace('order', 'mute keys\n\npart A3 from A2\n\norder')
		expect(inherited(t).map((b) => [b.name, b.lines.map((l) => l.voice)])).toEqual([
			['A2', ['chords']],
			['A3', ['chords', 'kick']],
		])
	})
	test('a % is the bar before it, a _ is silence', () => {
		const t = 'kick | x... | % | _ | %\nkeys | C4 D4 | %'
		expect(repeats(t).map((r) => [t.slice(r.from, r.to), r.silent, r.bar, r.voice])).toEqual([
			['%', false, 'x...', 'kick'],
			['_', true, 'x...', 'kick'],
			['%', true, 'x...', 'kick'],
			['%', false, 'C4 D4', 'keys'],
		])
	})
	test('a bar carries on to the next line', () => {
		const t = 'kick | x... |\n| %'
		expect(repeats(t).map((r) => r.bar)).toEqual(['x...'])
	})
})

describe('what an option starts at', () => {
	test('every option goes in with a value to drag', () => {
		for (const o of OPTIONS) if (!VOICE_OPTIONS[o].choices) expect(START[o]).toMatch(/^-?[\d.]+$|^[A-G]/)
		expect(START.echo).toBe('3')
	})
	test('suggestions write them in', () => {
		const s = suggest('voice keys rhodes ', 18, { letter: 'C', acc: '', pc: 0 }, true)
		expect(s.items.find((i) => i.word === 'echo').insert).toBe('echo=3')
		expect(s.items.find((i) => i.word === 'pan').insert).toBe('pan=0.0')
	})
	test('up drags a number up, like a knob', () => {
		expect(drift(0, -12)).toBe(2)
		expect(drift(12, 0)).toBe(2)
		expect(drift(6, 6)).toBe(0)
	})
})

describe('voice options', () => {
	const at = (before, after = '', all = false) => suggest(before + after, before.length, null, all)
	const words = (...args) => at(...args)?.items.map((i) => i.word)
	test('specials first, no knobs the instrument ignores', () => {
		for (const [inst, special] of Object.entries({
			guitar: 'action',
			eguitar: 'near',
			vibes: 'motor',
			upright: 'spot',
			atom: 'spot',
			asnare: 'spot',
			cleanguitar: 'drive',
		})) {
			const line = `voice a ${inst}`
			expect(words(line, '', true)).toEqual(words(line + ' '))
			expect(words(line + ' ')[0]).toBe(special)
		}
		expect(words('voice k kick ')).toEqual(['vol', 'pan', 'offset', 'rev', 'echo', 'tail', 'wah', 'touch', 'crush'])
		expect(words('voice p piano ')).not.toContain('glide')
		expect(words('voice a guitar ')).not.toContain('att')
		expect(words('voice a pad action=')).toBeUndefined()
		expect(words('voice a clap tones=')).toBeUndefined()
	})
	test('a gap before another option, with no duplicates or words from a comment', () => {
		const line = 'voice hand guitar VOL=0.7 '
		const rest = 'pan=-0.2 # action=low'
		expect(words(line, rest)).toEqual(words(line + 'pan=-0.2 '))
		expect(at(line, rest)).toMatchObject({ free: true, start: line.length, end: line.length })
		expect(at(line + 'a', rest).items[0].insert).toBe('action= ')
		expect(at(line + 'action=', rest).items[0].insert).toBe('low ')
		expect(at(line + 'action=', ' ' + rest).items[0].insert).toBe('low')
		expect(at(line + 'action=low', ' # comment', true).items[0].insert).toBe(' pan=0.0')
		expect(at(line + '# action=')).toBeNull()
	})
	test('choice descriptions include the default; keep typing to narrow them', () => {
		const line = 'voice hand guitar action='
		expect(words(line)).toEqual(['low', 'normal'])
		expect(at(line).items[1].hint).toContain('default')
		expect(words(line + 'L')).toEqual(['low'])
		expect(at(line + 'low')).toBeNull()
		expect(at('voice bass upright tones=root')).toBeNull()
		expect(hintAt('voice a guitar vol=1', 16, [], new Set()).tip).toContain('0 to 2')
	})
	test('every option reaches a menu and the reader accepts every suggestion', () => {
		const seen = new Set()
		for (const { name } of INSTRUMENTS) {
			const line = `voice a ${name} `
			for (const { word, insert } of at(line).items) {
				seen.add(word)
				const option = VOICE_OPTIONS[word]
				const choices = option.choices ? at(line + insert).items : [{ insert: '' }]
				if (option.choices) expect(choices.map((i) => i.word)).toEqual(Object.keys(option.choices))
				for (const choice of choices) {
					const score = line + insert + choice.insert + '\nvoice beat kick'
					expect(parse(score).errors, score).toEqual([])
				}
			}
		}
		expect(seen).toEqual(new Set(OPTIONS))
	})
})

describe('wah suggestions', () => {
	const at = (text, all = false) => suggest(text, text.length, null, all)
	test('Space or + on the voice offers the pedal at rest, then moving, and touch from soft to hard', () => {
		const line = 'voice hand clavinet'
		const menu = at(line, true).items
		for (const name of ['wah', 'touch']) {
			const item = menu.find((i) => i.word === name)
			expect(item.choice).toBe(name)
			expect(at(line + ' ').items.find((i) => i.word === name).insert).toBe(item.insert.trim())
			const demo = compile(optionScore(line + item.insert, item.choice, line))
			expect(demo.errors).toEqual([])
			const [a, b] = demo.loop.events
			if (name === 'wah') {
				expect(item.hint).toContain('hand.wah')
				expect(a.foot.map(([, p]) => p)).toEqual([0.3, 0.3])
				expect(b.foot.map(([, p]) => p)).toEqual([0.3, 1, 0.3])
			} else {
				expect(demo.voices[0].touch).toBe(0.6)
				expect(a.vel).toBeLessThan(b.vel)
			}
		}
	})
	test('a foot line fits the part, plays on its own drum and leaves the ghost for notes', () => {
		const head = 'voice k kick vol=0.4\npart A beats=3 steps=2\nk | x. x. x. |\npart B from A\n'
		const pick = at(head + 'k.w')
		expect(pick.start).toBe(head.length)
		const item = pick.items[0]
		expect(item).toMatchObject({ word: 'k.wah', insert: 'k.wah | <>- <>- <>- |', choice: '.wah' })
		expect(at(head, true).items).toContainEqual(item)
		expect(at(head + ' ').items).toContainEqual(item)
		expect(at(head + 'k').free).toBe(true)
		expect(at(head + 'k.wah@2 | ').items[0].insert).toBe('<>- <>- <>- |')
		expect(at(head + item.insert + '\n').items[0].insert).toBe('k | ')
		expect(compile(head + item.insert).errors).toEqual([])
		const demo = compile(optionScore(item.insert, item.choice, head))
		expect(demo.errors).toEqual([])
		expect(demo.voices[0]).toMatchObject({ inst: 'kick', vol: 0.4 })
		expect(demo.loop.events[0].foot.map(([, p]) => p)).toEqual([0, 1, 0])
	})
	test('a pedal patch belongs to its own line, never a row of drum pads', () => {
		const line = '  k.wah@2  | <>--- .... |'
		expect(musicLine(line)).toMatchObject({ name: 'k.wah', owner: 'k', lane: '.wah', patch: '@2' })
		expect(hintAt(line, line.indexOf('....'), ['k'], new Set(['k']))).toBeNull()
		const text = `part A\nk | x... x... |\nk.wah | <------- |\npart B from A\nk | x.x. x.x. |\n${line}`
		expect(inherited(text)[0].lines.map((l) => l.voice)).toEqual(['k.wah'])
	})
})
