// Per-track undo/redo stack, adapted from Jam's undo.js so it works on both solo tracks and loopjam seats.
export function createUndo({ snapshot, restore, limit = 64 }) {
	const past = new Map()
	const future = new Map()
	const list = (map, key) => {
		if (!map.has(key)) map.set(key, [])
		return map.get(key)
	}
	const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

	function move(from, to, key) {
		if (!key) return false
		const stack = list(from, key)
		const cur = structuredClone(snapshot(key))
		while (stack.length && same(stack.at(-1), cur)) stack.pop()
		if (!stack.length) return false
		list(to, key).push(cur)
		restore(key, stack.pop())
		return true
	}

	return {
		remember(key) {
			if (!key) return
			const stack = list(past, key)
			const snap = structuredClone(snapshot(key))
			if (stack.length && same(stack.at(-1), snap)) return
			stack.push(snap)
			if (stack.length > limit) stack.shift()
			future.set(key, [])
		},
		undo: (key) => move(past, future, key),
		redo: (key) => move(future, past, key),
		clear(key) {
			if (!key) return
			past.delete(key)
			future.delete(key)
		},
		canUndo: (key) => Boolean(key && list(past, key).length),
		canRedo: (key) => Boolean(key && list(future, key).length),
	}
}
