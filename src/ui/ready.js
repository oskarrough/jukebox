// Says when the page has finished drawing: <html data-ready>. Canvases are in the page before anything is on
// them, so only the parts themselves know. A part that loads calls `starting` first and `drawn` once it's up.
const parts = new Set()

export function starting(part) {
	parts.add(part)
	delete document.documentElement.dataset.ready
}

export async function drawn(part) {
	if (!parts.delete(part) || parts.size) return
	await document.fonts.ready
	// One frame to lay the page out, one to paint the canvases at that size.
	await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
	if (!parts.size) document.documentElement.dataset.ready = ''
}
