import { expect, test } from 'bun:test'
import { createAside } from '../tools/keep-aside.js'

test('what was set aside for the copy comes back once, on leaving it, not on editing or saving it', () => {
	const aside = createAside()
	const back = []
	aside.at({ name: 'konvoi', text: 'a' })
	aside.open({ name: 'new', text: 'take' }, () => back.push('first'))
	aside.at({ name: 'new', text: 'take' })
	aside.at({ name: 'new', text: 'take, edited' })
	// Saved: another name, and the file ends in a line break.
	aside.at({ name: 'konvoi-take', text: 'take, edited\n' })
	expect(back).toEqual([])
	aside.at({ name: 'konvoi', text: 'a' })
	aside.at({ name: 'dorian', text: 'b' })
	expect(back).toEqual(['first'])
})

test('a copy opened from a copy puts back what both set aside', () => {
	const aside = createAside()
	const back = []
	aside.open({ name: 'new', text: 'take' }, () => back.push('first'))
	aside.open({ name: 'new-2', text: 'take 2' }, () => back.push('second'))
	aside.at({ name: 'new-2', text: 'take 2' })
	expect(back).toEqual([])
	aside.at({ name: 'konvoi', text: 'a' })
	expect(back).toEqual(['second', 'first'])
})
