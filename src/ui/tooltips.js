import './tooltips.css'

// Give icon buttons an aria-label and controls with extra help an aria-description, not a title.
// The popover only mirrors that text; the control still owns it when nothing is showing.
export function tooltips() {
	const tip = document.createElement('div')
	tip.className = 'kit-tip'
	tip.popover = 'manual'
	tip.ariaHidden = 'true'
	document.body.append(tip)

	let control, timer
	let byPointer = false
	const copy = new MutationObserver(update)
	const visibility = new IntersectionObserver(([entry]) => {
		if (entry.target === control && !entry.isIntersecting) hide()
	})

	function hide() {
		clearTimeout(timer)
		copy.disconnect()
		visibility.disconnect()
		tip.hidePopover()
		control = null
	}

	function update() {
		const text = control.ariaDescription || control.ariaLabel
		if (!text || control.closest('[title]') || !control.isConnected) return hide()
		tip.textContent = text
	}

	function show() {
		update()
		if (!control) return
		copy.observe(control, { attributeFilter: ['aria-description', 'aria-label', 'title'] })
		visibility.observe(control)
		tip.showPopover({ source: control })
	}

	const events = new AbortController()
	const { signal } = events
	const on = (type, fn) => document.addEventListener(type, fn, { capture: true, signal })
	const owner = (el) => el?.closest?.('[aria-description], button[aria-label], a[aria-label]')
	on('pointerover', (e) => {
		if (e.pointerType === 'touch' || e.buttons) return
		const next = owner(e.target)
		if (!next || next === owner(e.relatedTarget)) return
		hide()
		control = next
		timer = setTimeout(show, 450)
	})
	on('pointerout', (e) => {
		if (control && owner(e.target) === control && owner(e.relatedTarget) !== control) hide()
	})
	on('pointerdown', () => {
		byPointer = true
		hide()
	})
	on('keydown', (e) => {
		byPointer = false
		if (e.key === 'Escape') hide()
	})
	on('focusin', (e) => {
		// Text inputs match :focus-visible even on a tap.
		if (byPointer || !e.target.matches(':focus-visible')) return
		hide()
		control = owner(e.target)
		// Escape returns focus while a picker is still closing. Let it finish before opening its tip.
		if (control) timer = setTimeout(show, 0)
	})
	on('focusout', hide)
	window.addEventListener('blur', hide, { signal })
	return () => {
		events.abort()
		hide()
		tip.remove()
	}
}
