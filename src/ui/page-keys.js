// Page-wide playback shortcuts (Space outside inputs, Cmd/Ctrl+Enter anywhere).
export function pageKeydown(e, toggle) {
	if (e.defaultPrevented || e.altKey) return
	const mod = e.metaKey || e.ctrlKey
	const typing = e.target.closest?.('textarea, input, select, [contenteditable="true"]')
	if ((mod && !e.shiftKey && e.key === 'Enter') || (!mod && e.key === ' ' && !typing)) {
		e.preventDefault()
		toggle()
	}
}
