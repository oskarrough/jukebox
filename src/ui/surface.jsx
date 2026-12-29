// Jam's playing surfaces under the roll. Load on recovery or when a surface first shows,
// so a link to a score never waits for it.
import { createEffect, onSettled } from 'solid-js'
import { jb } from './state.js'
import './surface.css'

export function Surface(props) {
	let root
	let asked = false
	let gone = false
	let unmount
	createEffect(
		() => jb.view() === 'surface' || !!jb.recovery(),
		(needed) => {
			if (!needed || asked) return
			asked = true
			import('../../tools/play.js').then(({ mountSurface }) => {
				if (!gone) unmount = mountSurface(root, jb, props.onReady, props.tracks)
			})
		},
	)
	// One left running would go on playing, and save over the one that took its place.
	onSettled(() => () => {
		gone = true
		unmount?.()
	})
	return (
		<section class="surface" hidden={jb.view() !== 'surface'} ref={root}>
			<div class="deck">
				<div class="strip">
					<span id="surfaces" />
					<span class="k">
						<button type="button" id="instruments" data-inspect="Instruments" aria-description="See every instrument, here and in Jam.">
							Instruments ›
						</button>
					</span>
					<span class="k" id="sounds" />
					<span class="k">
						<button
							type="button"
							data-inspect="Mix"
							aria-pressed={String(jb.backing())}
							aria-description="Turn the song’s own tracks on or off."
							onClick={() => jb.setBacking((on) => !on)}
						>
							Backing
						</button>
					</span>
				</div>
				<div class="sheet">
					<canvas id="surface" data-inspect="Playing surface" />
					<div class="readout">
						<output id="position" data-inspect="Clock & beat" aria-description="The bar and beat you’re on." aria-live="off" />
						<div id="notes" />
						<div id="hands" role="group" aria-label="Your tracks" />
						<meter id="level" data-inspect="Mix" aria-label="Level" aria-description="How loud everything is together." value="0" />
					</div>
				</div>
				<div class="tools" id="edit">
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
				</div>
			</div>
			<aside id="inspector" aria-label="Inspector" />
		</section>
	)
}
