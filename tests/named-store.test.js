// The names you've given instruments, through a reload and between tabs.
import { expect, test } from 'bun:test'
import { createShelf } from '../src/track/named-store.js'

const flute = { surface: 'steps', row: 0, sounds: ['flute'], params: { swing: 0.31, octave: 0 }, tones: { flute: { breath: 'swell' } } }
const kit = { surface: 'drums', row: 1, sounds: ['dum', 'tek', 'riq'], params: {}, tones: {} }
function browser() {
	const data = new Map()
	return { data, localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) } }
}
const names = (shelf) => shelf.read().map((n) => n.name)

test('names come back exactly, and a name already taken is never overwritten', () => {
	const here = browser()
	const shelf = createShelf(here)
	shelf.add('Lazy', flute)
	shelf.add('lazy', kit)
	expect(createShelf(here).read()).toEqual([
		{ name: 'Lazy', is: flute },
		{ name: 'lazy 2', is: kit },
	])
	expect([...here.data.keys()]).toEqual(['jukebox:instruments'])
})

test('two tabs add to and forget from the same list', () => {
	const here = browser()
	const [a, b] = [createShelf(here), createShelf(here)]
	a.add('One', flute)
	b.add('Two', kit)
	b.add('One', kit)
	expect(names(a)).toEqual(['One', 'Two', 'One 2'])
	a.forget('Two')
	expect(names(b)).toEqual(['One', 'One 2'])
})

test('without room or permission, names last as long as the page and say so', () => {
	const full = browser()
	createShelf(full).add('Old', flute)
	full.localStorage.setItem = () => {
		throw new Error('quota')
	}
	const shelf = createShelf(full)
	expect(shelf.kept).toBe(true)
	shelf.add('New', kit)
	expect([shelf.kept, names(shelf), names(createShelf(full))]).toEqual([false, ['Old', 'New'], ['Old']])
	const blocked = {
		get localStorage() {
			throw new DOMException('denied', 'SecurityError')
		},
	}
	const other = createShelf(blocked)
	other.add('Here', flute)
	expect([other.kept, names(other)]).toEqual([false, ['Here']])
})

test('what isn’t a whole instrument is left out; a later version’s list is left alone', () => {
	const here = browser()
	const bad = [
		{ name: '', is: flute },
		{ name: 'a', is: { ...flute, surface: 'constructor' } },
		{ name: 'b', is: { ...flute, sounds: ['theremin'] } },
		{ name: 'c', is: { ...kit, sounds: ['dum'] } },
		{ name: 'd', is: { ...flute, params: null } },
		{ name: 'e' },
		null,
	]
	here.data.set('jukebox:instruments', JSON.stringify({ v: 1, named: [...bad, { name: 'Good', is: flute }] }))
	expect(names(createShelf(here))).toEqual(['Good'])
	here.data.set('jukebox:instruments', '{')
	expect(names(createShelf(here))).toEqual([])
	const later = '{"v":2,"named":[]}'
	here.data.set('jukebox:instruments', later)
	const shelf = createShelf(here)
	shelf.add('Mine', flute)
	expect([shelf.kept, here.data.get('jukebox:instruments')]).toEqual([false, later])
})
