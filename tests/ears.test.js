import { expect, test } from 'bun:test'
import { createEars } from '../src/play/ears.js'

const seat = () => ({ level: 0.8, muted: false })

test('a mute lasts whatever the friend draws, follows them, and spares whoever sits down next', () => {
	const ears = createEars()
	const [one, two] = [seat(), seat()]
	ears.sits(one, 'ana')
	ears.sits(two, null)
	ears.adjust(one, { muted: true })
	// Each of her changes brings her own level along.
	Object.assign(one, { level: 0.5, muted: false })
	expect(ears.muted(one)).toBe(true)
	expect(ears.level(one)).toBe(0.5)
	expect(one.muted).toBe(false)
	// She moves on. What she left is still hers.
	ears.sits(one, null)
	ears.sits(two, 'ana')
	expect([ears.muted(one), ears.muted(two)]).toEqual([true, true])
	ears.sits(one, 'ben')
	expect([ears.muted(one), ears.muted(two)]).toEqual([false, true])
})

test('undoing your mute gives the friend their own back', () => {
	const ears = createEars()
	const one = seat()
	ears.sits(one, 'ana')
	ears.adjust(one, { muted: true })
	ears.adjust(one, { muted: false })
	one.muted = true
	expect(ears.muted(one)).toBe(true)
	ears.adjust(one, { level: 0 })
	one.level = 1
	expect(ears.level(one)).toBe(0)
})
