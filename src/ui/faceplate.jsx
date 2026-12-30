// The track in hand, its surface, sound and the controls that shape the next note.
import { For, Show, createEffect } from 'solid-js'
import { registry } from '../surfaces/index.js'
import { playable, rowLayout } from '../../tools/surfaces.js'
import { INSTRUMENTS } from '../instruments.js'
import { PlusIcon } from './icons.jsx'
import { FACEPLATE_TRACKS } from './surface-draft.js'
import { Robots } from './robots.jsx'
import { InstrumentControls } from './instrument-controls.jsx'
import { SoundPicker } from './sound-picker.jsx'
import { Glyph, SurfacePicker } from './surface-picker.jsx'
import './faceplate.css'

export function Faceplate(props) {
	const instrument = () => props.hands.instrument()
	const tracks = () => props.hands.tracks()
	function deleteTrack() {
		const i = tracks().findIndex((track) => track.focused)
		const name = registry.get(tracks()[i].surface).name
		if (!window.confirm(`Delete track ${i + 1} (${name}) and all its drawings? This can’t be undone.`)) return
		props.hands.deleteTrack()
	}
	function select(changes) {
		if (changes.sound) props.hands.audition(changes.sound)
		props.hands.select(changes)
		const now = props.hands.instrument()
		props.onPick?.(now.sample || rowLayout(now.surface) ? null : { surface: now.surface, sound: now.sound().inst })
	}
	// A link's surface and sound: shown without a sound, and not kept until you change something yourself.
	// Names the faceplate doesn't have leave it as you left it. What's showing already is left alone.
	function open({ surface, sound }) {
		if (!playable.some((it) => it.id === surface) || !INSTRUMENTS.some((it) => it.name === sound)) return
		props.hands.open({ surface, sound: { inst: sound } })
	}
	let asked = null
	createEffect(
		() => props.pair,
		(pair) => {
			const was = asked
			asked = pair
			if (pair) open(pair)
			// A link left without a change goes back to what this browser keeps. After a change of your
			// own that's what is showing, and nothing moves.
			else if (was) props.hands.leaveLink()
		},
	)
	// Each control sits beside what it belongs to: `owner` is 'surface' or 'sound'.
	const owned = (owner) => props.hands.controls().filter((c) => c.owner === owner)
	const set = (id, value) => props.hands.setControl(id, value)

	return (
		<>
			<Show when={tracks().length}>
				<div class="seg moulded tracks" role="group" aria-label={props.loopjam ? 'Seats' : 'Track'} data-inspect="Tracks">
					<For each={tracks()} keyed={false}>
						{(track, i) => (
							<button
								type="button"
								data-track={i}
								disabled={Boolean(track().taken)}
								aria-label={
									props.loopjam
										? track().taken
											? `Seat ${i + 1}: ${registry.get(track().surface).name} (${track().taken})`
											: `Seat ${i + 1}: ${registry.get(track().surface).name}`
										: `Track ${i + 1}: ${registry.get(track().surface).name}`
								}
								aria-pressed={String(track().focused)}
								aria-description={
									track().taken
										? `${track().taken} is sitting here.`
										: track().robot
											? 'Take the robot’s seat. What it plays becomes yours.'
											: track().focused
												? 'Level, mute and kept loops'
												: props.loopjam
													? 'Sit down at this seat.'
													: 'Play and change this track. Other tracks keep going.'
								}
								aria-haspopup={track().focused ? 'dialog' : undefined}
								data-inspect={track().focused ? 'Track' : undefined}
								onClick={(e) => (track().focused ? props.hands.inspect('Track', undefined, e.currentTarget) : props.hands.focus(i))}
							>
								<Glyph of={registry.get(track().surface)} />
								{i + 1}
							</button>
						)}
					</For>
					<Show when={!props.loopjam && tracks().length < FACEPLATE_TRACKS.length}>
						<button
							type="button"
							aria-label="Add track"
							aria-description="Keep playing and start a blank track."
							onClick={() => props.hands.addTrack()}
						>
							<PlusIcon />
						</button>
					</Show>
					<Show when={!props.loopjam && tracks().length > 1}>
						<button type="button" aria-label="Delete selected track" onClick={deleteTrack}>
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8.5 8v6m3-6v6" />
							</svg>
						</button>
					</Show>
				</div>
			</Show>
			<Robots hands={props.hands} loopjam={props.loopjam} />
			<Show when={props.loopjam}>
				<div class="seg moulded seat-bars" role="group" aria-label="Seat loop length">
					<For each={[1, 2, 4, 8]}>
						{(n) => (
							<button
								type="button"
								aria-pressed={String(props.hands.bars() === n)}
								aria-label={`${n} ${n === 1 ? 'bar' : 'bars'}`}
								onClick={() => props.hands.setBars(n)}
							>
								{n}b
							</button>
						)}
					</For>
				</div>
			</Show>
			<div class="group">
				<SurfacePicker surface={instrument().surface} select={select} inspect={props.hands.inspect} />
				<InstrumentControls controls={owned('surface')} set={set} />
			</div>
			<div class="group">
				<SoundPicker instrument={instrument()} select={select} loadClip={props.loadClip} inspect={props.hands.inspect} />
				<Show when={props.error}>
					<output role="alert">{props.error}</output>
				</Show>
				<InstrumentControls controls={owned('sound')} set={set} />
				<span class="k wobbly name-instrument">
					<button
						type="button"
						aria-label="Named instruments"
						aria-description="Name this instrument or try one you saved"
						aria-haspopup="dialog"
						data-inspect="Instrument"
						onClick={(e) => props.hands.inspect('Instrument', undefined, e.currentTarget)}
					>
						<svg viewBox="0 0 20 20">
							<path d="M2.5 3h7l8 8-6.5 6.5-8.5-8z" />
							<circle cx="6.4" cy="6.6" r="1.1" />
						</svg>
					</button>
				</span>
			</div>
		</>
	)
}
