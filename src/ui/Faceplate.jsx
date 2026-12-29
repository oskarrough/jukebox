// The faceplate: the whole of the bare instrument, the surface and the panel of keys under it.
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
	// Each control sits in a tray with what it belongs to: `owner` is 'surface' or 'sound'.
	const owned = (owner) => (instrument() ? hands.controls().filter((c) => c.owner === owner) : [])
	const set = (id, value) => hands.setControl(id, value)

	return (
		<div class="faceplate">
			<Surface
				onReady={(ready) => {
					hands = ready
					setInstrument(hands.instrument())
				}}
			/>
			<div class="keys">
				<div class={{ group: true, moulded: owned('surface').length > 0 }}>
					<SurfacePicker surface={instrument()?.surface ?? 'strum'} select={select} />
					<InstrumentControls controls={owned('surface')} set={set} />
				</div>
				<div class={{ group: true, moulded: owned('sound').length > 0 }}>
					<SoundPicker instrument={instrument()} select={select} />
					<InstrumentControls controls={owned('sound')} set={set} />
				</div>
				<Transport />
			</div>
		</div>
	)
}
