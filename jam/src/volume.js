// The volume dial: how loud everything is for you. It stays on this device; nobody else's changes.
// Pressing it opens a tray with a fader, which stays for as long as you drag; a tap leaves it open.
// The jukebox's top bar uses it too, so it only sets --v, .open and the aria values, and each page draws them.

const TRAVEL = 160 // px of drag from silent to full, and the width of the fader's slot

export function createVolume(el, set, key = 'roughjam.volume') {
	const tray = document.createElement('span'),
		slot = document.createElement('span'),
		num = document.createElement('b')
	tray.className = 'tray'
	slot.className = 'slot'
	tray.append(slot, num)
	el.append(tray)

	let v = 1,
		drag = null,
		linger = 0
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
		num.textContent = pct
	}
	const turn = (to) => {
		v = Math.max(0, Math.min(1, to))
		show()
		try {
			localStorage.setItem(key, v.toFixed(3))
		} catch {}
	}
	const open = (on) => {
		clearTimeout(linger)
		linger = 0
		el.classList.toggle('open', on)
	}
	// the wheel and the keys have no release, so the tray goes a moment after the last of them
	const peek = () => {
		if (drag || (el.classList.contains('open') && !linger)) return
		open(true)
		linger = setTimeout(open, 900, false)
	}
	show()

	el.addEventListener('pointerdown', (e) => {
		if (e.button !== 0 || drag) return
		el.setPointerCapture(e.pointerId)
		const inTray = tray.contains(e.target)
		const stay = !el.classList.contains('open') || !!linger
		drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0, inTray, stay }
		open(true)
		if (slot.contains(e.target)) turn((e.clientX - slot.getBoundingClientRect().left) / TRAVEL)
	})
	// right or up is louder; past an end, turning back answers at once
	el.addEventListener('pointermove', (e) => {
		if (drag?.id !== e.pointerId) return
		const d = e.clientX - drag.x + drag.y - e.clientY
		drag.far += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y)
		drag.x = e.clientX
		drag.y = e.clientY
		turn(v + d / TRAVEL)
	})
	for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
		el.addEventListener(ev, (e) => {
			if (drag?.id !== e.pointerId) return
			// a drag from the dial closes it, a tap leaves it open or puts it away; the tray's own fader stays
			open(drag.inTray || (drag.far < 4 && drag.stay))
			drag = null
		})
	addEventListener('pointerdown', (e) => !el.contains(e.target) && open(false), true)
	el.addEventListener('blur', () => open(false))
	el.addEventListener(
		'wheel',
		(e) => {
			e.preventDefault()
			turn(v - e.deltaY / 1000)
			peek()
		},
		{ passive: false },
	)
	el.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && el.classList.contains('open')) {
			e.stopPropagation()
			return open(false)
		}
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
		peek()
	})
}
