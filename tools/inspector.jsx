import { render } from '@solidjs/web'
import { createEffect, createMemo, createSignal, For, Show, onSettled, untrack } from 'solid-js'
import { drumCell } from '../jam/src/instruments/drums.js'
import { segDist } from '../jam/src/instruments/lib/util.js'
import { instruments } from '../jam/src/instruments/index.js'
import { fliesOf, flyPos } from '../jam/src/instruments/swarm.js'
import { isPhysical } from '../src/dsp.js'
import { GROUPS, INSTRUMENTS } from '../src/instruments.js'
import { fromMidi, prefersFlats } from '../src/key.js'
import { DRUM, INST } from '../src/synth.js'
import { InstrumentControls } from '../src/ui/instrument-controls.jsx'
import { SoundKind, soundKind } from '../src/ui/sound-kind.jsx'
import { Glyph, SurfacePicker } from '../src/ui/surface-picker.jsx'
import { jamUrl } from '../src/ui/jam.js'
import { slug } from '../src/ui/slug.js'
import { jb } from '../src/ui/state.js'
import { chordAtStep, placeAt, WHOLE } from './backings.js'
import { rowPitch } from './instrument.js'
import { canTry, describe, fit, tryOn } from './named.js'
import { createShelf } from './named-store.js'
import { keep, underway, whyNotKeep } from './keep.js'
import { createAside } from './keep-aside.js'
import { readKept, writeKept } from './keep-store.js'
import { createWait } from './keep-wait.js'
import { differences, toScore } from './keep-score.js'
import { controlFits, drumLevels, drumRows, madeBy, playable, rowLayout, rowLabel, strumsOf } from './surfaces.js'
import { yours } from './take.js'
import './inspector.css'
import './keep.css'

const percent = (v) => `${Math.round(v * 100)}%`
const seconds = (v) => `${+v.toFixed(3)} s`
const coords = (line) => line.map((v) => v.toFixed(2)).join(', ')
const wire = (line) => `${coords(line.slice(0, 2))} → ${coords(line.slice(2))}`
const info = (voice) => INSTRUMENTS.find((i) => i.name === voice.inst)
const soundName = (voice) => (voice.inst === 'vibes' ? 'vibraphone' : voice.inst)

const physical = INSTRUMENTS.filter(({ name }) => isPhysical(name))

const inJam = instruments.filter((it) => !playable.includes(it))
const melodic = playable.filter((it) => !rowLayout(it.id))
const kits = playable.filter((it) => rowLayout(it.id))
const labels = {
	octave: 'Octave',
	range: 'Pitch range',
	decay: 'Note length',
	outer: 'Outer teeth',
	middle: 'Middle teeth',
	inner: 'Inner teeth',
	life: 'Life (loops)',
	crackle: 'Crackle',
	pump: 'Pump',
}
const settingsOf = (sheets) => Object.fromEntries(Object.values(sheets).map(({ id, params, count }) => [id, { ...params, drawn: count() }]))

