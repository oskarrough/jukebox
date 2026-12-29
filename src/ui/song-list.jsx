// One folder per first tag, plus songs that live only in this browser.
import { createEffect, For, Show } from 'solid-js'
import { useNavigate } from '@solidjs/router'
import { jb, load, store } from './state.js'
import { PlusIcon } from './icons.jsx'
import { SoundKind } from './sound-kind.jsx'

// On a phone the list covers the page: choosing a song leaves it.
const leave = () => {
	if (matchMedia('(max-width: 720px)').matches) jb.setSongsOpen(false)
}

// Opening the current song in the sidebar mustn't expand a folder at home.
function folders(key, fallback = []) {
	const saved = new Map(load(key, fallback))
	return {
		open: (tag) => saved.get(tag),
		remember(tag, open) {
			saved.set(tag, open)
			store(key, [...saved])
		},
	}
}
const home = folders('jukebox:home-folders')
const sidebar = folders(
	'jukebox:folders',
	load('jukebox:closed-folders', []).map((tag) => [tag, false]),
)

// At Home the list is for browsing: only Home itself has a ×.
const droppable = (s) => (s.home || !jb.faceplate()) && jb.fateOf(s.name)

// Sends a song away, and leaves the focus in the list for ⌘Z.
function discard(name) {
	if (jb.fateOf(name) === 'delete' && !confirm(`Delete music/${name}.song from disk?`)) return
	const to = jb.discard(name)
	if (to) requestAnimationFrame(() => document.querySelector(`#songs [data-name="${to}"] .song`)?.focus())
}

// Makes a blank song, with the bricks open to start it.
function make() {
	jb.create()
	leave()
}

export function SongSidebar() {
	// Reveal the current song when the sidebar opens and on navigation, save or undo.
	createEffect(
		() => jb.songsOpen() && jb.name(),
		(name) => {
			if (!name) return
			requestAnimationFrame(() => {
				const row = document.querySelector('#songs .on')
				if (!row) return
				row.closest('details').open = true
				row.scrollIntoView({ block: 'nearest' })
			})
		},
	)
	return (
		<nav
			id="songs"
			class="songs"
			aria-label="Songs"
			onKeyDown={(e) => {
				if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key !== 'z' || !jb.gone()) return
				e.preventDefault()
				jb.undo()
			}}
		>
			<span class="k add">
				<button type="button" aria-label="New song" onClick={make}>
					<PlusIcon />
				</button>
			</span>
			<SongList />
			<Show when={jb.gone()}>
				<Show when={jb.gone()?.what === 'reset'}>
					<p class="kept">Home reset. Drawings and clips kept.</p>
				</Show>
				<span class="k undo">
					<button type="button" aria-description="Restore the song (⌘Z)" onClick={jb.undo}>
						Undo
					</button>
				</span>
			</Show>
		</nav>
	)
}

// Home and named songs remember their own open folders.
function SongList() {
	const navigate = useNavigate()
	const remembered = () => (jb.faceplate() ? home : sidebar)
	return (
		<div class="list">
			<For each={jb.folders()} keyed={(folder) => folder.tag}>
				{(folder) => (
					<details
						open={remembered().open(folder().tag) ?? (!jb.faceplate() && folder().tag !== 'demo')}
						onToggle={(e) => remembered().remember(folder().tag, e.currentTarget.open)}
					>
						<summary>
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<path class="shut" d="M2 5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" />
								<path
									class="open"
									d="M16 9V7a1 1 0 0 0-1-1h-5L8 4H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12.3a1 1 0 0 0 .9-.6l2.4-5a1 1 0 0 0-.9-1.4H6.3a1 1 0 0 0-.9.6L2.3 15.7"
								/>
							</svg>
							{folder().tag === null ? 'Browser drafts' : folder().tag || 'Untagged'}
							<small>{folder().entries.length}</small>
						</summary>
						<For each={folder().entries} keyed={(s) => s.name}>
							{(s) => (
								<div
									class="entry"
									data-name={s().name}
									onKeyDown={(e) => {
										if (!droppable(s()) || (e.key !== 'Backspace' && e.key !== 'Delete')) return
										e.preventDefault()
										discard(s().name)
									}}
								>
									<button
										type="button"
										class={{ song: true, on: s().name === jb.name(), unsaved: jb.unsaved(s().name) }}
										aria-description={s().home ? 'Back to your drawing' : s().song.about || `Play ${s().song.title}`}
										onClick={(e) => {
											e.currentTarget.focus()
											if (s().home) {
												if (!jb.faceplate()) navigate('/', { scroll: false, resolve: false })
												return leave()
											}
											if (jb.faceplate()) jb.setView('score')
											jb.pick(s().name)
											if (!jb.live()) jb.play()
											leave()
										}}
									>
										<i />
										<span>{s().song.title}</span>
										<Show when={folder().tag === 'demo' && s().song.voices[0]?.inst}>{(inst) => <SoundKind inst={inst()} />}</Show>
									</button>
									<Show when={droppable(s())}>
										<button
											type="button"
											class="drop"
											aria-label={
												s().home
													? 'Reset Home’s score and title, but keep drawings and clips (⌫)'
													: s().made
														? 'Discard browser draft (⌫)'
														: jb.unsaved(s().name)
															? 'Discard unsaved changes (⌫)'
															: `Delete music/${s().name}.song from disk… (⌫)`
											}
											onClick={(e) => {
												// On touch only the open song has a visible ×. A tap on another row still chooses the song.
												if (e.pointerType === 'touch' && s().name !== jb.name()) return e.currentTarget.previousElementSibling.click()
												discard(s().name)
											}}
										>
											<Show when={jb.fateOf(s().name) === 'delete'} fallback={s().made || s().home ? '×' : '↶'}>
												<svg viewBox="0 0 20 20" aria-hidden="true">
													<path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8.5 8v6m3-6v6" />
												</svg>
											</Show>
										</button>
									</Show>
								</div>
							)}
						</For>
					</details>
				)}
			</For>
		</div>
	)
}
