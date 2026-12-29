// The faceplate: the whole of the bare instrument, the surface and the panel of keys under it.
// Everything else the page has is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Show, createEffect, createSignal } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { playable, rowLayout } from '../../tools/surfaces.js'
import { INSTRUMENTS } from '../instruments.js'
import { PlusIcon } from './icons.jsx'
import { FACEPLATE_TRACKS } from './surface-draft.js'
import { InstrumentControls } from './instrument-controls.jsx'
import { SongList } from './song-list.jsx'
import { SoundPicker } from './sound-picker.jsx'
import { Surface } from './surface.jsx'
import { Glyph, SurfacePicker } from './surface-picker.jsx'
import { Transport } from './transport.jsx'
import './faceplate.css'

// The keys work on the track you hold. `tracks` only identifies a setup on an old link.
// `pair` is the surface and sound a link asks for, at /play/contour/flute. `onPick` hears what
// you chose by hand: the surface and its one sound, or null on a surface with a sound for each row.
export function Faceplate(props) {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	// What each track plays, and which one is under your hands: the surface, sound and controls are its.
	const [tracks, setTracks] = createSignal([])
	const [browsing, setBrowsing] = createSignal(false)
	const [error, setError] = createSignal('')
	function drop(e) {
		e.preventDefault()
		if (!hands || !e.dataTransfer.files.length) return
		const track = e.target.closest('[data-track]')
		if (track) focus(Number(track.dataset.track))
		loadClip([...e.dataTransfer.files])
	}
	async function loadClip(files) {
		try {
			await hands.loadClip(files)
			show()
		} catch (err) {
			setError(err.message)
		}
	}
	function show() {
		setError('')
		setInstrument(hands.instrument())
		setTracks(hands.tracks())
	}
	function focus(i) {
		hands.focus(i)
		show()
	}
	function addTrack() {
		hands.addTrack()
		show()
	}
	function deleteTrack() {
		const i = tracks().findIndex((track) => track.focused)
		const name = registry.get(tracks()[i].surface).name
		if (!window.confirm(`Delete track ${i + 1} (${name}) and all its drawings? This can’t be undone.`)) return
		hands.deleteTrack()
		show()
	}
	function select(changes) {
		if (!hands) return
		if (changes.sound) hands.audition(changes.sound)
		hands.select(changes)
		show()
		const now = hands.instrument()
		props.onPick?.(now.sample || rowLayout(now.surface) ? null : { surface: now.surface, sound: now.sound().inst })
	}
	// A link's surface and sound: shown without a sound, and not kept until you change something yourself.
	// Names the faceplate doesn't have leave it as you left it. What's showing already is left alone.
	function open({ surface, sound }) {
		if (!hands) return
		if (!playable.some((it) => it.id === surface) || !INSTRUMENTS.some((it) => it.name === sound)) return
		const now = hands.instrument()
		if (now.surface === surface && now.sound().inst === sound) return
		hands.open({ surface, sound: { inst: sound } })
		show()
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
			else if (was && hands) {
				hands.home()
				show()
			}
		},
	)
	// Each control sits beside what it belongs to: `owner` is 'surface' or 'sound'.
	const owned = (owner) => (instrument() ? hands.controls().filter((c) => c.owner === owner) : [])
	const set = (id, value) => hands.setControl(id, value)

	return (
		<div class="faceplate" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
			<Surface
				onReady={(ready) => {
					hands = ready
					show()
					if (asked) open(asked)
				}}
				tracks={props.tracks}
			/>
			<div class="keys">
				<span class="k wobbly">
					<button type="button" class={{ on: browsing() }} popovertarget="song-picker" aria-description="Open a song in the full jukebox">
						Songs
					</button>
				</span>
				<nav id="song-picker" aria-label="Songs" class="pop picker" popover onBeforeToggle={(e) => setBrowsing(e.newState === 'open')}>
					<Show when={browsing()}>
						<SongList onSong={props.onSong} />
					</Show>
				</nav>
				<Show when={tracks().length}>
					<div class="seg moulded tracks" role="group" aria-label="Track">
						<For each={tracks()} keyed={false}>
							{(track, i) => (
								<button
									type="button"
									data-track={i}
									aria-label={`Track ${i + 1}: ${registry.get(track().surface).name}`}
									aria-pressed={String(track().focused)}
									aria-description="Play and change this track. Other tracks keep going."
									onClick={() => focus(i)}
								>
									<Glyph of={registry.get(track().surface)} />
									{i + 1}
								</button>
							)}
						</For>
						<Show when={tracks().length < FACEPLATE_TRACKS.length}>
							<button type="button" aria-label="Add track" aria-description="Keep playing and start a blank track." onClick={addTrack}>
								<PlusIcon />
							</button>
						</Show>
						<Show when={tracks().length > 1}>
							<button type="button" aria-label="Delete selected track" title="Delete selected track" onClick={deleteTrack}>
								<svg viewBox="0 0 20 20" aria-hidden="true">
									<path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8.5 8v6m3-6v6" />
								</svg>
							</button>
						</Show>
					</div>
				</Show>
				<div class="group">
					<SurfacePicker surface={instrument()?.surface ?? 'strum'} select={select} />
					<InstrumentControls controls={owned('surface')} set={set} />
				</div>
				<div class="group">
					<SoundPicker instrument={instrument()} select={select} loadClip={loadClip} />
					<Show when={error()}>
						<output role="alert">{error()}</output>
					</Show>
					<InstrumentControls controls={owned('sound')} set={set} />
				</div>
				<Transport />
			</div>
		</div>
	)
}
