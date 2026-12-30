// The top bar: songs toggle, play, volume, Listen, Surface or Score, loop one pattern, show the roll or the table, then the piano, the chord pad and the loop bricks (one open at a time), the display with title, sections and time,
// the key, download, Jam and help. On a phone the display is on top and the
// controls just under it, the key, download, Jam, help and feedback behind ⋯.
import { For, Show, createSignal, flush } from 'solid-js'
import { KEY_ROOTS } from '../key.js'
import { jb } from './state.js'
import { Sections } from './sections.jsx'
import { Listen } from './listen.jsx'
import { Play, Volume } from './transport.jsx'
import {
	BricksIcon,
	TableIcon,
	DownloadIcon,
	FeedbackIcon,
	HelloIcon,
	LoopIcon,
	PianoIcon,
	RollIcon,
	SidebarIcon,
	TogetherIcon,
} from './icons.jsx'

const MoreIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M4.5 10h.01M10 10h.01M15.5 10h.01" />
	</svg>
)

// The chord pad: a wheel with a triad on it.
const ChordIcon = () => (
	<svg viewBox="0 0 20 20">
		<circle cx="10" cy="10" r="6.5" />
		<path d="M10 3.5h.01M15.6 13.2h.01M4.4 13.2h.01" stroke-width="3.6" />
	</svg>
)

// What's under the roll. Neither owns the music: it plays on as you go between them.
const VIEWS = [
	['surface', 'Surface', 'Play along by drawing. The music keeps going.'],
	['score', 'Score', 'Write the song. The music keeps going.'],
]

