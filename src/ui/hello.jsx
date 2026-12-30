// What the top bar's "?" opens: the way to /about for someone new, and help with what's in front of them. How to
// write a score is beside the score (guide.jsx).
import { Show, createSignal } from 'solid-js'
import { jb } from './state.js'

// The surface or table on screen already says what it is and how to play it, for screen readers: "Steps. Tap or drag…"
function inFront() {
	const shown = [...document.querySelectorAll('#surface, #table > .machine')].find((canvas) => canvas.clientWidth)
	const [, name, how] = /^(.+?)\. (.+)$/s.exec(shown?.ariaLabel ?? '') ?? []
	return name ? { name, how } : null
}

export function Hello() {
	let pop
	const [front, setFront] = createSignal(null)
	return (
		<div id="hello" class="pop hello" popover ref={pop} onBeforeToggle={(e) => e.newState === 'open' && setFront(inFront())}>
			<span class="k wobbly">
				{/* Its own tab, so nothing you've drawn or typed here is put away. The song stops where it is. */}
				<a href="/about" target="_blank" rel="opener" onClick={() => jb.live() && jb.toggle()}>
					New here? See what this is →
				</a>
			</span>
			<Show when={front()}>
				{(it) => (
					<>
						<h3>{it().name}</h3>
						<p>{it().how}</p>
						<p>Press Play and your drawing goes round with the song. It’s saved in this browser as you go.</p>
					</>
				)}
			</Show>
			<Show when={jb.view() === 'score'}>
				<h3>Score</h3>
				<p>This is the song, as text. Press Play, change a note and you’ll hear it.</p>
				<span class="k wobbly">
					<button
						type="button"
						onClick={() => {
							pop.hidePopover()
							jb.setGuide(true)
						}}
					>
						How to write a song
					</button>
				</span>
			</Show>
		</div>
	)
}
