// While a kept loop is open as a song of its own, whatever would sound over it, or stop it sounding, is set
// aside; leaving that song puts everything back. A track muted for that is `resting`, not muted by you, and
// its draft says so (recovery.js).

// `host`: the `tracks` there are, `adjust(track, changes)`, `backing()`, `setBacking(on)`, and `changed()`,
// called when `record` is another. `record` is one from before a reload.
export function createAside(host, record = null) {
	let copy = record && { ...record }
	return {
		// What to keep through a reload: { name, from, quiet }, or null when no copy is open.
		get record() {
			return copy && { name: copy.name, from: copy.from, quiet: copy.quiet }
		},
		// `from` is what the copy was kept over, for the way back.
		open({ name, text, from }) {
			const quiet = !host.backing()
			copy = { name, text, from, quiet: quiet || !!copy?.quiet }
			for (const track of host.tracks) if (!track.muted) host.adjust(track, { muted: true, resting: true })
			if (quiet) host.setBacking(true)
			host.changed()
		},
		// The page has a song open. Saving gives a new song another name, not another text.
		at({ name, text }) {
			if (copy && (name === copy.name || text.trim() === copy.text?.trim())) {
				const renamed = name !== copy.name
				Object.assign(copy, { name, text })
				if (renamed) host.changed()
				return
			}
			for (const track of host.tracks) if (track.resting) host.adjust(track, { muted: false, resting: false })
			if (!copy) return
			if (copy.quiet) host.setBacking(false)
			copy = null
			host.changed()
		},
	}
}
