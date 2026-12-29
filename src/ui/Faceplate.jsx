// The bare instrument: the surface, what you play on it with, and Play. Everything else the page has
// is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Repeat, Show, createSignal } from 'solid-js'
import { rowLayout, rowLabel } from '../../tools/surfaces.js'
import { GROUPS } from '../instruments.js'
import { jb } from './state.js'
import { SurfacePicker } from './SurfacePicker.jsx'
import { Surface } from './Surface.jsx'
import { Play, Volume } from './TopBar.jsx'
import './faceplate.css'

export function Faceplate() {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	const surface = () => instrument()?.surface ?? 'strum'
	const sound = () => instrument()?.sound().inst ?? 'guitar'
	const layout = () => rowLayout(surface())
	function choose(changes) {
		if (!hands) return
		if (changes.sound) hands.audition(changes.sound)
		hands.select(changes)
		setInstrument(hands.instrument())
	}
	// A drawing is four bars, once round the loop.
	const bar = () => (jb.live() ? Math.floor((jb.pos() / jb.length(jb.song())) * 4) : -1)

	return (
		<>
			<Surface
				onReady={(ready) => {
					hands = ready
					setInstrument(hands.instrument())
				}}
			/>
			<div class="faceplate">
				<SurfacePicker surface={surface()} select={choose} />
				<span class="k">
					<button type="button" popovertarget="pick-sound" aria-description="Change sound">
						{layout()
							? instrument()
									.rows.map((v) => v.inst)
									.join(' ')
							: sound()}
					</button>
				</span>
				<span class="bars" aria-hidden="true">
					<Repeat count={4}>{(i) => <i class={{ lit: bar() === i }} />}</Repeat>
				</span>
				<Volume saveAs="jukebox:bare-volume" />
				<Play />
			</div>
			{/* It stays open as you try sounds; playing the surface puts it away. */}
			<div
				id="pick-sound"
				class="pop pick"
				popover
				onToggle={(e) => e.currentTarget.querySelector('.sounds [aria-pressed="true"]')?.scrollIntoView({ block: 'center' })}
			>
				<Show when={layout()}>
					<div class="seg rows">
						<For each={[2, 1, 0]}>
							{(row) => (
								<button
									type="button"
									aria-pressed={String(instrument().row === row)}
									aria-description={rowLabel(surface(), row)}
									onClick={() => choose({ row })}
								>
									{surface() === 'gears' ? layout()[row].name : layout()[row].mark} {instrument().rows[row].inst}
								</button>
							)}
						</For>
					</div>
				</Show>
				<div class="sounds">
					<For each={GROUPS}>
						{([group, list]) => (
							<>
								<h3>{group}</h3>
								<div class="seg">
									<For each={list}>
										{([inst, does]) => (
											<button
												type="button"
												aria-pressed={String(sound() === inst)}
												aria-description={does}
												onClick={() => choose({ sound: { inst } })}
											>
												{inst}
											</button>
										)}
									</For>
								</div>
							</>
						)}
					</For>
				</div>
			</div>
		</>
	)
}
