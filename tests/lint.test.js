import { describe, expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { mistakes } from '../src/ui/lint.js'

const HEAD = 'beats 1\nvoice lead flute\nvoice kick kick\n'
const at = (text, now) => {
	const lines = text.split('\n')
	return [...mistakes(text, compile(text).errors, now)].map(([ln, [m]]) => ({
		ln,
		word: lines[ln - 1].slice(m.start, m.end),
		fix: m.fix?.label ?? null,
	}))
}
// The first mistake's message and, with its fix put in, the text.
const fixed = (text) => {
	const [[, [m]]] = mistakes(text, compile(text).errors)
	return { msg: m.msg, text: m.fix && text.slice(0, m.fix.start) + m.fix.to + text.slice(m.fix.end), tip: m.fix?.tip }
}

describe('errors at the error', () => {
	test('a slip in an instrument, option, setting or voice is fixed', () => {
		expect(at('beats 1\nvoice lead flte\npart A\nlead | C4--- |')).toContainEqual({ ln: 2, word: 'flte', fix: 'flute' })
		expect(at('beats 1\nvoice lead flute vl=1\npart A\nlead | C4--- |')).toEqual([{ ln: 2, word: 'vl', fix: 'vol' }])
		expect(at('tmepo 100\nbeats 1\nvoice lead flute\npart A\nlead | C4--- |')).toEqual([{ ln: 1, word: 'tmepo', fix: 'tempo' }])
		expect(at(HEAD + 'part A\nleed | C4--- |\nkick | x... |')).toEqual([{ ln: 5, word: 'leed', fix: 'lead' }])
		expect(at(HEAD + 'part A\nlead | C4--- |\norder B')).toEqual([{ ln: 6, word: 'B', fix: null }])
	})
	test('a misspelt sound still gets an error without offering a disabled sound', () => {
		expect(at('beats 1\nvoice kit bruh\npart A\nkit | x... |')).toContainEqual({ ln: 2, word: 'bruh', fix: null })
	})
	test('a wrong bar is underlined on its own', () => {
		const [m] = at(HEAD + 'part A\nlead | C4--- | C4-- |')
		expect(m).toEqual({ ln: 5, word: 'C4--', fix: 'C4-- .' })
		expect(at(HEAD + 'part A\nkick | x... | x..y |')[0].word).toBe('y')
	})
	test('a bar in a patch line is pointed at there', () => {
		const text = HEAD + 'beats 4\npart A\nlead | C4--------------- | C4--------------- |\npart B from A\nlead@2 | C4-------------- |'
		expect(at(text)).toEqual([{ ln: 8, word: 'C4--------------', fix: 'C4-------------- .' }])
	})
})

describe('errors speak composer', () => {
	test('an unknown word in a pattern is a track to add', () => {
		const r = fixed(HEAD + 'part A\nlead | C4--- |\ntest')
		expect(r.msg).toBe('No voice called test')
		expect(r.tip).toBe('Add voice test')
		expect(r.text).toBe('beats 1\nvoice lead flute\nvoice kick kick\nvoice test rhodes\npart A\nlead | C4--- |\ntest')
		expect(fixed(HEAD + 'part A\nbass | C2--- |').text).toContain('voice bass ebass\npart A')
		expect(fixed(HEAD + 'part A\nhihat | x.x. |').text).toContain('voice hihat hat\n')
		expect(fixed('beats 1\npart A\nlead | C4--- |').text).toBe('beats 1\nvoice lead square\npart A\nlead | C4--- |')
	})
	test('a voice without bars gets its |', () => {
		expect(fixed(HEAD + 'part A\nlead C4---')).toMatchObject({ msg: 'Missing |', text: HEAD + 'part A\nlead | C4---' })
	})
	test('a bar too long or short says by how much, and becomes what plays', () => {
		expect(fixed(HEAD + 'part A\nlead | C4-- |')).toMatchObject({ msg: '3 steps, needs 4', text: HEAD + 'part A\nlead | C4-- . |' })
		expect(fixed(HEAD + 'part A\nlead | C4- D4--- |').text).toBe(HEAD + 'part A\nlead | C4- D4- |')
		expect(fixed(HEAD + 'part A\nkick | x.x |').text).toBe(HEAD + 'part A\nkick | x.x. |')
		expect(fixed(HEAD + 'part A\nkick | x.x.x |')).toMatchObject({ msg: '5 steps, needs 4', text: HEAD + 'part A\nkick | x.x. |' })
	})
	test('Intermittent’s two short cello bars show the count once per written bar, not once per pattern', () => {
		const text = `voice cello cello
part slow
cello | _ | .. ...... G3<>----- A3<- | ---> B3<>----------- |
cello | _ | .. ...... C4<>----- A3<- | ---> F#3<>----- D#3<>----- |
part again from slow
part last from slow
order slow again last`
		const { errors } = compile(text)
		expect(errors).toMatchObject([
			{ line: 3, bar: 2, kind: 'steps', used: 15, need: 16, msg: '15 steps, needs 16: ---> = 3, B3<>----------- = 12' },
			{ line: 4, bar: 2, kind: 'steps', used: 15, need: 16, msg: '15 steps, needs 16: ---> = 3, F#3<>----- = 6, D#3<>----- = 6' },
		])
		expect(at(text)).toEqual([
			{ ln: 3, word: '---> B3<>-----------', fix: null },
			{ ln: 4, word: '---> F#3<>----- D#3<>-----', fix: null },
		])
		expect(compile(text.replaceAll('| ---> ', '| ----> ')).errors).toEqual([])
	})
	test('marks on either side of a hold add no steps, even in an overfull bar', () => {
		const text = HEAD + 'part A\nlead | C4 <---:vib -> . |\npart B from A beats=2\norder A B'
		expect(compile(text).errors.map((e) => e.msg)).toEqual([
			'6 steps, needs 4: C4 = 1, <---:vib = 3, -> = 1, . = 1',
			'6 steps, needs 8: C4 = 1, <---:vib = 3, -> = 1, . = 1',
		])
		expect(fixed(text).text).toBeNull()
	})
	test('every kind of slip has a short message and, where obvious, a fix', () => {
		const cases = [
			['voice lead flute vol 0.5', 'Missing =', 'voice lead flute vol=0.5'],
			['voice lead flute pan:1', 'Missing =', 'voice lead flute pan=1'],
			['voice lead', 'No sound', 'voice lead square'],
			['voice le-ad flute', 'Names use letters, digits and _', 'voice le_ad flute'],
			['voice lead flute center=E', 'Needs an octave, like C4', 'voice lead flute center=E4'],
			['key H', 'No key called H', 'key B'],
			['tempo 90\nvoice kick kick\nvoice kick hat', 'kick is already a voice', 'tempo 90\nvoice kick kick\nvoice kick2 hat'],
		]
		for (const [line, msg, to] of cases) {
			const text = `${line}\nbeats 1\npart A\nkick | x... |`
			expect(fixed(text)).toMatchObject({ msg, text: `${to}\nbeats 1\npart A\nkick | x... |` })
		}
		const music = [
			['lead | C4--- | | C4--- |', 'Empty bar', 'lead | C4--- | _ | C4--- |'],
			['lead | C D4- . |', 'Needs an octave, like C4', 'lead | C4 D4- . |'],
			['lead | [Cminor]--- |', 'No chord called Cminor', 'lead | [Cm]--- |'],
			['lead | Dm7--- |', 'No note called Dm7---', 'lead | [Dm7]--- |'],
			['lead@0 | C4--- |', 'Bars start at 1', 'lead@1 | C4--- |'],
			['lead | C4-<-- |', '< covers the dashes after it, as a word of its own: put a space before it', 'lead | C4- <-- |'],
			['kick | x0.. |', 'Steps are x X o .', 'kick | xo.. |'],
		]
		for (const [line, msg, to] of music) expect(fixed(`${HEAD}part A\n${line}`)).toMatchObject({ msg, text: `${HEAD}part A\n${to}` })
		expect(fixed(`${HEAD}part A\nlead | % |`).msg).toBe('No bar to repeat')
		expect(fixed(`${HEAD}part A\nlead | = |`).msg).toContain('No note to hold')
		expect(fixed(`${HEAD}part A\nlead | C4--- |\norder Ax2`).text).toBe(`${HEAD}part A\nlead | C4--- |\norder A*2`)
		expect(fixed(`${HEAD}part A\nlead | C4--- |\norder A,`)).toMatchObject({
			msg: 'Like A, A*2 or A+5',
			text: `${HEAD}part A\nlead | C4--- |\norder A`,
		})
		expect(fixed(`${HEAD}part A form B\nlead | C4--- |`)).toMatchObject({
			msg: 'No option called form',
			text: `${HEAD}part A from B\nlead | C4--- |`,
		})
		expect(fixed(`${HEAD}part A tempo 90\nlead | C4--- |`).text).toBe(`${HEAD}part A tempo=90\nlead | C4--- |`)
		expect(fixed(`${HEAD}part\nlead | C4--- |`)).toMatchObject({ msg: 'Needs a name', text: `${HEAD}part A\nlead | C4--- |` })
		expect(fixed(`${HEAD}lead | C4--- |`)).toMatchObject({ msg: 'No part above', text: `${HEAD}part A\nlead | C4--- |` })
		expect(fixed(`${HEAD}part A from Z\nlead | C4--- |`).msg).toBe('No part called Z')
		expect(fixed(`${HEAD}part A\nlead | C4--- |\npart A\nlead | C4--- |`)).toMatchObject({ msg: 'A is already a part' })
	})
})

describe('errors wait while you write', () => {
	test('the line being typed on waits, then shows', () => {
		const text = HEAD + 'part A\nlead | C4--- |\ntest'
		expect(at(text, { caret: 6, typing: 6 })).toEqual([])
		expect(at(text, { caret: 6 })).toHaveLength(1)
	})
	test('a pattern being written waits for its music', () => {
		const text = HEAD + 'part A\nlead | C4--- |\npart B\n'
		expect(at(text, { caret: 7 })).toEqual([])
		expect(at(text, { caret: 6 })).toEqual([])
		expect(at(text, { caret: 1 })).toEqual([{ ln: 6, word: 'B', fix: null }])
	})
	test('music waits for the voice line being typed', () => {
		const text = 'beats 1\nvoice le\npart A\nlead | C4--- |'
		expect(at(text, { caret: 2, typing: 2 })).toEqual([])
		expect(at(text).map((m) => m.ln)).toEqual([2, 4])
	})
	test('an empty pattern whose music is all wrong only says what is', () => {
		expect(at('beats 1\npart A\nlead | C4--- |').map((m) => m.ln)).toEqual([3])
	})
})

test('fractional trans tunes the whole part and combines with oct in either order', () => {
	for (const options of ['oct=1 trans=-0.5', 'trans=-0.5 oct=1']) {
		const s = compile(`voice a rhodes ${options}\npart A beats=1\na | C4+Eq4--- |\norder A+2`)
		expect(s.errors).toEqual([])
		expect(s.loop.events[0].m).toEqual([73.5, 77])
	}
})

test('the score points at the whole bad number instead of playing its first digits', () => {
	for (const line of ['tempo 132>9', 'part A tempo=132>9', 'part A\ntempo 132>9']) {
		const text = HEAD + line + (line.startsWith('part') ? '' : '\npart A') + '\nlead | D4--- |'
		expect(at(text)[0].word).toBe('132>9')
		expect(fixed(text).msg).toContain('20 to 400')
	}
	for (const option of ['vol=0.8>0', 'vol=3', 'pan=left', 'oct=0.5', 'trans=12c']) {
		const text = `voice a rhodes ${option}\npart A beats=1\na | A4--- |`
		expect(at(text)[0].word).toBe(option.split('=')[1])
	}
})

test('a hold needs a note before it, and a sound that can play its marks', () => {
	const score = (bar, sound = 'rhodes') =>
		`voice a ${sound}\npart A beats=1\nchords | C |\na | A4-- . |\npart B from A\na | ${bar} |\npart C from B`
	for (const [bar, word] of [
		['----', '----'],
		['--x.', '--'],
		['A4- --?', '--?'],
		['A4<---', 'A4<---'],
		['A4--- | ---! -', '---!'],
	]) {
		expect(at(score(bar))).toEqual([{ ln: 6, word, fix: null }])
		expect(compile(score(bar)).errors).toHaveLength(1)
	}
	expect(compile(score('A4?--- | ----')).errors).toEqual([])
	expect(compile(score('A4- --?', 'flute')).loop.events.at(-1).breath[1].vel).toBeCloseTo(0.6)
	expect(fixed(score('x--- | --? ..', 'flute')).msg).toContain('write it out')
})
