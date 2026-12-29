// The volume dial: how loud everything is for you. It stays on this device; nobody else's changes.
// The jukebox's top bar uses it too, so it only sets --v and the aria values and leaves the drawing to the page.

const TRAVEL = 160 // px of drag from silent to full

export function createVolume(el, set, key = 'roughjam.volume') {
	let v = 1,
		drag = null
	try {
		const saved = parseFloat(localStorage.getItem(key))
		if (saved >= 0 && saved <= 1) v = saved
	} catch {}
	const show = () => {
		const pct = Math.round(v * 100)
		set(v)
		el.style.setProperty('--v', v)
		el.setAttribute('aria-valuenow', pct)
		el.setAttribute('aria-valuetext', pct + '%')
	}
	const turn = (to) => {
		v = Math.max(0, Math.min(1, to))
		show()
		try {
			localStorage.setItem(key, v.toFixed(3))
		} catch {}
	}
	show()

	el.addEventListener('pointerdown', (e) => {
		if (e.button !== 0) return
		el.setPointerCapture(e.pointerId)
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
	})
	// up or right is louder; past an end, turning back answers at once
	el.addEventListener('pointermove', (e) => {
		if (drag?.id !== e.pointerId) return
		turn(v + (e.clientX - drag.x + drag.y - e.clientY) / TRAVEL)
		drag.x = e.clientX
		drag.y = e.clientY
	})
	for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
		el.addEventListener(ev, () => (drag = null))
	el.addEventListener(
		'wheel',
		(e) => {
			e.preventDefault()
			turn(v - e.deltaY / 1000)
		},
		{ passive: false },
	)
	el.addEventListener('keydown', (e) => {
		const to = {
			ArrowUp: v + 0.05,
			ArrowRight: v + 0.05,
			ArrowDown: v - 0.05,
			ArrowLeft: v - 0.05,
			Home: 0,
			End: 1,
		}[e.key]
		if (to === undefined) return
		// the arrows also switch instruments
		e.preventDefault()
		e.stopPropagation()
		turn(to)
	})
}
