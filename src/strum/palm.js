// Reserve the right edge beside the four bars. A swipe can cross the felt;
// only a finger that starts here rests on the strings, until it lifts.
const width = (w) => Math.min(84, Math.max(54, w * 0.1))

export function createPalm(canvas, enabled, touch) {
	const contacts = new Map()
	let depth = null
	function update() {
		const next = contacts.size ? Math.max(...contacts.values()) : null
		if (next === depth) return
		depth = next
		touch(depth)
	}
	function release() {
		contacts.clear()
		update()
	}
	function lift(e) {
		if (contacts.delete(e.pointerId)) update()
	}
	function position(e) {
		const box = canvas.getBoundingClientRect()
		return 1 - (box.right - e.clientX) / width(box.width)
	}
	const listeners = new AbortController()
	const on = (target, type, fn) => target.addEventListener(type, fn, { signal: listeners.signal })
	on(canvas, 'pointermove', (e) => {
		if (!contacts.has(e.pointerId)) return
		if (!canvas.hasPointerCapture(e.pointerId)) return lift(e)
		contacts.set(e.pointerId, Math.max(0, Math.min(1, position(e))))
		update()
	})
	for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on(canvas, type, lift)
	on(canvas, 'pointerleave', (e) => {
		if (!canvas.hasPointerCapture(e.pointerId)) lift(e)
	})
	on(window, 'keydown', (e) => {
		if (e.key.toLowerCase() !== 'd' || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing)
			return
		if (!enabled() || e.target.closest?.('input, select, textarea, [contenteditable=true], [popover]')) return
		contacts.set('d', 1)
		update()
	})
	on(window, 'keyup', (e) => {
		if (e.key.toLowerCase() === 'd' && contacts.delete('d')) update()
	})
	on(window, 'blur', release)
	on(document, 'visibilitychange', () => {
		if (document.hidden) release()
	})
	const colors = getComputedStyle(document.documentElement)
	const paint = (name) => colors.getPropertyValue(`--c-${name}`).trim()
	const light = paint('light-blue'),
		firm = paint('cobalt-blue'),
		dot = paint('vermilion'),
		white = paint('snow-white')
	return {
		release,
		// The whole hand, wherever it is on the strings (hand.js). It stays until it lifts.
		get laid() {
			return contacts.has('hand')
		},
		lay(down) {
			if (down) contacts.set('hand', 1)
			else contacts.delete('hand')
			update()
		},
		dispose: () => listeners.abort(),
		reapply() {
			if (depth != null) touch(depth)
		},
		start(e) {
			if (!enabled()) return false
			const at = position(e)
			if (at < 0) return false
			canvas.setPointerCapture(e.pointerId)
			contacts.set(e.pointerId, at)
			update()
			return true
		},
		span: (w) => (enabled() ? w - width(w) : w),
		draw(g, x, w, h) {
			const shade = g.createLinearGradient(x, 0, w, 0)
			shade.addColorStop(0, light)
			shade.addColorStop(1, firm)
			g.fillStyle = shade
			g.fillRect(x, 0, w - x, h)
			g.font = 'bold 12px monospace'
			g.textAlign = 'center'
			g.textBaseline = 'middle'
			g.fillStyle = white
			g.fillText(w - x > 68 ? 'Damp · D' : 'Damp', (x + w) / 2, h / 2)
			for (let i = 0; i < 6; i++) {
				const y = ((i + 0.5) * h) / 6
				g.fillStyle = white
				g.fillRect(x, y - 1, w - x - 6, 1 + (6 - i) * 0.3)
				if (depth == null) continue
				g.strokeStyle = white
				g.lineWidth = 2
				g.fillStyle = dot
				g.beginPath()
				g.arc(x + 11 + (w - x - 22) * depth, y, 5 + depth * 4, 0, 2 * Math.PI)
				g.fill()
				g.stroke()
			}
		},
	}
}
