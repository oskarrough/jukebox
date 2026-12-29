// The faceplate: the whole of the bare instrument, the surface and the panel of keys under it.
// Everything else the page has is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Show, createSignal } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { InstrumentControls } from './InstrumentControls.jsx'
import { SoundPicker } from './SoundPicker.jsx'
import { Surface } from './Surface.jsx'
import { Glyph, SurfacePicker } from './SurfacePicker.jsx'
import { Transport } from './Transport.jsx'
import './faceplate.css'

// `tracks`: the preview with two of them, at /?tracks.
export function Faceplate(props) {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	// What each track plays, and which one is under your hands: the surface, sound and controls are its.
	const [tracks, setTracks] = createSignal([])
	function show() {
		setInstrument(hands.instrument())
		setTracks(hands.tracks())
	}
	function focus(i) {
		hands.focus(i)
		show()
	}
	function select(changes) {
		if (!hands) return
		if (changes.sound) hands.audition(changes.sound)
		hands.select(changes)
		show()
	}
	// Each control sits beside what it belongs to: `owner` is 'surface' or 'sound'.
	const owned = (owner) => (instrument() ? hands.controls().filter((c) => c.owner === owner) : [])
	const set = (id, value) => hands.setControl(id, value)

	return (
		<div class="faceplate">
			<Surface
				onReady={(ready) => {
					hands = ready
					show()
				}}
				tracks={props.tracks}
			/>
			<div class="keys">
				<Show when={tracks().length > 1}>
					<div class="seg moulded tracks" role="group" aria-label="Track">
						<For each={tracks()} keyed={false}>
							{(track, i) => (
								<button
									type="button"
									aria-label={`Track ${i + 1}: ${registry.get(track().surface).name}`}
									aria-pressed={String(track().focused)}
									aria-description="Play and change this track. The other one keeps going."
									onClick={() => focus(i)}
								>
									<Glyph of={registry.get(track().surface)} />
									{i + 1}
								</button>
							)}
						</For>
					</div>
				</Show>
				<div class="group">
					<SurfacePicker surface={instrument()?.surface ?? 'strum'} select={select} />
					<InstrumentControls controls={owned('surface')} set={set} />
				</div>
				<div class="group">
					<SoundPicker instrument={instrument()} select={select} />
					<InstrumentControls controls={owned('sound')} set={set} />
				</div>
				<Transport />
			</div>
		</div>
	)
}
