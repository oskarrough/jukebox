// While a kept loop is open as a song of its own, whatever would sound over it, or stop it sounding, is set
// aside; leaving that song puts everything back.
export function createAside() {
	let copy = null
	return {
		// `restore` undoes what was set aside for the new song.
		open({ name, text }, restore) {
			const before = copy?.restore
			copy = {
				name,
				text,
				restore() {
					restore()
					before?.()
				},
			}
		},
		// The page has a song open. Saving gives a new song another name, not another text.
		at({ name, text }) {
			if (!copy) return
			if (name === copy.name || text.trim() === copy.text.trim()) Object.assign(copy, { name, text })
			else {
				const { restore } = copy
				copy = null
				restore()
			}
		},
	}
}
