// The bare instrument: the surface, what you play on it with, and Play. Everything else the page has
// is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Repeat, Show, createSignal } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { drumRows } from '../../tools/surfaces.js'
import { GROUPS } from '../instruments.js'
import { jb } from './state.js'
import { SURFACES, Surface } from './Surface.jsx'
import { Play, Volume } from './TopBar.jsx'
import './faceplate.css'

// oxlint-disable-next-line solid/no-innerhtml -- the glyphs are Jam's own source
const Glyph = (props) => <svg class="glyph" viewBox="0 0 32 32" aria-hidden="true" innerHTML={registry.get(props.of).glyph} />

export function Faceplate() {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	const surface = () => instrument()?.surface ?? 'strum'
	const sound = () => instrument()?.sound().inst ?? 'guitar'
	const drums = () => surface() === 'drums'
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
				<span class="k">
					<button type="button" popovertarget="pick-surface" aria-description="Change surface">
						<Glyph of={surface()} />
						{registry.get(surface()).name}
					</button>
				</span>
				<span class="k">
					<button type="button" popovertarget="pick-sound" aria-description="Change sound">
						{drums()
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
			<div id="pick-surface" class="pop pick" popover>
				<div class="seg">
					<For each={SURFACES}>
						{([id, name, does]) => (
							<button
								type="button"
								aria-pressed={String(surface() === id)}
								aria-description={does}
								onClick={(e) => {
									choose({ surface: id })
									e.currentTarget.closest('[popover]').hidePopover()
								}}
							>
								<Glyph of={id} />
								{name}
							</button>
						)}
					</For>
				</div>
			</div>
			{/* It stays open as you try sounds; playing the surface puts it away. */}
			<div
				id="pick-sound"
				class="pop pick"
				popover
				onToggle={(e) => e.currentTarget.querySelector('.sounds [aria-pressed="true"]')?.scrollIntoView({ block: 'center' })}
			>
				<Show when={drums()}>
					<div class="seg rows">
						<For each={drumRows.map((r, row) => ({ ...r, row })).toReversed()}>
							{({ mark, name, row }) => (
								<button
									type="button"
									aria-pressed={String(instrument().row === row)}
									aria-description={`${name} row`}
									onClick={() => choose({ row })}
								>
									{mark} {instrument().rows[row].inst}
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
