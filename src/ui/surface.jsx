// Jam's playing surfaces under the roll. Load on recovery or when a surface first shows,
// so a link to a score never waits for it.
import { createEffect, createSignal, onSettled, Show, untrack } from 'solid-js'
import { Faceplate } from './faceplate.jsx'
import { drawn, starting } from './ready.js'
import { jb } from './state.js'
import { drawing } from './surface-draft.js'
import './surface.css'

export function Surface(props) {
	let root
	let stage
	const [hands, setHands] = createSignal(null)
	const picking = () => hands()?.picking() ?? false
	// A failed drop only applies to that instrument, not to the next track or sound.
	const [error, setError] = createSignal(() => {
		hands()?.instrument()
		return ''
	})
	async function loadClip(files) {
		setError('')
		try {
			await hands().loadClip(files)
		} catch (err) {
			setError(err.message)
		}
	}
	function drop(e) {
		if (!e.dataTransfer.files.length) return
		e.preventDefault()
		if (!hands()) return
		const track = e.target.closest('[data-track]')
		if (track) hands().focus(Number(track.dataset.track))
		loadClip([...e.dataTransfer.files])
	}
	const store = untrack(() =>
		props.loopjamId
			? {
					song: props.song,
					draft: null,
					clips: null,
					version: () => props.song,
					opened() {},
					save() {},
				}
			: drawing(props.song),
	)
	let asked = false
	let gone = false
	let unmount
	createEffect(
		() => {
			if (props.loopjamId) return Boolean(props.loopjam)
			return jb.view() === 'surface' || !!store.draft || !!store.clips
		},
		(needed) => {
			if (!needed || asked) return
			asked = true
			starting('surface')
			const session = untrack(() => props.loopjam)
			import('../../tools/play.js').then(({ mountSurface }) => {
				if (gone) return
				unmount = mountSurface(root, jb, setHands, store, session)
				drawn('surface')
			})
		},
	)
	createEffect(
		() => [hands(), props.table && jb.view() === 'surface'],
		([ready, table]) => void ready?.showTable(table ? stage : null),
	)
	// One left running would go on playing, and save over the one that took its place.
	onSettled(() => () => {
		gone = true
		unmount?.()
	})
	return (
		<section class="surface" hidden={jb.view() !== 'surface'} ref={root} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
			<div class="faceplate">
				<Show when={hands()} keyed>
					{(ready) => (
						<Faceplate hands={ready} pair={props.pair} loopjam={props.loopjam} onPick={props.onPick} loadClip={loadClip} error={error()} />
					)}
				</Show>
				<span class="k options">
					<button type="button" popovertarget="edit" aria-description="Drawing tools and help">
						Tools
					</button>
				</span>
				<div class="tools pop" id="edit" popover>
					<span id="help" />
					<span class="k" id="stepTools" hidden>
						<button
							type="button"
							id="fog"
							data-inspect="Fog"
							aria-pressed="false"
							aria-description="Paint fog over notes so they play less often."
						>
							Fog
						</button>
						<button
							type="button"
							id="erase"
							data-inspect="Playing surface"
							aria-pressed="false"
							aria-description="Rub out what you drew, or just the fog while Fog is on. Holding Shift does the same."
						>
							Erase
						</button>
					</span>
					<span class="k">
						<button
							type="button"
							id="example"
							data-inspect="Track"
							aria-description="Fill the empty surface with a drawing you can change."
						>
							Try an example
						</button>
					</span>
					<span class="k">
						<button type="button" id="undo-stroke" onClick={() => hands()?.undo()}>
							Undo
						</button>
					</span>
					<span class="k">
						<button type="button" id="clear" data-inspect="Track" />
					</span>
					<span class="k">
						<button
							type="button"
							data-inspect="Instruments"
							onClick={(e) => {
								e.currentTarget.closest('[popover]').hidePopover()
								hands()?.inspect('Instruments', undefined, root.querySelector('[popovertarget=edit]'))
							}}
						>
							Instruments ›
						</button>
					</span>
				</div>
			</div>
			<div class="deck">
				<output id="quiet" />
				<div class="sheet">
					<canvas id="surface" hidden={props.table} data-inspect="Playing surface" />
					<div id="table" hidden={!props.table} ref={stage} />
					<div class="readout">
						<button
							type="button"

							aria-label="Song and pattern"
							aria-description="Choose a song or pattern to play over"
							aria-haspopup="dialog"
							data-inspect="Song"
							onClick={(e) => hands()?.inspect('Song', undefined, e.currentTarget)}
						>
							<span id="position" aria-live="off" />
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<path d="M5 12l5-5 5 5" />
							</svg>
						</button>
						<div id="notes" />
						<Show when={picking()}>
							<span role="status">Pick a mark or control</span>
						</Show>
						<button
							type="button"
							id="inspect"
							aria-label={picking() ? 'Cancel' : 'Inspect'}
							aria-pressed={String(picking())}
							aria-description="Pick a control or mark to look inside it"
							onClick={() => hands()?.toggleInspect()}
						>
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<circle cx="8" cy="8" r="5.5" />
								<path d="m12.2 12.2 5 5" />
							</svg>
							<span>{picking() ? 'Cancel' : 'Inspect'}</span>
						</button>
						<button
							type="button"
							aria-description="Keep a loop or see the notes you played"
							aria-haspopup="dialog"
							data-inspect="Notes"
							onClick={(e) => hands()?.inspect('Notes', undefined, e.currentTarget)}
						>
							Notes
						</button>
						<Show when={jb.song()?.voices.length}>
							<button
								type="button"
								class="backing"
								data-inspect="Mix"
								aria-pressed={String(jb.backing())}
								aria-description="Turn the song’s own voices on or off."
								onClick={() => jb.setBacking((on) => !on)}
							>
								Backing
							</button>
						</Show>
						<button
							type="button"
							aria-label="Mix"
							aria-description="Adjust levels or mute tracks"
							aria-haspopup="dialog"
							data-inspect="Mix"
							onClick={(e) => hands()?.inspect('Mix', undefined, e.currentTarget)}
						>
							Mix
							<meter id="level" aria-label="Level" value="0" />
						</button>
					</div>
				</div>
			</div>
			<div class="pop" popover id="inspector" role="dialog" aria-labelledby="detail-title" />
		</section>
	)
}
