import { afterEach, expect, test } from 'bun:test'
import { draftsFor } from '../src/ui/drafts.js'

const { localStorage: local, sessionStorage: session } = globalThis
afterEach(() => Object.assign(globalThis, { localStorage: local, sessionStorage: session }))

test('your edits to a song that has left music/ stay in your songs', () => {
	const saved = { 'jukebox:drafts': JSON.stringify({ brush: 'title Brush\ntempo 70', konvoi: 'title Konvoi\ntempo 70' }) }
	const storage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => void (saved[k] = v), removeItem: (k) => void delete saved[k] }
	Object.assign(globalThis, { localStorage: storage, sessionStorage: storage })
	const { drafts, made } = draftsFor({ konvoi: 'title Konvoi' })
	expect(made).toEqual(['brush'])
	expect(drafts.brush).toBe('title Brush\ntempo 70')
})