// The engine owns the clock, the tracks and their sound. Only publish changes
// here, never schedule music (or redraw the inspector on every canvas frame).
export function mountInspector(root, model) {
	const { clock, degree, sounds } = model
	const [mine, setMine] = createSignal(model.mine.slice())
	const [yourTrack, setYourTrack] = createSignal(model.editing)
	const surfaces = () => yourTrack().surfaces
	// The backing: a whole song or one passage, its tracks and the take over it. It only changes from the Song page.
	const [tune, setTune] = createSignal(model.on)
	const song = () => tune().song
	const original = () => tune().original
	const whole = () => tune().passage === WHOLE
	const loop = () => song().loop
	const tracks = createMemo(() => [...tune().tracks, ...mine()])
	const pitch = (m) => fromMidi(m, prefersFlats(song().key))
	const [songs, setSongs] = createSignal(model.songs)
	const [now, update] = createSignal(0)
	// The section sounding now. In a passage it never changes.
	const groove = createMemo(() => placeAt(tune(), now()).section)
	const pass = () => 1 + placeAt(tune(), now()).turn
	// What's written in this section, and which tracks play at all.
	const here = () => tune().events.filter((e) => tune().sections[e.s] === groove())
	const events = (track) => here().filter((e) => tune().tracks[e.v] === track)
	const backing = createMemo(() => tune().tracks.filter((p, v) => tune().events.some((e) => e.v === v)))
	const position = (beat) => `${Math.floor(beat / groove().beats) + 1}.${(beat % groove().beats) + 1}`
	const beatAt = (time) => {
		const { section, at } = placeAt(tune(), time)
		return Math.floor((at / section.barDur) * section.beats)
	}
	// Bar.beat, and in a whole song the section it's in.
	const named = (section, beat) => (whole() ? `${section.name} ${position(beat)}` : position(beat))
	const spot = (time) => named(placeAt(tune(), time).section, beatAt(time))
	const chordAt = (time) => {
		const { section, at } = placeAt(tune(), time)
		return chordAtStep(section, Math.floor((at / section.barDur) * section.beats * section.steps))
	}
	const chordName = (time) => chordAt(time)?.sym ?? 'No chord'
	const harmony = () => [song().key.name, chordAt(now())?.sym].filter(Boolean).join(' · ')
	const backingLabel = (event) => event.m?.map(pitch).join(' ') ?? song().voices[event.v].inst
	const [peak, setPeak] = createSignal(0)
	const [selection, setSelection] = createSignal(model.editing.instrument)
	const on = () => selection().surface
	const row = () => selection().row
	const rows = () => selection().rows
	const layout = () => rowLayout(on())
	const sound = (id) => selection().sound(id)
	const soundLabel = () => (layout() ? `${layout()[row()].mark} ${sound().inst}` : soundName(sound()))
	const instrumentOf = (track) => (track === yourTrack() ? selection() : track.instrument)
	const instrument = (track = yourTrack()) => {
		const { rows, sound, surface } = instrumentOf(track)
		const split = rowLayout(surface) && !rows.every((voice) => voice === sound())
		return `${track.surfaces[surface].name} + ${split ? rows.toReversed().map(soundName).join(', ') : soundName(sound())}`
	}
	const [notes, setNotes] = createSignal([])
	const [gesture, setGesture] = createSignal(null)
	// The step in hand on the roll while the arrows would move it, as { track, step }.
	const [inHand, setInHand] = createSignal(null)
	const { swarm, steps, drums, strum } = model.editing.surfaces
	const [hand, setHand] = createSignal(strum.surface.state.hits.slice())
	const surfaceName = () => surfaces()[on()].name
	const [wires, setWires] = createSignal(swarm.surface.state.wires.slice())
	const [hits, setHits] = createSignal(drumLevels(drums.surface.state))
	const [cells, setCells] = createSignal(structuredClone(steps.surface.state.s))
	const [settings, setSettings] = createSignal(settingsOf(model.editing.surfaces))
	// Pages about surfaces you left stay open.
	function publish(sheets = surfaces()) {
		const { swarm, steps, drums, strum } = sheets
		setHits(drumLevels(drums.surface.state))
		setHand(strum.surface.state.hits.slice())
		setWires(swarm.surface.state.wires.slice())
		setCells(structuredClone(steps.surface.state.s))
		setSettings(settingsOf(sheets))
	}
	const [mix, setMix] = createSignal(model.mixState())
	// One loop per track and backing, for as long as the tab is open: { id, track, name, passage, take, score, crackle }.
	// After a reload each track still knows its own by id. A track that starts afresh has none.
	const before = model.mine.some((track) => track.kept?.length || track.resting) ? readKept() : { loops: [], copy: null }
	let held = before.loops.flatMap((k) => {
		const track = model.mine.find((track) => track.kept?.includes(k.id))
		return track ? [{ ...k, track }] : []
	})
	for (const track of model.mine) track.kept = held.filter((k) => k.track === track).map((k) => k.id)
	const [kept, setKept] = createSignal(held)
	// The ids a reload will bring back.
	const [safe, setSafe] = createSignal(held.map((k) => k.id))
	function holdOn(loops = held) {
		setKept((held = loops))
		for (const track of model.mine) track.kept = loops.filter((k) => k.track === track).map((k) => k.id)
		setSafe(writeKept({ loops, copy: aside.record }))
		model.rememberHere()
	}
	const [said, say] = createSignal(null)
	const keptHere = createMemo(() => kept().find((k) => k.track === yourTrack() && k.name === tune().name && k.passage === tune().passage))
	// Keep pressed part way through a breath, and the notes it goes by.
	let wait = null
	let heard = []
	const [waiting, setWaiting] = createSignal(null)
	const waitFor = (next) => setWaiting((wait = next))
	function stillWaiting(time = clock.elapsed()) {
		const state = wait?.state(heard, time, clock.playing)
		if (!wait || state === 'waiting') return
		waitFor(null)
		if (state === 'done') keepLoop()
		else say('The breath was cut off, so nothing was kept.')
	}
	function keepLoop() {
		const track = yourTrack()
		const { name, passage, song } = tune()
		const breath = underway(yours.take, track, song)
		if (breath) {
			say(null)
			return waitFor(createWait(track, breath))
		}
		const why = whyNotKeep(yours.take, track, song)
		say(why)
		if (why) return
		const take = keep(yours.take, track, song)
		const sparks = yours.take.events.some(({ source: n }) => n.track === track && n.surface === 'embers')
		const crackle = sparks && track.surfaces.embers.params.crackle > 0
		const score = toScore(take)
		// Never one used before in this tab, by a loop you discarded or a page since reloaded.
		const id = Math.max(Date.now(), ...held.map((k) => k.id + 1))
		holdOn([...held, { id, track, name, passage, take, score, crackle }])
	}
	function hear({ track, take }) {
		say(null)
		if (mix().hearing === take) return model.hear(null)
		const { intro, loop } = song()
		if (clock.playing && (intro.dur !== take.intro.dur || loop.dur !== take.loop.dur))
			return say('The song’s timing has changed since you kept this. Stop the song to hear it alone.')
		model.hear(track, take)
	}
	function discard(k) {
		say(null)
		if (mix().hearing === k.take) model.hear(null)
		holdOn(held.filter((other) => other !== k))
	}
	// The song the copy that's open was kept over.
	const [origin, setOrigin] = createSignal(null)
	// Your drawings and Backing's switch, which would double the copy or silence it, wait until you leave it.
	const aside = createAside(
		{
			tracks: model.mine,
			adjust: model.adjust,
			backing: () => model.mixState().backing,
			setBacking: jb.setBacking,
			changed() {
				setOrigin(aside.record?.from ?? null)
				holdOn()
			},
		},
		before.copy,
	)
	if (before.copy?.name === model.on.name) setOrigin(before.copy.from)
	// Once the surface is up: a reload anywhere but in the copy puts back what was set aside for it.
	if (!jb.faceplate()) queueMicrotask(() => aside.at(model.on))
	// A new song beside this one, never over it. Nothing plays until you press Play, and then only the copy.
	function openCopy({ take }) {
		model.hear(null)
		const { name: from, passage, song } = tune()
		let text
		const name = jb.create({ base: `${song.title} take`, written: (title) => (text = toScore(take, { title }).text) })
		aside.open({ name, text, from: { name: from, passage, title: song.title } })
		model.score()
	}
	// This track's other loops, over songs that are still here.
	const keptElsewhere = () =>
		kept().filter((k) => k.track === yourTrack() && k !== keptHere() && k.name !== origin()?.name && songs().some((s) => s.name === k.name))
	const placeOf = ({ name, passage }) => [songs().find((s) => s.name === name)?.title, passage].filter(Boolean).join(' · ')

	const [picking, setPicking] = createSignal(false)
	// A page about one thing on the surface (a note, a step) has no name to open it by.
	const ABOUT_ONE = ['Note', 'Fly', 'Wire', 'Step', 'Hit', 'Strum']
	const HOME = 'Playing surface'
	// The pages an address can open, ?panel=notes: each by its own name in small letters.
	const pageNamed = (panel) => Object.keys(pages).find((page) => !ABOUT_ONE.includes(page) && slug(page) === panel) ?? HOME
	const panelOf = (page) => (page === HOME || ABOUT_ONE.includes(page) ? null : slug(page))
	const opened = (page) => ({ page, item: page === 'Track' ? yourTrack() : undefined })
	const [trail, setTrail] = createSignal([{ page: HOME }])
	const current = () => trail().at(-1)
	const beat = () => beatAt(now())
	const flies = () => fliesOf(surfaces().swarm.surface.state, settings().swarm.seed, settings().swarm.count)
	const drawn = () => cells().flatMap((st, k) => (st ? [k] : []))
	const foggy = () => drawn().filter((k) => cells()[k][3] < 9)
	const stepLabel = (st) => (sound('steps').drum ? sound('steps').inst : pitch(degree(st[0], settings().steps.octave + 1)))
	const odds = (st) => `${(st[3] + 1) * 10}%`
	function pickSurface(e) {
		const {
			offsetX: x,
			offsetY: y,
			target: { clientWidth: w, clientHeight: h },
		} = e
		if (on() === 'drums') return go('Hit', drumCell(x / w, y / h, clock.gridSteps))
		if (on() === 'strum') {
			const near = strumsOf(hand())
				.map((s) => ({ ...s, far: Math.abs(x - (s.slot / clock.gridSteps) * w) }))
				.sort((a, b) => a.far - b.far)[0]
			if (near?.far < 14) go('Strum', near)
			else go('Playing surface')
			return
		}
		if (on() === 'steps') {
			if (y > h * 0.9) go('Playing surface', undefined, 'Drag the small ticks sideways to swing the offbeats.')
			else go('Step', Math.min(cells().length - 1, Math.floor((x / w) * cells().length)))
			return
		}
		if (on() !== 'swarm') return go('Playing surface')
		for (const fly of flies()) {
			const [a, b] = flyPos(fly, clock.pos() / clock.steps)
			if (Math.hypot(x - a * w, y - b * h) < 18) return go('Fly', fly.k)
		}
		const hit = wires().find(([a, b, c, d]) => segDist(x, y, a * w, b * h, c * w, d * h) < 12)
		if (hit) go('Wire', hit)
		else go('Playing surface')
	}
	const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
	const count = (n) => plural(n, 'note')
	const counts = (id = on()) => {
		if (id === 'drums') return `${hits().flat().filter(Boolean).length} hits · 4 bars`
		if (id === 'strum') return plural(strumsOf(hand()).length, 'strum')
		if (id === 'steps') return `${count(drawn().length)} · ${foggy().length} in fog`
		if (id !== 'swarm') return plural(settings()[id].drawn, surfaces()[id].what.slice(0, -1))
		return `${wires().length} / 8 wires · ${flies().length} / ${swarm.specs.count.max} flies`
	}
	// What the sound list shows, kept while you look at one sound and come back.
	const [query, setQuery] = createSignal('')
	const [family, setFamily] = createSignal('')
	const [modelled, setModelled] = createSignal(false)
	let panel
	function go(page, item, hint) {
		if (page === 'Track') {
			item ??= yourTrack()
			if (item.instrument) model.focus(item)
		}
		setPicking(false)
		setTrail((path) => [...path.slice(-30), { page, item, hint }])
		panel.scrollTop = 0
		onSettled(() => {
			const { top } = root.getBoundingClientRect()
			if (top < 0 || top > innerHeight / 2) root.scrollIntoView({ block: 'start' })
		})
	}
	function change(id, name, value) {
		surfaces()[id].params[name] = value
		model.rememberHere()
		publish()
	}
	function Range(props) {
		const spec = () => surfaces()[props.surface].specs[props.name]
		return (
			<label data-inspect={props.page ?? 'Playing surface'} aria-description={props.hint}>
				{props.label}
				<input
					type="range"
					id={props.name}
					min={spec().min}
					max={spec().max}
					step={spec().step}
					value={settings()[props.surface][props.name]}
					onInput={(e) => change(props.surface, props.name, e.currentTarget.valueAsNumber)}
				/>
				<output>
					{props.name === 'life' && !settings()[props.surface].life ? '∞' : settings()[props.surface][props.name]}
					{props.name === 'decay' ? ' s' : ''}
				</output>
			</label>
		)
	}
	function Link(props) {
		return (
			<button class="follow" onClick={() => go(props.to, props.item)}>
				<span>{props.label ?? props.to}</span>
				<span>{props.children}</span>
			</button>
		)
	}
	function Fader(props) {
		const channel = () => mix().channels[tracks().indexOf(props.track)]
		return (
			<div class="fader">
				<Show when={props.link} fallback="Level">
					<Link to="Track" item={props.track} label={props.track.name} />
				</Show>
				<input
					type="range"
					min="0"
					max="100"
					aria-label={`${props.track.name} level`}
					data-inspect="Mix"
					aria-description="Set the track’s level, even while muted."
					value={Math.round(channel().level * 100)}
					onInput={(e) => model.adjust(props.track, { level: e.currentTarget.valueAsNumber / 100 })}
				/>
				<output>{percent(channel().level)}</output>
				<span class="k">
					<button
						aria-label={`Mute ${props.track.name}`}
						aria-pressed={String(channel().muted)}
						data-inspect="Mix"
						aria-description="Mute just this track without changing its level."
						onClick={() => model.adjust(props.track, { muted: !channel().muted, resting: false })}
					>
						Mute
					</button>
				</span>
			</div>
		)
	}
	function Recent(props) {
		return (
			<For each={props.notes ?? (props.filter ? notes().filter(props.filter) : notes())} fallback={<p>No recent notes.</p>}>
				{(note) => (
					<Link to={note.surface === 'strum' ? 'Strum' : 'Note'} item={note} label={`${note.title} · ${madeBy(note).short}`}>
						{seconds(note.event.t)}
						{note.voice.drum ? '' : ` · ${note.inst}`}
					</Link>
				)}
			</For>
		)
	}
	// Your take by bar, in the song's order, the latest first within each.
	function bars() {
		const found = new Map()
		for (const note of notes()) {
			const { section, at } = placeAt(tune(), note.event.t)
			const bar = Math.floor(at / section.barDur)
			const label = `${section.name} · bar ${bar + 1}`
			if (!found.has(label)) found.set(label, { label, order: section.step + bar * section.beats * section.steps, notes: [] })
			found.get(label).notes.push(note)
		}
		return [...found.values()].sort((a, b) => a.order - b.order)
	}
	function TrackList(props) {
		return (
			<For each={props.tracks}>
				{(p) => (
					<Link to="Track" item={p} label={p.name}>
						{p.instrument ? instrument(p) : `${soundName(p.voice)} · ${events(p).length || 'rests'}`}
					</Link>
				)}
			</For>
		)
	}
	// Instruments you've named: { name, is }, `is` from describe.
	const inWords = ({ surface, sounds: insts, params, tones }) => {
		const sheet = surfaces()[surface]
		const voices = insts.map((inst) => soundName({ inst }))
		const set = Object.entries(params).map(([name, value]) =>
			name === 'swing' || name === 'crackle' || name === 'pump'
				? `${name} ${percent(value)}`
				: `${labels[name] ?? name} ${value}`.toLowerCase(),
		)
		const tone = Object.values(tones).flatMap((t) => Object.entries(t).map(([name, value]) => `${name} ${value}`))
		return [`${sheet.name} + ${(voices.length > 1 ? voices.toReversed() : voices).join(', ')}`, ...set, ...tone].join(' · ')
	}
	// The name held down, and the one the track is wearing, with the way back. They differ while a breath plays out:
	// a hold or its release takes effect at the next onset, and one that ends before that changes nothing.
	let want = null
	let worn = null
	const [trying, setTrying] = createSignal(null)
	// Whether a note of it has reached you yet: `heardIt` looks at each as it sounds.
	const [sounding, setSounding] = createSignal(false)
	const heardIt = ([note]) => {
		if (want && worn?.n === want.n && note?.preview === worn.track.preview && !note.silent) setSounding(true)
	}
	function wear(track, instrument, seamless) {
		model.select({ instrument, seamless }, true, track)
		if (track === yourTrack()) publish()
	}
	function turn(seamless = true) {
		if (worn && worn.n !== want?.n) {
			const { track, back } = worn
			worn = null
			track.preview = null
			wear(track, back(), seamless)
			// A change elsewhere may be waiting to be saved.
			model.rememberHere()
		}
		if (!want || worn) return
		const { track, n } = want
		const { instrument, back } = tryOn(track, n.is)
		worn = { track, n, back }
		track.preview = Symbol()
		wear(track, instrument, seamless)
	}
	function hold(n) {
		const track = yourTrack()
		if (worn && worn.track !== track) settle()
		if (!canTry(track, n.is)) return
		want = { track, n }
		setTrying(n)
		setSounding(!clock.playing)
		model.atOnset(track, turn)
		// Stopped, one note of it. Playing, the drawing's next one is on its way.
		if (!clock.playing) model.audition()
	}
	function letGo() {
		if (!want) return
		const { track } = want
		want = null
		setTrying(null)
		model.atOnset(track, worn ? turn : null)
	}
	// Yours again now, without waiting: something else is about to change it, or the page is going.
	function settle() {
		letGo()
		if (!worn) return
		model.atOnset(worn.track, null)
		turn(false)
	}
	// Whatever else you pick starts from your own instrument, not one you're trying on.
	function select(changes) {
		settle()
		model.select(changes)
	}
	function setTone(id, value) {
		settle()
		model.setControl(id, value)
	}
	const store = createShelf()
	function Named() {
		const [shelf, setShelf] = createSignal(store.read())
		let field
		// However the press ends, or the page under it goes.
		onSettled(() => {
			// Named in another tab, or since this page of the inspector was last open.
			const refresh = (e) => {
				if (e.key && e.key !== store.key) return
				letGo()
				setShelf(store.read())
			}
			window.addEventListener('storage', refresh)
			window.addEventListener('blur', letGo)
			return () => {
				window.removeEventListener('storage', refresh)
				window.removeEventListener('blur', letGo)
				letGo()
			}
		})
		const waitingFor = () => {
			const { muted, level } = mix().channels[tracks().indexOf(yourTrack())]
			return muted || !level ? `${yourTrack().name} is muted.` : 'Waiting for next note…'
		}
		const pressed = (e) => e.key === ' ' || e.key === 'Enter'
		function nameIt(e) {
			e.preventDefault()
			settle()
			const is = describe(yourTrack())
			const name = field.value.trim()
			if (!is || !name) return
			setShelf(store.add(name, is))
			field.value = ''
		}
		function forget(n) {
			settle()
			setShelf(store.forget(n.name))
		}
		function use({ is }) {
			const track = yourTrack()
			if (track.instrument.sample) return
			letGo()
			// Still wearing it, in the breath you tried it on: keep it, and the breath.
			if (worn?.track === track && worn.n.is === is) {
				model.atOnset(track, null)
				track.preview = null
				worn = null
				return model.rememberHere()
			}
			settle()
			model.select({ surface: is.surface, instrument: fit(track, is) })
			publish()
		}
		return (
			<>
				<h3>Named instruments</h3>
				<Show when={shelf() && !store.kept}>
					<p>This browser won’t hold them: they last until you reload.</p>
				</Show>
				<Show when={!selection().sample} fallback={<p>Choose a sound instead of the dropped clip before naming or using an instrument.</p>}>
					<form class="filters" onSubmit={nameIt}>
						<input ref={field} aria-label="Name this instrument" type="text" placeholder="Name this one" maxLength={40} />
						<span class="k">
							<button aria-description="Remember this surface, sound and its settings, without the drawing.">Name</button>
						</span>
					</form>
				</Show>
				<Show when={selection() && shelf().some((n) => canTry(yourTrack(), n.is))}>
					<p>Hold a name to hear it on your drawing.</p>
				</Show>
				<For each={shelf()}>
					{(n) => (
						<>
							<div class="sound-title named">
								<Show when={selection() && canTry(yourTrack(), n.is)} fallback={<strong>{n.name}</strong>}>
									<span class="k">
										<button
											aria-pressed={String(trying() === n)}
											aria-description="Hold to hear it on your drawing. Let go and yours is back."
											onPointerDown={(e) => {
												if (e.button !== 0) return
												e.currentTarget.setPointerCapture(e.pointerId)
												hold(n)
											}}
											onPointerUp={letGo}
											onPointerCancel={letGo}
											onLostPointerCapture={letGo}
											onContextMenu={(e) => e.preventDefault()}
											onKeyDown={(e) => {
												if (!pressed(e)) return
												e.preventDefault()
												if (!e.repeat) hold(n)
											}}
											onKeyUp={(e) => pressed(e) && letGo()}
											onBlur={() => want?.n === n && letGo()}
										>
											{n.name}
										</button>
									</span>
								</Show>
								<span class="filters">
									<span class="k">
										<button
											aria-label={`Use ${n.name} on ${yourTrack().name}`}
											aria-description="This track plays its own drawing with it, at its own level."
											disabled={!!selection().sample}
											onClick={() => use(n)}
										>
											Use
										</button>
									</span>
									<span class="k">
										<button aria-label={`Forget ${n.name}`} onClick={() => forget(n)}>
											Forget
										</button>
									</span>
								</span>
							</div>
							<p role="status">{trying() === n && !sounding() ? waitingFor() : inWords(n.is)}</p>
						</>
					)}
				</For>
			</>
		)
	}
	function Keep() {
		return (
			<div class="keep">
				<Show when={songs().some((s) => s.name === origin()?.name) && origin()}>
					{(from) => (
						<>
							<p>You’re in an editable copy. Your drawings are muted here, so you hear only the score.</p>
							<p>
								<span class="k">
									<button
										data-inspect="Notes"
										aria-description="The song, your drawings and the kept loop are as you left them."
										onClick={() => model.choose(from().name, from().passage)}
									>
										Back to {from().title}
									</button>
								</span>
							</p>
						</>
					)}
				</Show>
				<Show
					when={keptHere()}
					fallback={
						<span class="k">
							<button
								data-inspect="Notes"
								aria-pressed={waiting() ? 'true' : undefined}
								aria-description={
									waiting()
										? 'It keeps the loop when this line’s last note sounds. Press again to cancel.'
										: 'Hold on to the last loop you heard from this track, whatever you draw next.'
								}
								onClick={() => (wait ? waitFor(null) : keepLoop())}
							>
								{waiting() ? 'Keeping after this breath…' : 'Keep last loop'}
							</button>
						</span>
					}
				>
					{(k) => (
						<>
							<h3>Kept loop · {count(k().take.loop.events.length)}</h3>
							<p>
								As you heard it, until you discard it or{' '}
								{safe().includes(k().id) ? 'close this tab.' : 'reload: this browser has no room to hold it for longer.'}
								{k().crackle ? ' Embers’ crackle isn’t in it.' : ''}
							</p>
							<div class="keep-actions">
								<span class="k">
									<button
										data-inspect="Notes"
										aria-pressed={String(mix().hearing === k().take)}
										aria-description="With the song playing, it takes the place of your drawing. Stopped, it plays alone."
										onClick={() => hear(k())}
									>
										{mix().hearing === k().take ? 'Stop kept loop' : 'Hear kept loop'}
									</button>
								</span>
								<span class="k">
									<button data-inspect="Notes" aria-description="Let go of this loop. Your drawing stays." onClick={() => discard(k())}>
										Discard
									</button>
								</span>
							</div>
							<Show when={k().score.text} fallback={<p>No editable copy: {k().score.why}.</p>}>
								<span class="k">
									<button
										data-inspect="Notes"
										aria-description="A new song to edit in Score, without the backing. This song, your drawing and the kept loop stay as they are."
										onClick={() => openCopy(k())}
									>
										Edit as new song
									</button>
								</span>
								<Show when={k().score.changes.length} fallback={<p>Every note fits the score exactly.</p>}>
									<p>A score can’t hold every nuance. In the copy:</p>
									<ul>
										<For each={differences(k().score.changes)}>{(line) => <li>{line}</li>}</For>
									</ul>
								</Show>
							</Show>
						</>
					)}
				</Show>
				<For each={keptElsewhere()}>
					{(k) => (
						<button class="follow" data-inspect="Notes" onClick={() => model.choose(k.name, k.passage)}>
							<span>Kept loop</span>
							<span>{placeOf(k)}</span>
						</button>
					)}
				</For>
				<p role="status">{said()}</p>
			</div>
		)
	}
	// One change, including the destination row: don't pass through the previously selected row.
	function Places(props) {
		return (
			<>
				<label class="choose">
					Play on
					<select aria-label="Play on a surface" onChange={(e) => select({ surface: e.currentTarget.value, sound: props.voice })}>
						<option value="" disabled selected={layout() || sound().inst !== props.voice.inst}>
							Choose a surface
						</option>
						<For each={melodic}>
							{({ id, name }) => (
								<option value={id} selected={on() === id && sound().inst === props.voice.inst}>
									{name}
								</option>
							)}
						</For>
					</select>
				</label>
				<For each={kits}>
					{({ id, name }) => (
						<div class="places">
							<span>{name}</span>
							<Rows surface={id} voice={props.voice} />
						</div>
					)}
				</For>
			</>
		)
	}
	function Rows(props) {
		return (
			<span class="seg moulded" role="group" aria-label={`Choose a sound on ${surfaces()[props.surface].name}`}>
				<For each={[2, 1, 0]}>
					{(r) => (
						<button
							aria-pressed={String(on() === props.surface && row() === r && (!props.voice || props.voice.inst === sound().inst))}
							onClick={() => select({ surface: props.surface, row: r, sound: props.voice })}
						>
							{rowLayout(props.surface)[r].mark} {rowLayout(props.surface)[r].name}
						</button>
					)}
				</For>
			</span>
		)
	}
	function RowSound(props) {
		const r = () => props.row
		return (
			<button
				class="follow"
				onClick={() => {
					if (props.surface !== on()) return go('Sound', rows()[r()])
					select({ row: r() })
					go('Sound')
				}}
			>
				<span>
					{rowLayout(props.surface)[r()].mark} {rowLabel(props.surface, r())}
				</span>
				<span>
					{rows()[r()].inst}
					{rows()[r()].drum ? '' : ` · ${pitch(rowPitch(song().key, r()))}`}
				</span>
			</button>
		)
	}
	function RowSounds(props) {
		return <For each={[2, 1, 0]}>{(r) => <RowSound row={r} surface={props.surface} />}</For>
	}
	function Preview(props) {
		return (
			<span class="k">
				<button
					data-inspect="Sound"
					data-sound={props.voice.inst}
					aria-description="Hear one note without changing the track or starting the clock."
					aria-label={`Preview ${soundName(props.voice)}`}
					onClick={() => model.audition(props.voice)}
				>
					▶
				</button>
			</span>
		)
	}
	function Picker() {
		const matches = () => {
			const words = query().trim().toLowerCase().split(/\s+/)
			return sounds.filter((voice) => {
				const { group, sound } = info(voice)
				if (modelled() && !isPhysical(voice.inst)) return false
				if (family() && family() !== group) return false
				const text = `${soundName(voice)} ${voice.inst} ${group} ${soundKind(voice.inst)} ${sound}`.toLowerCase()
				return words.every((word) => text.includes(word))
			})
		}
		return (
			<>
				<div class="filters">
					<input
						type="search"
						placeholder="Name or tone…"
						aria-label="Find sounds"
						data-inspect="Sound"
						aria-description="Search by name, family or description, like warm or pluck."
						value={query()}
						onInput={(e) => setQuery(e.currentTarget.value)}
					/>
					<select aria-label="Sound family" data-inspect="Sound" value={family()} onChange={(e) => setFamily(e.currentTarget.value)}>
						<option value="">All {sounds.length}</option>
						<For each={GROUPS}>{([family]) => <option>{family}</option>}</For>
					</select>
					<span class="k">
						<button
							data-inspect="Physical sounds"
							aria-pressed={String(modelled())}
							aria-description="Show only sounds modelled on how a real instrument moves."
							onClick={() => setModelled(!modelled())}
						>
							Physical
						</button>
					</span>
				</div>
				<div class="sound-list">
					<For each={matches()} fallback={<p>No matches. Try a different family or tone.</p>}>
						{(voice) => (
							<div class="sound-row">
								<Preview voice={voice} />
								<button
									data-inspect="Sound"
									data-sound={voice.inst}
									aria-pressed={String(voice === sound())}
									aria-description={`${info(voice).sound}. ${layout() ? `Use on the ${rowLabel(on(), row()).toLowerCase()}.` : `Use on ${surfaceName()}.`}`}
									onClick={() => select({ sound: voice })}
								>
									<strong>
										{soundName(voice)}
										{voice === sound() ? ' ✓' : ''}
									</strong>
									<span>
										{info(voice).group} · <SoundKind inst={voice.inst} />
									</span>
								</button>
							</div>
						)}
					</For>
				</div>
			</>
		)
	}
	function StepLinks(props) {
		return (
			<For each={props.each} fallback={<p>None yet.</p>}>
				{(k) => (
					<Link to="Step" item={k} label={`Step ${k + 1}`}>
						{cells()[k] ? `${stepLabel(cells()[k])} · plays ${odds(cells()[k])}` : ''}
					</Link>
				)}
			</For>
		)
	}
	function StepsRules() {
		return (
			<>
				<p>
					{cells().length} steps, left to right, repeat every bar.{' '}
					{sound('steps').drum ? 'Each step triggers a hit, regardless of height or length.' : 'Higher is higher in pitch.'} To look at one
					without changing it, press Inspect, then tap it.
				</p>
				<Range
					surface="steps"
					label="Swing"
					name="swing"
					hint="Play the offbeats later, by this much of a step. It starts at the song’s swing."
				/>
				<Show when={!sound('steps').drum}>
					<Range surface="steps" label="Octave" name="octave" hint="Move every note on Steps up or down by octaves." />
				</Show>
				<Link to="Fog">{count(foggy().length)}</Link>
			</>
		)
	}
	// Song and pattern. What your drawings can't follow is listed too, with why.
	function Backing() {
		const passages = () => songs().find((s) => s.name === tune().name)?.passages ?? []
		function chooseSong(name) {
			// The passage you last had open in that song, else the whole song if it fits.
			const { passages, start } = songs().find((s) => s.name === name)
			const fits = passages.filter((p) => !p.why).map((p) => p.name)
			model.choose(name, fits.includes(last.get(name)) ? last.get(name) : start)
		}
		return (
			<>
				<label class="choose" data-inspect="Song" aria-description="Choose another song to play over.">
					Song
					<select onChange={(e) => chooseSong(e.currentTarget.value)}>
						<optgroup label="Ready to play over">
							<For each={songs().filter((s) => !s.why)}>
								{(s) => (
									<option value={s.name} selected={s.name === tune().name}>
										{s.title}
									</option>
								)}
							</For>
						</optgroup>
						<optgroup label="Doesn’t fit yet">
							<For each={songs().filter((s) => s.why)}>
								{(s) => (
									<option disabled>
										{s.title} · {s.why}
									</option>
								)}
							</For>
						</optgroup>
					</select>
				</label>
				<label class="choose" data-inspect="Pattern" aria-description="Choose which part of the song repeats.">
					Pattern
					<select onChange={(e) => model.choose(tune().name, e.currentTarget.value)}>
						<For each={passages()}>
							{(p) => (
								<option value={p.name} disabled={!!p.why} selected={p.name === tune().passage}>
									{[p.name === WHOLE ? 'Whole song' : p.name, p.why].filter(Boolean).join(' · ')}
								</option>
							)}
						</For>
					</select>
				</label>
				<p>Your drawings stay.</p>
			</>
		)
	}
	const last = new Map([[model.on.name, model.on.passage]])
	const refs = (list) =>
		list.map(({ name, trans, times }) => `${name}${trans > 0 ? '+' : ''}${trans || ''}${times > 1 ? ` ×${times}` : ''}`).join(' → ')
	const pages = {
		Instruments: () => (
			<>
				<h2>
					{instruments.length} surfaces · {sounds.length} sounds
				</h2>
				<Link to="Instrument">{instrument()}</Link>
				<Link to="Sound" label="Sounds">
					{physical.length} physical
				</Link>
				<h3>Play here</h3>
				<For each={playable}>
					{(it) => (
						<button
							class="instrument"
							data-inspect="Playing surface"
							data-surface={it.id}
							aria-pressed={String(on() === it.id)}
							onClick={() => select({ surface: it.id })}
						>
							<Glyph of={it} />
							<strong>
								{it.name}
								{on() === it.id ? ' ✓' : ''}
							</strong>
							<span>{surfaces()[it.id].help}</span>
						</button>
					)}
				</For>
				<Show when={inJam.length > 0}>
					<h3>In Jam, not here yet</h3>
					<p>Each opens in a new tab. Your song and drawings stay in this one.</p>
					<For each={inJam}>
						{(it) => (
							<a class="instrument" href={jamUrl(it.id)} target="_blank" rel="noopener">
								<Glyph of={it} />
								<strong>{it.name} ↗</strong>
								<span>{it.how}</span>
							</a>
						)}
					</For>
				</Show>
			</>
		),
		'Physical sounds': () => (
			<>
				<h2>{physical.length} physical sounds</h2>
				<p>
					Each is worked out from how the real thing moves: a bowed string, a struck drumhead, breath in a horn. The other sounds are made
					more simply, mostly from oscillators, noise and filters.
				</p>
				<For each={sounds.filter(({ inst }) => isPhysical(inst))}>
					{(voice) => (
						<Link to="Sound" item={voice} label={soundName(voice)}>
							{info(voice).group}
						</Link>
					)}
				</For>
			</>
		),
		Song: () => (
			<>
				<h2>{song().title}</h2>
				<Backing />
				<Link to="Arrangement">{whole() ? `Whole song · ${groove().name} now` : `Loop ${groove().name}`}</Link>
				<Link to="Pattern">
					{groove().name} · {groove().bars} bars
				</Link>
				<Link to="Harmony">{harmony()}</Link>
				<Link to="Clock & beat">
					{groove().tempo} bpm · {position(beat())}
				</Link>
				<Link to="Tracks">
					{backing().length} backing + {mine().length} yours
				</Link>
				<Link to="Mix">Backing {mix().backing ? 'on' : 'off'}</Link>
				<Link to="Player">You</Link>
			</>
		),
		Arrangement: () => (
			<>
				<h2>{song().title}</h2>
				<Show
					when={whole()}
					fallback={
						<p>
							Here only {groove().name} repeats, every {seconds(loop().dur)}.
						</p>
					}
				>
					<For each={tune().sections}>
						{(section, i) => (
							<div class="chord-step" aria-current={section === groove() ? 'true' : undefined}>
								{i() < tune().loopAt ? 'Intro' : 'Loop'} · {section.name} · {section.bars} bars
							</div>
						)}
					</For>
				</Show>
				<Link to="Pattern">{groove().name}</Link>
				<Link to="Clock & beat">Pass {pass()}</Link>
				<p>
					{whole() ? 'As written:' : 'In the full song:'}{' '}
					{[refs(original().play), original().loop.length && `repeat ${refs(original().loop)}`].filter(Boolean).join(', then ')}.
				</p>
				<button class="follow" onClick={model.score}>
					<span>Score</span>
					<span>Write it</span>
				</button>
			</>
		),
		Pattern: () => (
			<>
				<h2>
					{groove().name} · {groove().bars} bars
				</h2>
				<p>
					{here().length} events shared across {backing().filter((p) => events(p).length).length} tracks. You play over them.
				</p>
				<Link to="Arrangement">{song().title}</Link>
				<Link to="Harmony">{chordName(now())}</Link>
				<TrackList tracks={backing()} />
			</>
		),
		Harmony: () => (
			<>
				<h2>{harmony()}</h2>
				<p>
					{groove().chords.length
						? 'These chords tune Strum’s strings and Tide’s threads.'
						: `${groove().name} has no chords written down, so Strum and Tide stay quiet.`}{' '}
					Swarm, Steps, Bass, Bell, Contour, Embers and Orbits use {song().key.letter + song().key.acc}{' '}
					{song().key.minor ? 'minor' : 'major'} pentatonic.
				</p>
				<For each={groove().chords}>
					{(chord) => (
						<div class="chord-step" aria-current={chordAt(now()) === chord ? 'true' : undefined}>
							{position(chord.step / groove().steps)} · {chord.sym} · {chord.len / groove().steps} beats
						</div>
					)}
				</For>
				<Link to="Pattern">{groove().name}</Link>
				<Link to="Playing surface">{surfaceName()}</Link>
			</>
		),
		'Clock & beat': () => (
			<>
				<h2>
					{groove().tempo} bpm · {position(beat())}
				</h2>
				<p>
					{whole() ? `${groove().name}, bar` : 'Bar'} {Math.floor(beat() / groove().beats) + 1} of {groove().bars}, beat{' '}
					{(beat() % groove().beats) + 1} of {groove().beats}. The surface and the score share it.
				</p>
				<p>
					{seconds(groove().barDur / groove().beats)} per beat · {groove().steps} steps per beat · {percent(tune().swing)} swing in the
					backing.
				</p>
				<Link to="Arrangement">Pass {pass()}</Link>
				<Link to="Harmony">{chordName(now())}</Link>
				<Link to="Song">{song().title}</Link>
			</>
		),
		Mix: () => (
			<>
				<h2>
					Peak {percent(peak())} · Reverb {percent(song().reverb)}
				</h2>
				<p>Backing {mix().backing ? 'on' : 'off'}. Pick a track to inspect its sound.</p>
				<For each={[...mine(), ...backing()]}>{(p) => <Fader track={p} link />}</For>
				<Link to="Tracks">All tracks</Link>
			</>
		),
		Tracks: () => (
			<>
				<h2>{song().title}</h2>
				<p>{mine().length > 1 ? 'Pick a track to edit. Both keep playing.' : 'Add a track below the drawing to play two at once.'}</p>
				<TrackList tracks={mine()} />
				<h3>Backing · {groove().name}</h3>
				<TrackList tracks={tune().tracks} />
			</>
		),
		Track: (track) => (
			<>
				<h2>{track.name}</h2>
				<Show
					when={track.instrument}
					fallback={
						<>
							<Link to="Sound" item={track.voice}>
								{soundName(track.voice)}
							</Link>
							<Link to="Pattern">
								{groove().name} · {events(track).length} events
							</Link>
						</>
					}
				>
					<p>The track keeps what you drew on each surface, not just its notes.</p>
					<Link to="Instrument">{instrument()}</Link>
					<For each={Object.values(surfaces())}>
						{({ id, name }) => (
							<Link to="Playing surface" item={id} label={name}>
								{counts(id)}
							</Link>
						)}
					</For>
				</Show>
				<Show when={track.instrument || backing().includes(track)}>
					<Fader track={track} />
				</Show>
				<Link to="Mix">{!track.instrument && !mix().backing ? 'Backing off' : 'All levels'}</Link>
				<Show
					when={track.instrument}
					fallback={
						<For each={events(track)} fallback={<p>This track rests throughout {groove().name}.</p>}>
							{(event) => (
								<Link to="Note" item={{ event }} label={backingLabel(event)}>
									{seconds(event.t)}
								</Link>
							)}
						</For>
					}
				>
					<Show when={on() === 'steps'}>
						<StepLinks each={drawn()} />
					</Show>
					<Show when={layout()}>
						<RowSounds surface={on()} />
					</Show>
					<Show when={on() === 'strum'}>
						<For each={strumsOf(hand())} fallback={<p>No strums yet.</p>}>
							{(s) => (
								<Link to="Strum" item={s} label={`Step ${s.slot + 1}`}>
									{hand().filter(([slot, , , steel]) => slot === s.slot && !!steel === s.steel).length} strings
								</Link>
							)}
						</For>
					</Show>
					<Show when={on() === 'swarm'}>
						<p>Coordinates run from 0 to 1 across and down.</p>
						<For each={wires()}>
							{(line, i) => (
								<Link to="Wire" item={line} label={`W${i() + 1}`}>
									{wire(line)}
								</Link>
							)}
						</For>
						<For each={flies()}>
							{(fly) => (
								<Link to="Fly" item={fly.k} label={`Fly ${fly.k + 1}`}>
									{fly.a} × {fly.b} cycles
								</Link>
							)}
						</For>
					</Show>
					<Link to="Notes">{yourTrack().name} by bar</Link>
				</Show>
			</>
		),
		Wire: (line) => (
			<>
				<h2>{wires().includes(line) ? `Wire ${wires().indexOf(line) + 1}` : 'Removed wire'}</h2>
				<p>
					{wire(line)}.{' '}
					{sound('swarm').drum
						? 'Every crossing triggers a hit.'
						: `The midpoint sets the base pitch, ${percent(1 - (line[1] + line[3]) / 2)} up the surface.`}
				</p>
				<Link to="Playing surface" item="swarm">
					Swarm
				</Link>
				<Recent filter={(note) => note.line === line} />
			</>
		),
		Fly: (k) => (
			<>
				<h2>Fly {k + 1}</h2>
				<Show when={flies().find((fly) => fly.k === k)} fallback={<p>Caught.</p>}>
					{(fly) => (
						<p>
							{fly().a} horizontal and {fly().b} vertical cycles every four bars. Position:{' '}
							{coords(flyPos(fly(), now() / (clock.steps * clock.stepDur)))}
						</p>
					)}
				</Show>
				<Link to="Playing surface" item="swarm">
					Swarm
				</Link>
				<Recent filter={(note) => note.fly === k} />
			</>
		),
		Step: (k) => (
			<>
				<h2>
					Step {k + 1}
					{cells()[k] ? ` · ${stepLabel(cells()[k])}` : ''}
				</h2>
				<p>
					Beat {Math.floor(k / groove().steps) + 1}, sixteenth {(k % groove().steps) + 1}, in every bar.
				</p>
				<Show when={cells()[k]} fallback={<p>No note here.</p>}>
					{(st) => (
						<>
							<p>
								Loudness {st()[2]} of 9.{' '}
								<Show when={!sound('steps').drum}>
									Held for {st()[1]} {st()[1] === 1 ? 'step' : 'steps'}, or until the next note plays.
								</Show>
							</p>
							<Link to="Fog">Plays {odds(st())} of the time</Link>
						</>
					)}
				</Show>
				<Link to="Playing surface" item="steps">
					Steps
				</Link>
				<Recent filter={(note) => note.surface === 'steps' && note.step === k} />
			</>
		),
		Hit: (hit) => (
			<>
				<h2>
					{drumRows[hit.row].mark} {drumRows[hit.row].name} row · Step {hit.step + 1}
				</h2>
				<p>
					Bar.beat {position(Math.floor(hit.step / groove().steps))} · sixteenth {(hit.step % groove().steps) + 1}
				</p>
				<p>{hits()[hit.row][hit.step] ? `Loudness ${hits()[hit.row][hit.step]} of 9.` : 'No hit here.'}</p>
				<RowSound row={hit.row} surface="drums" />
				<Link to="Playing surface" item="drums">
					Drums
				</Link>
				<Recent filter={(note) => note.surface === 'drums' && note.row === hit.row && note.step === hit.step} />
			</>
		),
		// One drawn strum: the strings it crosses, and what they're tuned to each time it comes round.
		Strum: (item) => {
			const step = item.slot
			const voice = () => item.voice ?? sound('strum')
			// A chip is clickable from the first string; the rest of the swipe may still be on its way.
			const played = () => (notes().includes(item) ? item.strings.slice() : item.strings)
			const crossed = () => hand().filter(([slot, , , steel]) => slot === item.slot && !!steel === item.steel)
			const laps = () =>
				tune().sections.flatMap((section) =>
					Array.from({ length: (section.bars * section.beats * section.steps) / clock.gridSteps }, (_, k) => {
						const at = k * clock.gridSteps + step
						return { at: named(section, Math.floor(at / section.steps)), tuned: tune().strings(section.step + at) }
					}),
				)
			return (
				<>
					<h2>Strum · Step {step + 1}</h2>
					<Show
						when={item.strings}
						fallback={
							<>
								<p>
									{crossed().length
										? `Strings ${crossed()
												.map(([, j]) => j + 1)
												.join(', ')}, in swipe order. 1 is at the top.`
										: 'Erased.'}
								</p>
								<For each={laps()}>
									{({ at, tuned }) => (
										<div class="chord-step">
											{at} ·{' '}
											{!tuned
												? 'No chord, quiet'
												: voice().drum
													? `${crossed().length} hits · ${voice().inst}`
													: `${tuned.chord} · ${crossed()
															.map(([, j]) => pitch(tuned.midi[j]))
															.join(' ')}`}
										</div>
									)}
								</For>
							</>
						}
					>
						<p>
							{voice().drum ? `One ${voice().inst} hit per string, in swipe order.` : `Played as ${item.chord} on ${soundName(voice())}.`}
						</p>
						<For each={played()}>
							{(note) => (
								<Link to="Note" item={note} label={`String ${note.string + 1} · ${note.label}`}>
									{seconds(note.event.t)}
								</Link>
							)}
						</For>
						<Link to="Strum" item={{ slot: item.slot, steel: item.steel }}>
							As drawn now
						</Link>
					</Show>
					<Link to="Playing surface" item="strum">
						Strum
					</Link>
					<Link to="Harmony">{chordName(item.event?.t ?? now())}</Link>
					<Link to="Sound" item={voice()}>
						{soundName(voice())}
					</Link>
				</>
			)
		},
		Fog: () => (
			<>
				<h2>Fog · {count(foggy().length)}</h2>
				<p>A note in fog plays only some of the time. The thicker the fog, the rarer the note.</p>
				<p>Turn on Fog under Steps and rub a note. Add Erase, or hold Shift, to thin it.</p>
				<StepLinks each={foggy()} />
				<Link to="Playing surface" item="steps">
					Steps
				</Link>
			</>
		),
		Player: () => (
			<>
				<h2>You</h2>
				<p>Your surface keeps playing while you write in the score.</p>
				<Link to="Gesture">{gesture()?.action ?? 'None yet'}</Link>
				<Link to="Instrument">{instrument()}</Link>
				<Link to="Track">{yourTrack().name}</Link>
			</>
		),
		Gesture: () => (
			<>
				<h2>{gesture()?.action ?? 'No gesture yet'}</h2>
				<Show when={gesture()} fallback={<p>Tap or draw on the surface to see your last action here.</p>}>
					{(g) => (
						<p>
							{g().detail} · bar.beat {g().at}
						</p>
					)}
				</Show>
				<Link to="Player">You</Link>
				<Link to="Playing surface">{surfaceName()}</Link>
				<Link to="Track">{counts()}</Link>
			</>
		),
		'Playing surface': (pinned) => {
			const id = () => pinned ?? on()
			return (
				<>
					<h2>{surfaces()[id()].name}</h2>
					<Show when={id() === 'drums'}>
						<p>
							{hits()[0].length} steps across four bars, left to right. Higher hits harder. Pick a row to{' '}
							{id() === on() ? 'change' : 'inspect'} its sound.
						</p>
					</Show>
					<Show when={id() === 'strum'}>
						<p>
							{sound('strum').drum
								? 'Each string triggers a hit in the order you swipe. No chord, no hits.'
								: 'Six strings, the lowest at the top. They follow the backing chord, even when it changes mid-bar.'}
						</p>
						<Link to="Harmony">{chordName(now())}</Link>
					</Show>
					<Show when={id() === 'steps'}>
						<StepsRules />
					</Show>
					<Show when={id() === 'swarm'}>
						<Show when={!sound('swarm').drum} fallback={<p>Every crossing triggers a hit, whatever the wire’s height.</p>}>
							<p>A fly crossing a wire plays a note. Higher wires play higher notes.</p>
							<Range surface="swarm" label="Pitch range" name="range" hint="Spread the wire heights across more or fewer scale steps." />
						</Show>
						<Range surface="swarm" label="Seed" name="seed" hint="Choose a repeatable set of flight paths. Wires stay put." />
						<label data-inspect="Playing surface" aria-description="Show or hide the trails without changing what plays.">
							<input
								type="checkbox"
								id="trails"
								checked={settings().swarm.trails}
								onChange={(e) => change('swarm', 'trails', e.currentTarget.checked)}
							/>
							Show flight paths
						</label>
					</Show>
					<Show when={surfaces()[id()].controls}>
						<p>{surfaces()[id()].how}</p>
						<For each={surfaces()[id()].controls}>
							{(name) => (
								<Show when={controlFits(name, sound(id()), id())}>
									<Show when={name === 'snap'} fallback={<Range surface={id()} name={name} label={labels[name]} />}>
										<label data-inspect="Playing surface">
											<input
												type="checkbox"
												checked={settings()[id()].snap}
												onChange={(e) => change(id(), 'snap', e.currentTarget.checked)}
											/>{' '}
											Snap to steps
										</label>
									</Show>
								</Show>
							)}
						</For>
					</Show>
					<Show when={id() !== on()}>
						<span class="k">
							<button
								data-inspect="Instrument"
								aria-description="Play this surface from the next step on."
								onClick={() => select({ surface: id() })}
							>
								Play on {surfaces()[id()].name}
							</button>
						</span>
					</Show>
					<Show
						when={rowLayout(id())}
						fallback={
							<Link to="Sound" item={id() === on() ? undefined : sound(id())}>
								{soundName(sound(id()))}
							</Link>
						}
					>
						<RowSounds surface={id()} />
					</Show>
					<Link to="Track">{counts(id())}</Link>
					<Link to="Gesture">{gesture()?.action ?? 'None yet'}</Link>
					<Link to="Song">{song().title}</Link>
				</>
			)
		},
		Instrument: () => (
			<>
				<h2>{instrument()}</h2>
				<p>
					Pick a surface and a sound in either order. Your sound follows you to the next surface. Drums and Gears share one kit. Your sound
					goes to the selected row or gear.
				</p>
				<Link to="Playing surface">{surfaceName()}</Link>
				<Show when={layout()} fallback={<Link to="Sound">{soundName(sound())}</Link>}>
					<RowSounds surface={on()} />
				</Show>
				<InstrumentControls controls={model.controls().filter((c) => c.owner === 'sound')} set={setTone} />
				<Named />
				<Link to="Instruments">
					{instruments.length} surfaces · {sounds.length} sounds
				</Link>
				<Link to="Player">You</Link>
				<Link to="Track" label={yourTrack().name}>
					{counts()}
				</Link>
			</>
		),
		Sound: (pinned) => {
			const voice = () => pinned ?? sound()
			const track = () => pinned && tracks().find((p) => p.voice === pinned)
			return (
				<>
					<div class="sound-title">
						<h2>{soundName(voice())}</h2>
						<Preview voice={voice()} />
					</div>
					<p class="timbre">
						{info(voice()).group} · {info(voice()).sound}
					</p>
					<Show when={isPhysical(voice().inst)}>
						<Link to="Physical sounds" label="Physical">
							What that means
						</Link>
					</Show>
					<Show
						when={pinned}
						fallback={
							<>
								<Show when={layout()}>
									<Rows surface={on()} />
									<p>
										{voice().drum
											? 'Drums and Gears share one kit.'
											: `The ${rowLabel(on(), row()).toLowerCase()} plays ${pitch(rowPitch(song().key, row()))}. ${on() === 'gears' ? 'Inside out' : 'Bottom to top'}: root, fifth, octave.`}
									</p>
								</Show>
								<Show when={!layout() && voice().drum}>
									<p>One hit per {surfaces()[on()].trigger}, without pitch.</p>
								</Show>
								<Show when={on() === 'steps' && !voice().drum}>
									<p>On Steps, pull a note’s knob to change its length.</p>
								</Show>
								<Show when={on() === 'swarm' && !voice().drum}>
									<Range
										surface="swarm"
										label="Note length"
										page="Sound"
										name="decay"
										hint="Set how long future Swarm notes last, in seconds."
									/>
								</Show>
								<Show when={on() === 'strum' && !voice().drum}>
									<p>A string is cut where the chord changes; long-ringing sounds, like harp, carry over.</p>
								</Show>
								<Picker />
								<Link to="Instrument">{instrument()}</Link>
							</>
						}
					>
						<Show when={track()}>
							<p>
								Pan {voice().pan} · Reverb send {percent(voice().rev ?? (voice().drum ? DRUM : INST)[voice().inst].rev)}
							</p>
						</Show>
						<Places voice={voice()} />
						<Link to="Sound" label="Your sound">
							{soundLabel()}
						</Link>
					</Show>
					<Link to="Track" item={track() ?? yourTrack()}>
						{track()?.name ?? yourTrack().name}
					</Link>
					<Link to="Mix">All levels</Link>
				</>
			)
		},
		Notes: () => (
			<>
				<h2>{yourTrack().name}</h2>
				<Keep />
				<For
					each={bars()}
					keyed={(bar) => bar.label}
					fallback={<p>Nothing played yet. Notes stay until the music comes round to them again.</p>}
				>
					{(bar) => (
						<>
							<div class="chord-step">{bar().label}</div>
							<Recent notes={bar().notes} />
						</>
					)}
				</For>
				<Link to="Tracks">Backing notes</Link>
			</>
		),
		Note: (n) => {
			const { event } = n
			const track = () => n.track ?? tracks()[event.v]
			const voice = () => n.voice ?? track().voice
			return (
				<>
					<h2>
						{n.label ?? backingLabel(event)} · {seconds(event.t)}
					</h2>
					<p>
						{n.track ? 'From take start' : whole() ? 'From song start' : 'From pattern start'} ·{' '}
						{voice().drum ? 'Hit' : `${seconds(event.d)} long`} · velocity {percent(event.vel)}
					</p>
					<Show when={n.line}>
						<Link to="Wire" item={n.line} label={`Wire ${n.wire + 1}`}>
							{wire(n.line)}
						</Link>
						<Link to="Fly" item={n.fly} label={`Fly ${n.fly + 1}`}>
							Flight path
						</Link>
					</Show>
					<Show when={n.surface === 'drums'}>
						<Link to="Hit" item={n} label={madeBy(n).full}>
							Played at {n.level} of 9
						</Link>
					</Show>
					<Show when={n.surface === 'strum'}>
						<Link to="Strum" item={n.head ?? n} label={madeBy(n).full}>
							{n.title}
						</Link>
					</Show>
					<Show when={n.surface === 'steps'}>
						<Link to="Step" item={n.step} label={`Step ${n.step + 1}`}>
							{/* What the step holds now, not what the next pass will sound: fog and the chords have a say. */}
							{n.track === yourTrack() && cells()[n.step]
								? `${stepLabel(cells()[n.step])}${inHand()?.track === n.track && inHand().step === n.step ? ' ↑↓' : ''}`
								: 'As it is now'}
						</Link>
					</Show>
					<Show when={n.surface}>
						<Show when={surfaces()[n.surface].controls}>
							<p>{madeBy(n).full}</p>
						</Show>
						<Link to="Playing surface" item={n.surface}>
							{surfaces()[n.surface].name}
						</Link>
					</Show>
					<Link to="Track" item={track()}>
						{track().name}
					</Link>
					<Link to="Sound" item={voice()}>
						{soundName(voice())}
					</Link>
					<Link to="Harmony">
						{chordName(event.t)} at {spot(event.t)}
					</Link>
					<Link to="Clock & beat">Now {spot(now())}</Link>
					<Link to="Notes">{yourTrack().name} by bar</Link>
				</>
			)
		},
	}
	// The address opens a page, and names the page you turn to, so the link you copy opens what you see.
	// `told` is what the inspector last said itself: anything else in the address is someone asking.
	let told = panelOf(HOME)
	if (untrack(jb.panel)) setTrail([opened(pageNamed(untrack(jb.panel)))])
	function Inspector() {
		createEffect(
			() => panelOf(current().page),
			(panel) => {
				told = panel
				jb.setPanel(panel)
			},
		)
		createEffect(
			() => jb.panel(),
			(panel) => {
				if (panel === told) return
				told = panel
				setTrail([opened(pageNamed(panel))])
			},
			{ defer: true },
		)
		onSettled(() => {
			function pick(e) {
				if (!picking()) return
				if (e.key === 'Escape') return setPicking(false)
				const el = e.target.closest('[data-inspect]')
				if (!el) return
				if (e.type === 'keydown' && !['Enter', ' '].includes(e.key) && !(e.target.type === 'range' && e.key.startsWith('Arrow'))) return
				e.preventDefault()
				e.stopPropagation()
				if (e.type === 'click' && el.id === 'surface') return pickSurface(e)
				if (e.type === 'click' || e.type === 'keydown')
					go(el.dataset.inspect, el.dataset.surface ?? sounds.find((v) => v.inst === el.dataset.sound), el.ariaDescription ?? el.ariaLabel)
			}
			const types = ['pointerdown', 'mousedown', 'click', 'keydown']
			for (const type of types) document.addEventListener(type, pick, true)
			return () => {
				for (const type of types) document.removeEventListener(type, pick, true)
			}
		})
		return (
			<>
				<nav aria-label="Inspector">
					<span class="k">
						<button
							aria-label="Back"
							disabled={trail().length === 1}
							onClick={() => {
								setPicking(false)
								setTrail((path) => path.slice(0, -1))
								panel.scrollTop = 0
							}}
						>
							←
						</button>
					</span>
					<select aria-label="Inspect object" value={current().page} onChange={(e) => go(e.currentTarget.value)}>
						<For each={Object.keys(pages)}>{(page) => <option hidden={ABOUT_ONE.includes(page)}>{page}</option>}</For>
					</select>
					<span class="k">
						<button
							id="inspect"
							aria-pressed={String(picking())}
							aria-description="Pick a control to see what it does"
							onClick={() => setPicking(!picking())}
						>
							{picking() ? 'Cancel' : 'Inspect'}
						</button>
					</span>
				</nav>
				<section ref={panel}>
					<Show when={picking() || current().hint}>
						<p class="hint" role="status">
							{picking() ? 'Pick a control to inspect it. Esc cancels.' : current().hint}
						</p>
					</Show>
					<Show when={current()} keyed>
						{(route) => pages[route.page](route.item)}
					</Show>
				</section>
			</>
		)
	}
	render(
		() => (
			<Show
				when={mine().length > 1}
				fallback={
					<button
						data-inspect="Tracks"
						aria-label="Add track"
						aria-description="Keep this track playing and start a blank second track."
						onClick={model.addTrack}
					>
						+ Add track
					</button>
				}
			>
				<For each={mine()}>
					{(track, i) => {
						const id = () => instrumentOf(track).surface
						const sameSurface = () => mine().every((p) => instrumentOf(p).surface === id())
						const muted = () => mix().channels[tracks().indexOf(track)].muted
						return (
							<button
								data-inspect="Tracks"
								aria-label={`${track.name}: ${instrument(track)}${muted() ? ', muted' : ''}`}
								aria-pressed={String(track === yourTrack())}
								class={{ muted: muted() }}
								onClick={() => model.focus(track)}
							>
								{i() + 1} {track.surfaces[id()].name}
								<Show when={sameSurface() || !rowLayout(id())}>
									<span class="tone"> · {instrumentOf(track).sound().inst}</span>
								</Show>
							</button>
						)
					}}
				</For>
			</Show>
		),
		model.trackButtons,
	)
	if (model.surfaceButton) render(() => <SurfacePicker surface={on()} select={select} />, model.surfaceButton)
	render(
		() => (
			<button
				data-inspect="Sound"
				aria-description={`${soundKind(sound().inst)}. Choose from ${sounds.length} sounds, or hear one first.`}
				onClick={() => go('Sound')}
			>
				<span>
					Sound · <span data-kind={soundKind(sound().inst)}>{soundLabel()}</span> ›
				</span>
			</button>
		),
		model.soundButton,
	)
	root
		.closest('.surface')
		.querySelector('#instruments')
		.addEventListener('click', () => go('Instruments'))
	render(() => <Inspector />, root)
	return {
		go,
		tick(time, level) {
			update(time)
			setPeak(level)
			stillWaiting(time)
		},
		mix() {
			setMix(model.mixState())
			stillWaiting()
		},
		notes(recent) {
			setNotes((heard = recent.slice()))
			heardIt(recent)
			stillWaiting()
		},
		songs: setSongs,
		// Pages about the old song's tracks and notes go; what you drew is still here.
		backing(on) {
			settle()
			last.set(on.name, on.passage)
			waitFor(null)
			say(null)
			aside.at(on)
			setTune(on)
			update(on.stoppedAt)
			// So does a step that a shorter bar no longer has.
			const { length } = surfaces().steps.surface.state.s
			setTrail((path) =>
				path.filter(
					({ page, item }) =>
						!(item && ['Track', 'Sound', 'Note'].includes(page)) &&
						!(page === 'Step' && item >= length) &&
						!(page === 'Hit' && item.step >= clock.gridSteps) &&
						!(page === 'Strum' && (item.strings || item.slot >= clock.gridSteps)),
				),
			)
			publish()
		},
		focus(track) {
			letGo()
			waitFor(null)
			say(null)
			setMine(model.mine.slice())
			setYourTrack(track)
			setSelection(track.instrument)
			setMix(model.mixState())
			setGesture(track.gesture ?? null)
			publish(track.surfaces)
			// Don't carry a wire, step or note from one track into the other one's history.
			const page = current().page
			setTrail([{ page: ['Mix', 'Tracks', 'Instrument', 'Sound', 'Notes'].includes(page) ? page : 'Playing surface' }])
			panel.scrollTop = 0
		},
		gesture(action, detail) {
			yourTrack().gesture = { action, detail, at: spot(clock.elapsed()) }
			setGesture(yourTrack().gesture)
			publish()
			stillWaiting()
		},
		drawing: publish,
		settle,
		held: setInHand,
		instrument: setSelection,
		picking,
	}
}
