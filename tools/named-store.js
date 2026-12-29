// The instruments you've named, in this browser: on their own, not with any drawing's draft or the faceplate's
// setup. Names and settings only (named.js), never a sound file.
import { newTitle } from '../src/key.js'
import { sounds } from './instrument.js'
import { playable, rowLayout } from './surfaces.js'

const KEY = 'jukebox:instruments'

// A list of { name, is }. Each change starts from what the browser holds now, so two tabs don't undo each other.
// `kept` is false if the browser wouldn't hold them: then they last until the page goes.
export function createShelf(tab = globalThis) {
	let all = []
	let kept = true
	function read() {
		if (!kept) return all
		try {
			const { v, named } = JSON.parse(tab.localStorage.getItem(KEY)) ?? { v: 1, named: [] }
			if (v === 1) all = named.filter(whole)
			// A later version's: leave it alone, and keep ours to this page.
			else kept = false
		} catch (error) {
			// Not readable as ours is as good as empty; no storage at all isn't.
			if (error instanceof SyntaxError || error instanceof TypeError) all = []
			else kept = false
		}
		return all
	}
	function write(next) {
		all = next
		if (!kept) return
		try {
			tab.localStorage.setItem(KEY, JSON.stringify({ v: 1, named: next }))
		} catch {
			kept = false
		}
	}
	return {
		key: KEY,
		read,
		get kept() {
			return kept
		},
		// A second Warm is Warm 2, never the first one changed.
		add(name, is) {
			const taken = read()
			const free = newTitle(
				taken.map((n) => n.name),
				name,
			)
			write([...taken, { name: free, is }])
			return all
		},
		forget(name) {
			write(read().filter((n) => n.name !== name))
			return all
		},
	}
}

const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
function whole(n) {
	const { surface, row, sounds: insts, params, tones } = n?.is ?? {}
	return (
		typeof n?.name === 'string' &&
		!!n.name &&
		playable.some(({ id }) => id === surface) &&
		[0, 1, 2].includes(row) &&
		Array.isArray(insts) &&
		insts.length === (rowLayout(surface) ? 3 : 1) &&
		insts.every((inst) => sounds.some((v) => v.inst === inst)) &&
		plain(params) &&
		plain(tones) &&
		Object.values(tones).every(plain)
	)
}
