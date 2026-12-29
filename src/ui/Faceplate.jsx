// The faceplate: the whole of the bare instrument, from the controls over the surface to the keys under it.
// Everything else the page has is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { createSignal } from 'solid-js'
import { InstrumentControls } from './InstrumentControls.jsx'
import { SoundPicker } from './SoundPicker.jsx'
import { Surface } from './Surface.jsx'
import { SurfacePicker } from './SurfacePicker.jsx'
import { Transport } from './Transport.jsx'
import './faceplate.css'

export function Faceplate() {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	function select(changes) {
		if (!hands) return
		if (changes.sound) hands.audition(changes.sound)
		hands.select(changes)
		setInstrument(hands.instrument())
	}

	return (
		<div class="faceplate">
			<InstrumentControls controls={instrument() ? hands.controls() : []} set={(id, value) => hands.setControl(id, value)} />
			<Surface
				onReady={(ready) => {
					hands = ready
					setInstrument(hands.instrument())
				}}
			/>
			<div class="keys">
				<SurfacePicker surface={instrument()?.surface ?? 'strum'} select={select} />
				<SoundPicker instrument={instrument()} select={select} />
				<Transport />
			</div>
		</div>
	)
}
