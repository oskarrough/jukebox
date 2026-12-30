// The jukebox page: every song in music/, to play over, write, edit and replay.
// The address bar links to what's playing. State and actions live in ui/state.js;
// each part of the page is a component in ui/.
import { Loading, Show, createEffect, createMemo, createSignal, lazy, onSettled, untrack } from 'solid-js'
import { createRouter, useLocation, useNavigate } from '@solidjs/router'
import { read, write } from './ui/address.js'
import { jb } from './ui/state.js'
import { pageKeydown } from './ui/page-keys.js'
import { drawn, starting } from './ui/ready.js'
import { TopBar } from './ui/top-bar.jsx'
import { SongSidebar } from './ui/song-list.jsx'
import { Roll } from './ui/roll.jsx'
import { Surface } from './ui/surface.jsx'
import { tooltips } from './ui/tooltips.js'
import { Guide } from './ui/guide.jsx'
import { Hello } from './ui/hello.jsx'
import { Feedback } from './ui/feedback.jsx'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/fraunces/wght-italic.css'
import '@fontsource-variable/inter'
import '@fontsource/ia-writer-mono/latin-400.css'
import '@fontsource/ia-writer-mono/latin-400-italic.css'
import '@fontsource/ia-writer-mono/latin-700.css'
import './theme.css'
import './app.css'
import './ui/kit.css'
import './ui/corners.css'

// Load the illustrated song and the score editor only on their own pages.
// When the shell offers a reload, Vite returns no module. Don't tear down the player.
const part = (load) => lazy(async () => (await load()) ?? { default: () => null })
const About = part(() => import('./ui/about.jsx'))
const Editor = part(() => import('./ui/editor.jsx').then((m) => ({ default: m.Editor })))

// A /play link names only a pairing. Back should also know which song it was on.
function useAsked() {
	const location = useLocation()
	return createMemo(() => ({ ...read(location.pathname, location.search, import.meta.env.DEV), owner: location.state?.song }))
}

// One editor and transport. A song change puts away the old drawing before opening the next one.
function Machine() {
	const asked = useAsked()
	const [roll, setRoll] = createSignal(!untrack(asked).resume && !untrack(asked).loopjam)
	const [table, setTable] = createSignal(Boolean(untrack(asked).loopjam))
	const [scoreShown, setScoreShown] = createSignal(false)
	createEffect(
		() => jb.loopjamId(),
		(id) => {
			if (id) setTable(true)
		},
	)
	createEffect(
		() => Boolean(jb.link()) && jb.view() === 'score',
		(isScore) => {
			if (!isScore || untrack(scoreShown)) return
			starting('score')
			setScoreShown(true)
		},
	)
	const visible = () => jb.view() === 'score' || (roll() && !table()) || jb.piano() || jb.padOpen() || jb.bricksOpen()
	function toggleRoll() {
		if (jb.piano()) jb.togglePiano()
		if (jb.padOpen()) jb.togglePad()
		if (jb.bricksOpen()) jb.toggleBricks()
		setRoll(!visible())
		setTable(false)
	}
	return (
		<>
			<TopBar roll={visible()} toggleRoll={toggleRoll} table={table()} toggleTable={() => setTable((on) => !on)} />
			<SongSidebar />
			<Show when={visible()}>
				<Roll />
			</Show>
			<Show when={scoreShown()}>
				<Loading>
					<Editor />
				</Loading>
			</Show>
			<Show when={jb.loopjamId() ? `room:${jb.loopjamId()}` : jb.link()?.song} keyed>
				{(key) => (
					<Surface
						song={jb.loopjamId() ? key : jb.link().song}
						loopjamId={jb.loopjamId()}
						loopjam={jb.loopjam()}
						table={table()}
						pair={jb.pair()}
						onPick={jb.pickedPair}
					/>
				)}
			</Show>
			<Hello />
			<Guide />
			<Feedback />
			<NeedsHttps />
		</>
	)
}

// Only links that ask for it are the router's: the ones to Jam, the tools and the guide's songs load
// their own pages, as they always have.
const Router = createRouter({
	routes: [
		{
			path: '/about',
			component: () => (
				<Loading>
					<About />
				</Loading>
			),
		},
		{
			component: Session,
			children: [{ path: ['/', '/song/:slug', '/play/:surface/:sound', '/room/:room', '/jukebox', '*other'], component: Machine }],
		},
	],
	explicitLinks: true,
})

// One session of music above every view: it starts once, and a change of address changes what shows
// and which song is open without stopping what plays.
function Session(props) {
	const location = useLocation()
	const navigate = useNavigate()
	const asked = useAsked()
	// The addresses the session wrote itself and hasn't seen arrive: those aren't asking for anything.
	const wrote = new Set()
	let latest = null
	createEffect(
		() => [asked(), location.pathname + location.search],
		([a, here]) => {
			if (wrote.has(here)) {
				if (here === latest) {
					wrote.clear()
					latest = null
				}
				return
			}
			jb.go(a)
		},
		{ defer: true },
	)
	// The address bar links to what's playing: /song/konvoi?kind=convoy&d=20&car=1.
	createEffect(
		() => jb.link(),
		(now, before) => {
			if (!now) return
			drawn('song')
			const to = write(now)
			// Against the last one written if it's still on its way, else the one in the address bar.
			const state = now.pair ? { song: now.song } : undefined
			if (to === (latest ?? window.location.pathname + window.location.search)) {
				if (!latest && now.pair && history.state?.song !== now.song) history.replaceState({ ...history.state, ...state }, '')
				return
			}
			wrote.add((latest = to))
			// Picking a song adds one Back step. Editing, saving and changing views stay on that step.
			const picked = before && before.visit !== now.visit
			navigate(to, { replace: !picked, scroll: false, resolve: false, state })
		},
	)
	onSettled(tooltips)
	onSettled(() => {
		starting('song')
		const stopBoot = jb.boot(asked())
		// Space plays outside inputs; ⌘↩ plays anywhere.
		const keys = (e) => pageKeydown(e, jb.toggle)
		// A brick dropped anywhere on the machine goes into the song.
		const over = (e) => {
			if (e.dataTransfer.types.includes('application/x-brick')) e.preventDefault()
		}
		const dropped = (e) => {
			const id = e.dataTransfer.getData('application/x-brick')
			jb.setDragging(false)
			if (!id) return
			e.preventDefault()
			jb.drop(id)
		}
		document.addEventListener('keydown', keys)
		document.addEventListener('dragover', over)
		document.addEventListener('drop', dropped)
		return () => {
			stopBoot()
			document.removeEventListener('keydown', keys)
			document.removeEventListener('dragover', over)
			document.removeEventListener('drop', dropped)
		}
	})

	return (
		<main
			class={{
				app: true,
				'songs-open': jb.songsOpen(),
				live: jb.live(),
				'view-surface': jb.view() === 'surface',
				dragging: jb.dragging(),
			}}
		>
			{props.children}
		</main>
	)
}

// Browsers give live audio only to https and localhost.
function NeedsHttps() {
	const [shown, setShown] = createSignal(false)
	onSettled(() => void setShown(!window.isSecureContext))
	return (
		<Show when={shown()}>
			<p class="needs-https" role="status">
				Open the Jukebox at its https address to hear everything. Here, hi-hats, ride, crash and conga are silent, and Strum’s guitar is
				only a stand-in.
			</p>
		</Show>
	)
}

export default function App() {
	return <Router />
}