// Bring the instrument keys back into reach on a small screen.
function show(id) {
	jb.setView(id)
	flush()
	if (id === 'surface') document.querySelector('.surface').scrollTop = 0
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function TopBar(props) {
	const [copied, setCopied] = createSignal(false)
	const [why, setWhy] = createSignal('')
	let copiedTimer
	let whyTimer
	function copy(url) {
		navigator.clipboard?.writeText(url).catch(() => {})
		setCopied(true)
		clearTimeout(copiedTimer)
		copiedTimer = setTimeout(() => setCopied(false), 2000)
	}
	function showWhy(msg) {
		setWhy(msg)
		clearTimeout(whyTimer)
		whyTimer = setTimeout(() => setWhy(''), 5000)
	}
	function startOrCopy(fresh = false) {
		setWhy('')
		if (!fresh && jb.loopjamId()) return copy(window.location.href)
		const res = jb.startLoopjam({ fresh })
		if (!res?.ok) return showWhy(res?.why || 'Can’t start a loopjam from this part.')
		copy(new URL(res.path, window.location.origin).href)
	}
	return (
		<header class="top">
			<span class="k wobbly songs-toggle">
				<button
					type="button"
					aria-controls="songs"
					aria-pressed={String(jb.songsOpen())}
					aria-description={jb.songsOpen() ? 'Hide songs' : 'Show songs'}
					onClick={() => jb.setSongsOpen((open) => !open)}
				>
					<SidebarIcon />
					<span>Songs</span>
				</button>
			</span>
			<Play />
			<Volume />
			<Listen />
			<span class="seg moulded view-switch" role="group" aria-label="View">
				<For each={VIEWS}>
					{([id, name, does]) => (
						<button type="button" aria-pressed={String(jb.view() === id)} aria-description={does} onClick={() => show(id)}>
							{name}
						</button>
					)}
				</For>
			</span>
			<span class="k wobbly loop-toggle">
				<button
					type="button"
					aria-pressed={String(jb.looping())}
					aria-label={jb.looping() ? 'Play the whole song again' : 'Loop the pattern you’re writing'}
					onClick={jb.toggleLoop}
				>
					<LoopIcon />
				</button>
			</span>
			<Show when={jb.view() === 'surface'}>
				<span class="k wobbly roll-toggle">
					<button
						type="button"
						aria-pressed={String(props.roll)}
						aria-label={props.roll ? 'Hide piano roll' : 'Show piano roll'}
						aria-controls="roll"
						aria-expanded={String(props.roll)}
						onClick={() => props.toggleRoll()}
					>
						<RollIcon />
					</button>
				</span>
				<span class="k wobbly table-toggle">
					<button
						type="button"
						aria-pressed={String(props.table)}
						aria-label={props.table ? 'Back to one track' : 'Play every track round the table'}
						aria-controls="table"
						onClick={() => props.toggleTable()}
					>
						<TableIcon />
					</button>
				</span>
			</Show>
			<span class="k wobbly loopjam-toggle">
				<button
					type="button"
					aria-pressed={String(Boolean(jb.loopjamId()))}
					aria-label={jb.loopjamId() ? 'Copy loopjam link' : 'Start a loopjam on this part'}
					onClick={() => startOrCopy(false)}
				>
					<TogetherIcon />
					<span>
						{copied()
							? 'Link copied'
							: jb.loopjamId()
								? jb.loopjamPeers() > 1
									? `Loopjam (${jb.loopjamPeers()})`
									: 'Copy link'
								: 'Loopjam'}
					</span>
				</button>
			</span>
			<Show when={!jb.loopjamId()}>
				<span class="k wobbly open-room-toggle">
					<button
						type="button"
						class={{ occupied: jb.openRoomPeers() > 0 }}
						aria-label={
							jb.openRoomPeers() > 0
								? `Join the open room (${jb.openRoomPeers()} ${jb.openRoomPeers() === 1 ? 'person' : 'people'} inside)`
								: 'Join the open room'
						}
						onClick={() => jb.joinOpenRoom()}
					>
						<Show when={jb.openRoomPeers() > 0}>
							<i class="live-dot" aria-hidden="true" />
						</Show>
						<span>{jb.openRoomPeers() > 0 ? `Open room · ${jb.openRoomPeers()}` : 'Open room'}</span>
					</button>
				</span>
			</Show>
			<Show when={why()}>
				<output class="loopjam-why" role="status">
					{why()}
				</output>
			</Show>
			<Show when={jb.loopjamId()}>
				<span class="seg moulded loopjam-tempo" role="group" aria-label="Loopjam tempo">
					<button type="button" aria-label="Slower" onClick={() => jb.setLoopjamTempo(-4)}>
						−
					</button>
					<span class="bpm" aria-live="off">
						{jb.loopjamBpm()}
					</span>
					<button type="button" aria-label="Faster" onClick={() => jb.setLoopjamTempo(4)}>
						+
					</button>
				</span>
				<input
					class="loopjam-name"
					type="text"
					maxlength="24"
					aria-label="Your name at the table"
					placeholder="Your name"
					value={jb.playerName()}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
					}}
					onBlur={(e) => jb.setPlayerName(e.currentTarget.value)}
				/>
				<span class="k wobbly loopjam-fresh">
					<button type="button" aria-label="Start a fresh empty loopjam" onClick={() => startOrCopy(true)}>
						Fresh
					</button>
				</span>
				<span class="k wobbly loopjam-leave">
					<button type="button" aria-label="Leave loopjam" onClick={jb.leaveLoopjam}>
						Leave
					</button>
				</span>
			</Show>
			<span class="k wobbly piano-toggle">
				<button
					type="button"
					aria-pressed={String(jb.piano())}
					aria-controls="piano"
					aria-expanded={String(jb.piano())}
					aria-label={jb.piano() ? 'Hide the piano' : 'Play and write notes on the piano'}
					onClick={jb.togglePiano}
				>
					<PianoIcon />
				</button>
			</span>
			<span class="k wobbly pad-toggle">
				<button
					type="button"
					aria-pressed={String(jb.padOpen())}
					aria-label={jb.padOpen() ? 'Hide the chord pad' : 'Tap chords into the pattern you’re in'}
					onClick={jb.togglePad}
				>
					<ChordIcon />
				</button>
			</span>
			<span class="k wobbly bricks-toggle">
				<button
					type="button"
					aria-pressed={String(jb.bricksOpen())}
					aria-label={jb.bricksOpen() ? 'Hide the loop bricks' : 'Drop loop bricks into the song'}
					onClick={jb.toggleBricks}
				>
					<BricksIcon />
				</button>
			</span>
			<Display />
			<span class="k wobbly more-toggle">
				<button type="button" popovertarget="more" aria-label="Open key, download, help and feedback">
					<MoreIcon />
				</button>
			</span>
			<div id="more" class="more pop" popover>
				<KeyPicker />
				<span class="k wobbly">
					<button
						class={{ unsaved: jb.unsaved(jb.name()) }}
						type="button"
						aria-label={jb.canSave ? 'Save to music/' : 'Download as a .song file'}
						onClick={jb.save}
					>
						<DownloadIcon />
					</button>
				</span>
				<span class="k wobbly hello-toggle">
					<button type="button" popovertarget="hello" aria-label="Help with what’s in front of you">
						<HelloIcon />
					</button>
				</span>
				<span class="k wobbly feedback-toggle">
					<button type="button" popovertarget="feedback" aria-label="Send feedback">
						<FeedbackIcon />
					</button>
				</span>
			</div>
		</header>
	)
}

