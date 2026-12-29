import { expect, test } from 'bun:test'
import { FIRST, read, write } from '../src/ui/address.js'

// What the session would write back for an address, as the page does once it has opened it.
const canon = (pathname, search, deep = true) => {
	const a = read(pathname, search)
	return write({ ...a, kind: a.kind ?? 'radio', d: a.d ?? 4 }, deep)
}

test('a song has its own address', () => {
	expect(read('/song/konvoi', '')).toMatchObject({ song: 'konvoi', linked: true, view: 'score', game: false, faceplate: false })
	expect(canon('/song/konvoi', '')).toBe('/song/konvoi')
})

test('how the game places it rides along', () => {
	expect(read('/song/konvoi', '?kind=convoy&d=20&car=1')).toMatchObject({ game: true, kind: 'convoy', d: 20, car: true })
	expect(canon('/song/konvoi', '?kind=convoy&d=20&car=1')).toBe('/song/konvoi?kind=convoy&d=20&car=1')
	expect(canon('/song/sonnenallee', '?kind=bar&d=4&view=surface')).toBe('/song/sonnenallee?view=surface&kind=bar')
})

test('old ?song= links open the same song and become its address', () => {
	expect(canon('/', '?song=konvoi&kind=convoy&d=20&car=1')).toBe('/song/konvoi?kind=convoy&d=20&car=1')
	// The guide's links are relative, so on a song's address they land on top of it: the query wins.
	expect(canon('/song/konvoi', '?song=the-fourth-tumbler')).toBe('/song/the-fourth-tumbler')
})

test('a host that only serves / keeps the song in the query', () => {
	expect(canon('/', '?song=konvoi&kind=convoy&d=20&car=1', false)).toBe('/?song=konvoi&kind=convoy&d=20&car=1')
	expect(canon('/song/konvoi', '', false)).toBe('/?song=konvoi')
})

test('/jukebox is the whole page on the first song, not a place of its own', () => {
	expect(read('/jukebox', '', true)).toMatchObject({ faceplate: false, song: FIRST, linked: false, view: 'surface' })
	expect(canon('/jukebox', '?view=score')).toBe(`/song/${FIRST}`)
})

test('the plain address is the faceplate alone on the dev server only', () => {
	expect(read('/', '', true).faceplate).toBe(true)
	expect(read('/', '?view=score', true).faceplate).toBe(false)
	expect(read('/song/konvoi', '', true).faceplate).toBe(false)
	expect(read('/', '')).toMatchObject({ faceplate: false, song: FIRST, linked: false, view: 'surface' })
})

test('a room stays in the address', () => {
	expect(canon('/song/konvoi', '?room=den')).toBe('/song/konvoi?room=den')
})

test('/?tracks identifies the old two-track setup, on the dev server only', () => {
	expect(read('/', '?tracks', true)).toMatchObject({ faceplate: true, tracks: 2 })
	expect(read('/', '', true)).toMatchObject({ faceplate: true, tracks: false })
	expect(read('/', '?tracks&view=score', true)).toMatchObject({ faceplate: false, tracks: false })
	expect(read('/', '?tracks')).toMatchObject({ faceplate: false, tracks: false })
})

test('/?tracks=4 identifies the old four-track setup, on the dev server only', () => {
	expect(read('/', '?tracks=4', true)).toMatchObject({ faceplate: true, tracks: 4 })
	expect(read('/', '?tracks=40', true).tracks).toBe(2)
	expect(read('/', '?tracks=4&view=score', true).tracks).toBe(false)
	expect(read('/song/konvoi', '?tracks=4', true).tracks).toBe(false)
	expect(read('/', '?tracks=4')).toMatchObject({ faceplate: false, tracks: false })
})

test('/play/contour/flute is the faceplate with that pairing, on the dev server only', () => {
	expect(read('/play/contour/flute', '', true)).toMatchObject({
		faceplate: true,
		tracks: false,
		pair: { surface: 'contour', sound: 'flute' },
	})
	expect(read('/play/steps/cello/', '', true).pair).toEqual({ surface: 'steps', sound: 'cello' })
	expect(read('/', '', true).pair).toBe(null)
	expect(read('/song/konvoi', '', true).pair).toBe(null)
	expect(read('/play/contour', '', true)).toMatchObject({ faceplate: false, pair: null })
	// A song link wins, as everywhere.
	expect(read('/play/contour/flute', '?song=konvoi', true)).toMatchObject({ faceplate: false, pair: null, song: 'konvoi' })
	expect(read('/play/contour/flute', '')).toMatchObject({ faceplate: false, pair: null })
})

test("the inspector's page rides along on the surface", () => {
	expect(read('/song/midnight-octet', '?view=surface&panel=notes')).toMatchObject({ view: 'surface', panel: 'notes' })
	expect(canon('/song/midnight-octet', '?view=surface&panel=notes')).toBe('/song/midnight-octet?view=surface&panel=notes')
	expect(canon('/', '?song=midnight-octet&view=surface&panel=clock-beat', false)).toBe(
		'/?song=midnight-octet&view=surface&panel=clock-beat',
	)
	// The score has no inspector to show.
	expect(canon('/song/midnight-octet', '?panel=notes')).toBe('/song/midnight-octet')
	expect(read('/song/midnight-octet', '?view=surface').panel).toBe(null)
	expect(read('/song/midnight-octet', '?view=surface&panel=No%20Such!').panel).toBe(null)
})

test('?guide has the guide open over the song, and nothing else changes', () => {
	expect(read('/song/konvoi', '?guide')).toMatchObject({ song: 'konvoi', view: 'score', guide: true })
	expect(read('/song/konvoi', '').guide).toBe(false)
	expect(canon('/song/konvoi', '?guide')).toBe('/song/konvoi?guide')
	expect(canon('/song/konvoi', '?guide=')).toBe('/song/konvoi?guide')
	expect(canon('/song/konvoi', '?guide&view=surface&panel=notes')).toBe('/song/konvoi?view=surface&panel=notes&guide')
	expect(canon('/', '?song=konvoi&guide', false)).toBe('/?song=konvoi&guide')
})
