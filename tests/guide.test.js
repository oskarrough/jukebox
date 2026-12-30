import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from '../src/score.js'

test('the first song in the guide plays as it stands', () => {
	const guide = readFileSync(new URL('../src/ui/guide.jsx', import.meta.url), 'utf8')
	const { errors, loop } = compile(/FIRST = `([^`]+)`/.exec(guide)[1])
	expect(errors).toEqual([])
	expect(loop.events).toHaveLength(4)
})
