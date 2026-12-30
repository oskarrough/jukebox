// What shapes the next note: only what the surface answers to, or only what the sound does. Either can be nothing.
import { For, Match, Show, Switch } from 'solid-js'
import { clamp } from '../../jam/src/instruments/lib/util.js'
import { jb } from './state.js'

// What each control is called and does. How it looks follows from its kind alone, so a new one works
// before it has words here.
const words = {
	swing: { label: 'Swing', does: 'Play the offbeats later, by this much of a step', show: (v) => `${Math.round(v * 100)}%` },
	octave: { label: 'Octave', does: 'Move the notes up or down by octaves', show: (v) => (v > 0 ? `+${v}` : `${v}`.replace('-', '−')) },
	range: { label: 'Range', does: 'Spread the pitches over more or fewer scale steps' },
	length: {
		label: 'String length',
		does: 'Let the strings out until every pluck comes back as an echo, and reel them in while they ring. The marks put the lowest string’s echo on the beat.',
	},
	decay: { label: 'Length', does: 'How long each note lasts', show: (v) => `${v.toFixed(2)} s` },
	seed: { label: 'Seed', does: 'Change the flight paths without moving the wires' },
	trails: { label: 'Trails', does: 'Show the flight paths without changing what plays' },
	snap: { label: 'Snap', does: 'Keep the notes on the steps' },
	outer: { label: 'Outer', does: 'Teeth on the outer gear' },
	middle: { label: 'Middle', does: 'Teeth on the middle gear' },
	inner: { label: 'Inner', does: 'Teeth on the inner gear' },
	life: { label: 'Life', does: 'Loops before a spark dies out. Zero keeps it alight.', show: (v) => (v ? `${v}` : '∞') },
	pump: { label: 'Pump', does: 'How much the held chord dips on each beat', show: (v) => `${Math.round(v * 100)}%` },
	crackle: { label: 'Crackle', does: 'The hiss between sparks', show: (v) => `${Math.round(v * 100)}%` },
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
	bow: {
		label: 'Bow',
		does: 'How the bow moves through each stroke',
		options: { normal: 'Steady stroke', rise: 'Start gently and build', fall: 'Start strong and ease off', swell: 'Build, then ease off' },
	},
	pluck: {
		label: 'Pluck',
		does: 'Where the finger pulls the string',
		options: { bridge: 'Close to the bridge', normal: 'The original pluck', neck: 'Over the fingerboard' },
	},
	motor: {
		label: 'Motor',
		does: 'How fast the vibraphone shimmers',
		options: {
			off: 'No tremolo',
			slow: '2 pulses a second',
			normal: 'The original shimmer, about 5 pulses a second',
			fast: '8 pulses a second',
		},
	},
	tone: {
		label: 'Tone',
		does: 'How bright the piano sounds',
		options: { mellow: 'Round and dark', normal: 'The original tone', bright: 'More treble in the strike' },
	},
	pickup: {
		label: 'Pickup',
		does: 'Where the tine rests against the magnetic field',
		options: { warm: 'Further off the pickup axis', normal: 'The original position', bark: 'Near the axis for a sharper bite' },
	},
	strike: {
		label: 'Strike',
		does: 'Where the stick lands on the head',
		options: { centre: 'Middle of the head', normal: 'The original strike', rim: 'By the rim, more ring' },
	},
	zone: {
		label: 'Strike',
		does: 'Where the stick lands on the ride cymbal',
		options: { bow: 'Play the broad slope of the cymbal', bell: 'Strike the raised centre for a clearer ping' },
	},
	stroke: {
		label: 'Stroke',
		does: 'How the wire brush touches the drumhead',
		options: { tap: 'Tap and lift', sweep: 'Sweep once for the length of the note' },
	},
	articulation: {
		label: 'Hi-hat',
		does: 'How to play the next hit on this pair of cymbals',
		options: {
			closed: 'Strike the cymbals held together',
			open: 'Strike them apart and let them ring',
			foot: 'Close them with the pedal alone, stopping the ring',
		},
	},
	pedal: {
		label: 'Pedal',
		does: 'How fast the felt beater hits the head',
		options: { light: 'Ease off each hit', normal: 'As drawn', hard: 'Drive the beater harder' },
	},
	pick: {
		label: 'Strings',
		does: 'What the strings are, and how low they lie',
		options: {
			nylon: 'Round and soft',
			steel: 'The same guitar, picked brighter',
			flamenco: 'Nylon set low: dig in and it buzzes on the frets',
		},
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
	const show = (v) => props.of.text ?? word().show?.(v) ?? String(v)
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
		const along = clamp((e.clientX - grab.at - well.left) / (well.width - grab.width), 0, 1)
		props.set(+(min + Math.round((along * (max - min)) / step) * step).toFixed(4))
	}
	return (
		<Switch
			fallback={
				<label class="control" aria-description={word().does}>
					<span>{word().label}</span>
					<span
						class={['k moulded slide', { long: !!props.of.rests }]}
						style={{ '--v': (props.of.value - props.of.min) / (props.of.max - props.of.min) }}
						onPointerDown={press}
						onPointerMove={drag}
						onLostPointerCapture={() => (grab = null)}
					>
						<For each={props.of.rests ?? []}>{(at) => <i style={{ '--v': at }} />}</For>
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
								const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
								if (way && props.of.rests) {
									e.preventDefault()
									const to = clamp(props.of.value + way * 0.025, props.of.min, props.of.max)
									return props.set(+to.toFixed(4))
								}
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
					<span class="seg moulded">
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

export function InstrumentControls(props) {
	return (
		<Show when={props.controls.length}>
			<div
				class="instrument-controls"
				data-inspect={props.controls[0].owner === 'surface' ? 'Playing surface' : 'Sound'}
				role="group"
				aria-label={props.controls[0].owner === 'surface' ? 'Surface controls' : 'Sound controls'}
			>
				<For each={props.controls} keyed={(c) => c.id}>
					{(c) => <Control of={c()} set={(value) => props.set(c().id, value)} />}
				</For>
			</div>
		</Show>
	)
}
