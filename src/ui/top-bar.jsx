// Solo, the display is the song arrangement. In a room there's just one loop:
// use that space for who's here and trade the writing tools for room controls.
import { For, Show, createSignal, flush } from 'solid-js'
import { KEY_ROOTS } from '../key.js'
import { jb } from './state.js'
import { OPEN_ROOM, SEATS } from '../loopjam/loopjam.js'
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
	async function copy(url) {
		try {
			await navigator.clipboard.writeText(url)
		} catch {
			window.prompt('Copy this link to invite someone:', url)
			return
		}
		setCopied(true)
		clearTimeout(copiedTimer)
		copiedTimer = setTimeout(() => setCopied(false), 2000)
	}
	function showWhy(msg) {
		setWhy(msg)
		clearTimeout(whyTimer)
		whyTimer = setTimeout(() => setWhy(''), 5000)
	}
	function startRoom(fresh = false) {
		setWhy('')
		const res = jb.startLoopjam({ fresh })
		if (!res?.ok) return showWhy(res?.why || 'Can’t start a loopjam from this part.')
		copy(new URL(res.path, window.location.origin).href)
	}
	return (
		<header class={{ top: true, 'in-room': !!jb.loopjamId() }}>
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
			{/* The inspector can still open the score. Keep the way back. */}
			<Show when={!jb.loopjamId() || jb.view() === 'score'}>
				<span class="seg moulded view-switch" role="group" aria-label="View">
					<For each={VIEWS}>
						{([id, name, does]) => (
							<button type="button" aria-pressed={String(jb.view() === id)} aria-description={does} onClick={() => show(id)}>
								{name}
							</button>
						)}
					</For>
				</span>
			</Show>
			<Show when={!jb.loopjamId()}>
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
			</Show>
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
			<Show when={!jb.loopjamId()}>
				<span class="k wobbly loopjam-toggle">
					<button type="button" aria-label="Start a loopjam on this part" onClick={() => startRoom()}>
						<TogetherIcon />
						<span>Loopjam</span>
					</button>
				</span>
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
				<Show when={why()}>
					<output class="loopjam-why" role="status">
						{why()}
					</output>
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
			</Show>
			<Display />
			<Show when={jb.loopjamId()}>
				<span class="k wobbly loopjam-toggle">
					<button type="button" aria-description="Copy the link to this room" onClick={() => copy(window.location.href)}>
						<Show when={!copied()}>
							<TogetherIcon />
						</Show>
						<span aria-live="polite">{copied() ? 'Link copied' : 'Invite'}</span>
					</button>
				</span>
				<span class="k wobbly loopjam-leave">
					<button type="button" aria-label="Leave loopjam" onClick={jb.leaveLoopjam}>
						Leave
					</button>
				</span>
			</Show>
			<span class="k wobbly more-toggle">
				<button
					type="button"
					popovertarget="more"
					aria-label={jb.loopjamId() ? 'Your name, new room, help and feedback' : 'Open key, download, help and feedback'}
				>
					<MoreIcon />
				</button>
			</span>
			<div id="more" class="more pop" popover>
				<Show when={jb.loopjamId()}>
					<label>
						Your name{' '}
						<input
							class="loopjam-name"
							type="text"
							maxlength="24"
							aria-label="Your name at the table"
							placeholder="Optional"
							value={jb.playerName()}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
							}}
							onBlur={(e) => jb.setPlayerName(e.currentTarget.value)}
						/>
					</label>
					<span class="k wobbly">
						<button
							type="button"
							popovertarget="more"
							popovertargetaction="hide"
							aria-describedby="new-room-help"
							onClick={() => startRoom(true)}
						>
							New room
						</button>
					</span>
					<p id="new-room-help">New room takes you to an empty table and copies its link. Everyone else keeps playing here.</p>
				</Show>
				<Show when={!jb.loopjamId()}>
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
				</Show>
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

function Display() {
	return (
		<div class="lcd">
			<Show
				when={jb.loopjamId()}
				fallback={
					<>
						<Title />
						<Sections />
					</>
				}
			>
				<RoomDisplay />
			</Show>
			<span id="time">
				{clock(jb.pos())} / {clock(jb.length(jb.song()))}
			</span>
		</div>
	)
}

function RoomDisplay() {
	const title = () => {
		const b = jb.loopjamBacking()
		if (b) return `${b.title} · ${b.pattern}`
		return jb.loopjamId() === OPEN_ROOM ? 'Open room' : 'Loopjam'
	}
	const names = () =>
		jb
			.loopjamPeers()
			.map((peer) => {
				if (peer.id === jb.loopjam()?.transport.id) return peer.name ? `${peer.name} (you)` : 'You'
				const seat = SEATS.indexOf(peer.seat)
				return peer.name || (seat < 0 ? 'Listener' : `Player ${seat + 1}`)
			})
			.join(', ')
	return (
		<>
			<strong aria-description={title()}>{title()}</strong>
			<span class="loopjam-people" role="status">
				<Show when={jb.loopjamPeers().length > 0}>
					{jb.loopjamPeers().length} here
					<span aria-description={names()}>{names()}</span>
				</Show>
			</span>
		</>
	)
}

// The song's title, written in place: click, type, Enter or click away to keep
// it, Esc to leave it as it was.
function Title() {
	return (
		<input
			class="title"
			aria-label="Title"
			data-inspect="Song"
			aria-description="Rename the song"
			spellcheck="false"
			value={jb.parsed().title}
			onKeyDown={(e) => {
				if (e.key === 'Escape') e.currentTarget.value = jb.parsed().title
				if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
			}}
			onBlur={(e) => {
				jb.rename(e.currentTarget.value)
				flush()
				e.currentTarget.value = jb.parsed().title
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
