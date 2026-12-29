// The bare instrument: the surface, what you play on it with, and Play. Everything else the page has
// is still there at /jukebox. It's the same Surface, clock and synth, with less showing.
import { For, Match, Repeat, Show, Switch, createSignal } from 'solid-js'
import { clamp } from '../../jam/src/instruments/lib/util.js'
import { rowLayout, rowLabel } from '../../tools/surfaces.js'
import { GROUPS } from '../instruments.js'
import { jb } from './state.js'
import { SurfacePicker } from './SurfacePicker.jsx'
import { Surface } from './Surface.jsx'
import { Play, Volume } from './TopBar.jsx'
import './faceplate.css'

// What each control is called and does. How it looks follows from its kind alone, so a new one works
// before it has words here.
const words = {
	swing: { label: 'Swing', does: 'Play the offbeats later, by this much of a step', show: (v) => `${Math.round(v * 100)}%` },
	octave: { label: 'Octave', does: 'Move the notes up or down by octaves', show: (v) => (v > 0 ? `+${v}` : `${v}`.replace('-', '−')) },
	range: { label: 'Range', does: 'Spread the pitches over more or fewer scale steps' },
	decay: { label: 'Length', does: 'How long each note lasts', show: (v) => `${v.toFixed(2)} s` },
	snap: { label: 'Snap', does: 'Keep the notes on the steps' },
	outer: { label: 'Outer', does: 'Teeth on the outer gear' },
	middle: { label: 'Middle', does: 'Teeth on the middle gear' },
	inner: { label: 'Inner', does: 'Teeth on the inner gear' },
	breath: {
		label: 'Breath',
		does: 'How the breath moves through each note',
		options: {
			normal: 'Breathe evenly through the note',
			rise: 'Start soft and blow harder',
			fall: 'Start strong and ease off',
			swell: 'Blow harder, then ease off',
		},
	},
	pick: {
		label: 'Pick',
		does: 'How brightly the strings are picked',
		options: { nylon: 'Round and soft', steel: 'The same guitar, picked brighter' },
	},
}

// A key for each choice, when there are few enough to see at once.
function choices({ options, min, max, step }) {
	if (options) return options
	return step === 1 && max - min < 5 ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : null
}

// On or off is a key, a few choices are a row of keys, and anything finer is a key that slides, with its value on it.
function Control(props) {
	const word = () => words[props.of.name] ?? { label: props.of.name }
	const show = (v) => word().show?.(v) ?? String(v)
	// The key moves from where you take hold of it; press the well and it comes to you. The range input
	// under it is for the keyboard and screen readers.
	let grab = null
	function press(e) {
		if (e.button !== 0 || grab) return
		const face = e.currentTarget.querySelector('.face').getBoundingClientRect()
		const held = e.clientX >= face.left && e.clientX <= face.right
		grab = { id: e.pointerId, width: face.width, at: held ? e.clientX - face.left : face.width / 2 }
		e.currentTarget.setPointerCapture(e.pointerId)
		if (!held) drag(e)
	}
	function drag(e) {
		if (grab?.id !== e.pointerId) return
		const { min, max, step } = props.of
		const well = e.currentTarget.getBoundingClientRect()
		const along = clamp((e.clientX - grab.at - well.left - 3) / (well.width - 6 - grab.width), 0, 1)
		props.set(+(min + Math.round((along * (max - min)) / step) * step).toFixed(4))
	}
	return (
		<Switch
			fallback={
				<label class="control" aria-description={word().does}>
					<span>{word().label}</span>
					<span
						class="k slide"
						style={{ '--v': (props.of.value - props.of.min) / (props.of.max - props.of.min) }}
						onPointerDown={press}
						onPointerMove={drag}
						onLostPointerCapture={() => (grab = null)}
					>
						<input
							type="range"
							min={props.of.min}
							max={props.of.max}
							step={props.of.step}
							value={props.of.value}
							aria-valuetext={show(props.of.value)}
							aria-description={word().does}
							onInput={(e) => props.set(e.currentTarget.valueAsNumber)}
							onKeyDown={(e) => {
								// The page leaves Space to inputs, but a slider has no use for it.
								if (e.key !== ' ' || e.repeat) return
								e.preventDefault()
								jb.toggle()
							}}
						/>
						<span class="face" aria-hidden="true">
							{show(props.of.value)}
						</span>
					</span>
				</label>
			}
		>
			<Match when={typeof props.of.value === 'boolean'}>
				<span class="k">
					<button
						type="button"
						aria-pressed={String(props.of.value)}
						aria-description={word().does}
						onClick={() => props.set(!props.of.value)}
					>
						{word().label}
					</button>
				</span>
			</Match>
			<Match when={choices(props.of)}>
				<div class="control" role="group" aria-label={word().label} aria-description={word().does}>
					<span aria-hidden="true">{word().label}</span>
					<span class="seg">
						<For each={choices(props.of)}>
							{(v) => (
								<button
									type="button"
									aria-pressed={String(props.of.value === v)}
									aria-description={word().options?.[v]}
									onClick={() => props.set(v)}
								>
									{show(v)}
								</button>
							)}
						</For>
					</span>
				</div>
			</Match>
		</Switch>
	)
}

export function Faceplate() {
	// The surface's own controls, once it has loaded, and the instrument they last left it with.
	let hands
	const [instrument, setInstrument] = createSignal(null)
	const surface = () => instrument()?.surface ?? 'strum'
	const sound = () => instrument()?.sound().inst ?? 'guitar'
	const layout = () => rowLayout(surface())
	// Only what this surface and this sound answer to, which can be nothing.
	const controls = () => (instrument() ? hands.controls() : [])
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
			<Show when={controls().length}>
				<div class="controls" role="group" aria-label="Shape the next note">
					<For each={controls()} keyed={(c) => c.id}>
						{(c) => <Control of={c()} set={(value) => hands.setControl(c().id, value)} />}
					</For>
				</div>
			</Show>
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
