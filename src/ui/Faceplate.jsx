// The faceplate: the whole of the bare instrument, the surface and the panel of keys under it.
// Everything else the page has is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Show, createEffect, createSignal } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { defaultSound, playable, rowLayout } from '../../tools/surfaces.js'
import { INSTRUMENTS } from '../instruments.js'
import { InstrumentControls } from './InstrumentControls.jsx'
import { SoundPicker } from './SoundPicker.jsx'
import { Surface } from './Surface.jsx'
import { bareDraft } from './surfaceDraft.js'
import { Glyph, SurfacePicker } from './SurfacePicker.jsx'
import { Transport } from './Transport.jsx'
import './faceplate.css'

// `tracks`: the preview with two of them, at /?tracks. `pair`: the surface and sound a link asks for, at
// /play/contour/flute. `onPick` hears what you chose by hand: the surface and its one sound, or null on
// a surface with a sound for each row.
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
		const now = hands.instrument()
		props.onPick?.(rowLayout(now.surface) ? null : { surface: now.surface, sound: now.sound().inst })
	}
	// A link's surface and sound: shown without a sound, and not kept until you change something yourself.
	// Names the faceplate doesn't have leave it as you left it. What's showing already is left alone.
	function open({ surface, sound, row }) {
		if (!hands) return
		if (!playable.some((it) => it.id === surface) || !INSTRUMENTS.some((it) => it.name === sound)) return
		const now = hands.instrument()
		if (now.surface === surface && now.sound().inst === sound && (row ?? now.row) === now.row) return
		hands.open({ surface, row, sound: { inst: sound } })
		show()
	}
	// What this browser keeps for the faceplate: where to go back to when a link is left without a
	// change. After a change of your own it's what is showing, and nothing moves.
	function home() {
		const draft = bareDraft().draft
		const kept = draft?.tracks[draft.editing] ?? draft?.tracks[0]
		if (!kept) return { surface: 'strum', sound: defaultSound('strum') }
		const { surface, row, rows } = kept
		return { surface, row, sound: rowLayout(surface) ? rows[row] : (kept.sound ?? defaultSound(surface)) }
	}
	let asked = null
	createEffect(
		() => props.pair,
		(pair) => {
			const was = asked
			asked = pair
			if (pair) open(pair)
			else if (was) open(home())
		},
	)
	// Each control sits beside what it belongs to: `owner` is 'surface' or 'sound'.
	const owned = (owner) => (instrument() ? hands.controls().filter((c) => c.owner === owner) : [])
	const set = (id, value) => hands.setControl(id, value)

	return (
		<div class="faceplate">
			<Surface
				onReady={(ready) => {
					hands = ready
					show()
					if (asked) open(asked)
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
