import { expect, test } from 'bun:test'
import { compile } from '../src/score.js'
import { nudge } from '../src/ui/nudge.js'

const rhythm = (name) =>
	compile(`beats 2
voice top ${name}
pattern A
top | xXo. O.pc | % |
loop A`)

test('one hat lane can open, close by foot and strike closed, even in a repeated bar', () => {
	for (const name of ['hat', 'ohat']) {
		const song = rhythm(name)
		expect(song.errors).toEqual([])
		const bar = [
			[0, 0.8],
			[1, 1.05],
			[2, 0.42],
			[4, 0.8, 'open'],
			[6, 0.8, 'foot'],
			[7, 0.8, 'closed'],
		]
		expect(song.loop.events.map(({ st, vel, hat }) => (hat ? [st, vel, hat] : [st, vel]))).toEqual([...bar, ...bar])
	}
	expect(rhythm('kick').errors.map((e) => e.word)).toEqual(['O', 'p', 'c'])
})

test('nudging an articulation never changes the stroke before it', () => {
	for (const mark of 'Ocp') expect(nudge(`h | x${mark}.. |`, 5, 1, false, new Set(['h']))).toBeNull()
})
