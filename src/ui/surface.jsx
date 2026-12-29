// Jam's playing surfaces under the roll. Load on recovery or when a surface first shows,
// so a link to a score never waits for it.
import { createEffect, createSignal, onSettled, Show } from 'solid-js'
import { Faceplate } from './faceplate.jsx'
import { jb } from './state.js'
import './surface.css'

export function Surface(props) {
	let root
	const [hands, setHands] = createSignal(null)
	const [inspecting, setInspecting] = createSignal(() => !props.home)
	// A failed drop only applies to that instrument, not to the next track or sound.
	const [error, setError] = createSignal(() => {
		hands()?.instrument()
		return ''
	})
	function inspect() {
		setInspecting(true)
		onSettled(() => {
			if (matchMedia('(max-width: 940px)').matches) root.querySelector('aside').scrollIntoView({ block: 'nearest' })
		})
	}
	function toggleInspector() {
		if (!inspecting()) return inspect()
		hands()?.closeInspector()
		if (!props.home) jb.setPanel(null)
		setInspecting(false)
	}
	async function loadClip(files) {
		setError('')
		try {
			await hands().loadClip(files)
		} catch (err) {
			setError(err.message)
		}
	}
	function drop(e) {
		if (!e.dataTransfer.files.length) return
		e.preventDefault()
		if (!props.home || !hands()) return
		const track = e.target.closest('[data-track]')
		if (track) hands().focus(Number(track.dataset.track))
		loadClip([...e.dataTransfer.files])
	}
	let asked = false
	let gone = false
	let unmount
	createEffect(
		() => jb.view() === 'surface' || !!jb.recovery(),
		(needed) => {
			if (!needed || asked) return
			asked = true
			import('../../tools/play.js').then(({ mountSurface }) => {
				if (!gone) unmount = mountSurface(root, jb, setHands, props.tracks, inspect)
			})
		},
	)
	// One left running would go on playing, and save over the one that took its place.
	onSettled(() => () => {
		gone = true
		unmount?.()
	})
	return (
		<section class="surface" hidden={jb.view() !== 'surface'} ref={root} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
			<div class="faceplate">
				<Show when={hands()} keyed>
					{(ready) => (
						<Faceplate
							hands={ready}
							home={props.home}
							pair={props.pair}
							onPick={props.onPick}
							loadClip={props.home ? loadClip : undefined}
							error={error()}
						/>
					)}
				</Show>
				<span class="k options">
					<Show when={jb.song()?.voices.length}>
						<button
							type="button"
							data-inspect="Mix"
							aria-pressed={String(jb.backing())}
							aria-description="Turn the song’s own tracks on or off."
							onClick={() => jb.setBacking((on) => !on)}
						>
							Backing
						</button>
					</Show>
					<button type="button" popovertarget="edit" aria-description="Drawing tools and help">
						Tools
					</button>
					<button type="button" aria-pressed={String(inspecting())} aria-controls="inspector" onClick={toggleInspector}>
						Inspector
					</button>
				</span>
				<div class="tools pop" id="edit" popover>
					<span id="help" />
					<span class="k" id="stepTools" hidden>
						<button
							type="button"
							id="fog"
							data-inspect="Fog"
							aria-pressed="false"
							aria-description="Paint fog over notes so they play less often."
						>
							Fog
						</button>
						<button
							type="button"
							id="erase"
							data-inspect="Playing surface"
							aria-pressed="false"
							aria-description="Rub out what you drew, or just the fog while Fog is on. Holding Shift does the same."
						>
							Erase
						</button>
					</span>
					<span class="k">
						<button
							type="button"
							id="example"
							data-inspect="Track"
							aria-description="Fill the empty surface with a drawing you can change."
						>
							Try an example
						</button>
					</span>
					<span class="k">
						<button type="button" id="clear" data-inspect="Track" />
					</span>
					<span class="k">
						<button
							type="button"
							data-inspect="Instruments"
							onClick={(e) => {
								e.currentTarget.closest('[popover]').hidePopover()
								hands()?.inspect('Instruments')
							}}
						>
							Instruments ›
						</button>
					</span>
				</div>
			</div>
			<div class="deck">
				<output id="quiet" />
				<div class="sheet">
					<canvas id="surface" data-inspect="Playing surface" />
					<div class="readout">
						<output id="position" data-inspect="Clock & beat" aria-description="The bar and beat you’re on." aria-live="off" />
						<div id="notes" />
						<meter id="level" data-inspect="Mix" aria-label="Level" aria-description="How loud everything is together." value="0" />
					</div>
				</div>
			</div>
			<aside hidden={!inspecting()} id="inspector" aria-label="Inspector" />
		</section>
	)
}
