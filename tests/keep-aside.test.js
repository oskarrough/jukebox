import { expect, test } from 'bun:test'
import { createAside } from '../tools/keep-aside.js'

const from = { name: 'konvoi', passage: '', title: 'Konvoi' }
function stage(record, tracks = [{ muted: false }, { muted: true }], on = false) {
	const host = {
		tracks,
		on,
		saved: 0,
		adjust: Object.assign,
		backing: () => host.on,
		setBacking: (on) => (host.on = on),
		changed: () => host.saved++,
	}
	return { host, tracks, aside: createAside(host, record) }
}

test('what was set aside for the copy comes back on leaving it, not on editing or saving it', () => {
	const { host, tracks, aside } = stage()
	aside.open({ name: 'new', text: 'take', from })
	const set = () => [tracks.map((t) => t.muted), host.on]
	expect(set()).toEqual([[true, true], true])
	aside.at({ name: 'new', text: 'take, edited' })
	// Saved: another name, and the file ends in a line break.
	aside.at({ name: 'konvoi-take', text: 'take, edited\n' })
	expect(aside.record).toEqual({ name: 'konvoi-take', from, quiet: true })
	expect(host.saved).toBe(2)
	expect(set()).toEqual([[true, true], true])
	aside.at({ name: 'konvoi', text: 'a' })
	// The track you had muted yourself stays muted, and so does the backing.
	expect(set()).toEqual([[false, true], false])
	expect(aside.record).toBeNull()
})

test('a mute you change in the copy is yours: leaving doesn’t touch it', () => {
	const { tracks, aside } = stage()
	aside.open({ name: 'new', text: 'take', from })
	Object.assign(tracks[0], { muted: true, resting: false })
	aside.at({ name: 'konvoi', text: 'a' })
	expect(tracks[0].muted).toBe(true)
})

test('after a reload: still set aside in the copy, put back anywhere else, even with its record lost', () => {
	const resting = () => [{ muted: true, resting: true }]
	const record = { name: 'new', from, quiet: true }
	const { tracks, host, aside } = stage(record, resting(), true)
	aside.at({ name: 'new', text: 'take' })
	expect(tracks[0].muted).toBe(true)
	aside.at({ name: 'konvoi', text: 'a' })
	expect([tracks[0].muted, host.on]).toEqual([false, false])
	const lost = stage(null, resting(), true)
	lost.aside.at({ name: 'konvoi', text: 'a' })
	expect([lost.tracks[0].muted, lost.host.on]).toEqual([false, true])
})
