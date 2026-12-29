// One folder per first tag, plus songs that live only in this browser.
import { createEffect, For, Show } from 'solid-js'
import { jb } from './state.js'
import { PlusIcon } from './Icons.jsx'

// On a phone the list covers the page: choosing a song leaves it.
const leave = () => {
	if (matchMedia('(max-width: 720px)').matches) jb.setSongsOpen(false)
}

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

export function SongList() {
	// Reveal the selected file on navigation, including save and undo.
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
			onKeyDown={(e) => {
				if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key !== 'z' || !jb.gone()) return
				e.preventDefault()
				jb.undo()
			}}
		>
			<span class="k add">
				<button type="button" title="Start a new song" onClick={make}>
					<PlusIcon />
				</button>
			</span>
			<div class="list">
				<For each={jb.folders()} keyed={(folder) => folder.tag}>
					{(folder) => (
						<details open>
							<summary>
								<svg viewBox="0 0 20 20" aria-hidden="true">
									<path d="M2 5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" />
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
											if (e.key !== 'Backspace' && e.key !== 'Delete') return
											e.preventDefault()
											discard(s().name)
										}}
									>
										<button
											type="button"
											class={{ song: true, on: s().name === jb.name(), unsaved: jb.unsaved(s().name) }}
											title={s().song?.about || `Open ${s().name}`}
											onClick={(e) => {
												e.currentTarget.focus()
												jb.pick(s().name)
												if (!jb.live()) jb.play()
												leave()
											}}
										>
											<i />
											<span>{s().song?.title || s().name}</span>
										</button>
										<Show when={jb.fateOf(s().name)}>
											<button
												type="button"
												class="drop"
												title={
													s().made
														? 'Discard browser draft (⌫)'
														: jb.unsaved(s().name)
															? 'Discard unsaved changes (⌫)'
															: `Delete music/${s().name}.song from disk… (⌫)`
												}
												onClick={() => discard(s().name)}
											>
												<Show when={jb.fateOf(s().name) === 'delete'} fallback={s().made ? '×' : '↶'}>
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
			<Show when={jb.gone()}>
				<span class="k undo">
					<button type="button" title="Bring the song back (⌘Z)" onClick={jb.undo}>
						Undo
					</button>
				</span>
			</Show>
		</nav>
	)
}