// The black display: the song's title, its sections as they play, and how
// long it is.
function Display() {
	return (
		<div class="lcd">
			<Title />
			<Sections />
			<span id="time">
				{clock(jb.pos())} / {clock(jb.length(jb.song()))}
			</span>
		</div>
	)
}

// The song's title, written in place: click, type, Enter or click away to keep
// it, Esc to leave it as it was.
function Title() {
	const shown = () => {
		const b = jb.loopjamBacking()
		if (b) return `${b.title} · ${b.pattern}`
		if (jb.loopjamId() === 'open') return 'Open room'
		return jb.parsed().title
	}
	return (
		<input
			class="title"
			aria-label="Title"
			data-inspect="Song"
			aria-description={jb.loopjamId() ? 'Loopjam' : 'Rename the song'}
			readOnly={Boolean(jb.loopjamId())}
			spellcheck="false"
			value={shown()}
			onKeyDown={(e) => {
				if (e.key === 'Escape') e.currentTarget.value = shown()
				if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
			}}
			onBlur={(e) => {
				if (jb.loopjamId()) return
				jb.rename(e.currentTarget.value)
				flush()
				e.currentTarget.value = shown()
			}}
		/>
	)
}

// The key: its root behind one key, a tray of all twelve, and major or minor beside it.
function KeyPicker() {
	const root = () => {
		const k = jb.key()
		return KEY_ROOTS.includes(k.letter + k.acc) ? k.letter + k.acc : KEY_ROOTS[k.pc]
	}
	const mode = () => (jb.key().minor ? 'min' : 'maj')
	return (
		<>
			<span class="k key-root">
				<button type="button" popovertarget="roots" aria-description="Change key and transpose the song">
					{root()}
				</button>
			</span>
			<div id="roots" class="seg moulded" popover>
				<For each={KEY_ROOTS}>
					{(r) => (
						<button
							type="button"
							aria-pressed={String(r === root())}
							aria-description={`Transpose to ${r}`}
							onClick={(e) => {
								e.currentTarget.parentElement.hidePopover()
								jb.changeKey(r, mode())
							}}
						>
							{r}
						</button>
					)}
				</For>
			</div>
			<span class="seg moulded key-mode">
				<For each={['maj', 'min']}>
					{(m) => (
						<button
							type="button"
							aria-pressed={String(m === mode())}
							aria-description={m === 'maj' ? 'Switch to major' : 'Switch to minor'}
							onClick={() => jb.changeKey(root(), m)}
						>
							{m}
						</button>
					)}
				</For>
			</span>
		</>
	)
}
