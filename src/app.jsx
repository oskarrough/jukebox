// The jukebox page: every song in music/, to play over, write, edit and replay,
// and to hear the way the game places it. The address bar always links to what's
// playing: /song/sonnenallee?kind=bar&d=6. State and actions live in ui/state.js;
// each part of the page is a component in ui/.
import { Show, createEffect, createMemo, onSettled } from 'solid-js'
import { createRouter, useLocation, useNavigate } from '@solidjs/router'
import { read, write } from './ui/address.js'
import { jb } from './ui/state.js'
import { pageKeydown } from './ui/shortcuts.js'
import { TopBar } from './ui/top-bar.jsx'
import { SongSidebar } from './ui/song-list.jsx'
import { Roll } from './ui/roll.jsx'
import { Editor } from './ui/editor.jsx'
import { Surface } from './ui/surface.jsx'
import { Faceplate } from './ui/faceplate.jsx'
import { tooltips } from './ui/tooltips.js'
import { GamePanel } from './ui/game-panel.jsx'
import { Guide } from './ui/guide.jsx'
import { Feedback } from './ui/feedback.jsx'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/fraunces/wght-italic.css'
import '@fontsource-variable/inter'
import '@fontsource/ia-writer-mono/400.css'
import '@fontsource/ia-writer-mono/400-italic.css'
import '@fontsource/ia-writer-mono/700.css'
import './theme.css'
import './app.css'
import './ui/kit.css'
import './ui/corners.css'

// A song's own address, /song/konvoi, needs a host that serves the page at every path. The dev server
// does; the production host answers 404 there, so until it's told otherwise the song stays in ?song=.
const DEEP = import.meta.env.DEV

// What the address asks for (ui/address.js). An experiment, in dev only: the plain address opens just
// the faceplate. A song's address and every ?link open the whole page.
function useAsked() {
	const location = useLocation()
	return createMemo(() => read(location.pathname, location.search, import.meta.env.DEV))
}

// The whole page, or the faceplate alone. One route with every address the page answers to, so
// it stays as it is from one song's address to the next.
function Machine() {
	const asked = useAsked()
	const faceplate = createMemo(() => asked().faceplate)
	const navigate = useNavigate()
	// On a link to a surface and sound, the address follows what you then choose by hand. A surface
	// with a sound for each row has no such link, so there it's the plain address.
	const picked = (pair) => {
		if (!asked().pair) return
		navigate(pair ? `/play/${pair.surface}/${pair.sound}` : '/', { replace: true, scroll: false, resolve: false })
	}
	const onSong = (song) => navigate(write({ song }, DEEP), { scroll: false, resolve: false })
	return (
		<Show when={!faceplate()} fallback={<Faceplate tracks={asked().tracks} pair={asked().pair} onPick={picked} onSong={onSong} />}>
			<TopBar />
			<SongSidebar />
			<Roll />
			<Editor />
			<Surface />
			<GamePanel />
			<Guide />
			<Feedback />
		</Show>
	)
}

// Only links that ask for it are the router's: the ones to Jam, the tools and the guide's songs load
// their own pages, as they always have.
const Router = createRouter({
	routes: [{ path: ['/', '/song/:slug', '/play/:surface/:sound', '/jukebox', '*other'], component: Machine }],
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
		(now) => {
			if (!now) return
			const to = write(now, DEEP)
			// Against the last one written if it's still on its way, else the one in the address bar.
			if (to === (latest ?? window.location.pathname + window.location.search)) return
			wrote.add((latest = to))
			navigate(to, { replace: true, scroll: false, resolve: false })
		},
	)
	onSettled(tooltips)
	onSettled(() => {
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
				'view-faceplate': jb.faceplate(),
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

export default function App() {
	return <Router>{(props) => <Session>{props.children}</Session>}</Router>
}
