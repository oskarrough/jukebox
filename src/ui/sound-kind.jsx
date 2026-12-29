import { isPhysical } from '../dsp.js'
import './sound-kind.css'

export const soundKind = (inst) => (isPhysical(inst) ? 'Physical' : 'Synth')

// The full label doubles as the key to the little marks in the sound picker.
export function SoundKind(props) {
	const kind = () => props.label ?? soundKind(props.inst)
	return (
		<small class="sound-kind" data-kind={kind()}>
			{kind()}
		</small>
	)
}
