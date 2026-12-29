// What you hear: one sound, or one for each row on Drums and Gears.
import { For, Show } from 'solid-js'
import { rowLayout, rowLabel } from '../../tools/surfaces.js'
import { DISABLED_SOUNDS, GROUPS } from '../instruments.js'
import { SoundKind, soundKind } from './sound-kind.jsx'

export function SoundPicker(props) {
	let input
	function choose() {
		const files = [...input.files]
		input.value = '' // let the player choose the same clip again
		if (!files.length) return
		input.closest('[popover]').hidePopover()
		props.loadClip(files)
	}
	// There's no instrument until the surface has loaded.
	const sound = () => props.instrument?.sound().inst ?? 'guitar'
	const layout = () => props.instrument && rowLayout(props.instrument.surface)
	const description = () => {
		if (props.instrument?.sample) return 'Change sound'
		const kinds = layout() ? props.instrument.rows.map((v) => `${v.inst}: ${soundKind(v.inst)}`).join(', ') : soundKind(sound())
		return `${kinds}. Change sound`
	}
	let picker
	return (
		<>
			<span class="k">
				<button ref={picker} type="button" popovertarget="sound-picker" data-inspect="Sound" aria-description={description()}>
					<Show
						when={props.instrument?.sample}
						fallback={
							<Show
								when={layout()}
								fallback={
									<span>
										{sound()}
										<span aria-hidden="true">
											<SoundKind inst={sound()} />
										</span>
									</span>
								}
							>
								<span>
									<For each={props.instrument.rows}>{(v) => <span data-kind={soundKind(v.inst)}>{v.inst}</span>}</For>
								</span>
							</Show>
						}
					>
						{(clip) => (
							<span title={clip().name} style={{ 'max-width': '12rem', overflow: 'hidden', 'text-overflow': 'ellipsis' }}>
								Sample · {clip().name}
							</span>
						)}
					</Show>
				</button>
			</span>
			{/* It stays open as you try sounds; playing the surface puts it away. */}
			<div
				id="sound-picker"
				class="pop picker"
				popover
				onToggle={(e) => e.currentTarget.querySelector('.sounds [aria-pressed="true"]')?.scrollIntoView({ block: 'center' })}
			>
				<div class="sound-options">
					<button
						type="button"
						class="more-about"
						aria-haspopup="dialog"
						onClick={(e) => {
							e.currentTarget.closest('[popover]').hidePopover()
							props.inspect('Sound', undefined, picker)
						}}
					>
						Find and preview sounds ›
					</button>
					<Show when={props.loadClip && !layout()}>
						<div class="clip">
							<input ref={input} hidden type="file" accept="audio/*" onChange={choose} />
							<span class="k">
								<button type="button" onClick={() => input.click()} aria-describedby="clip-limit">
									Choose clip
								</button>
							</span>
							<span id="clip-limit">Up to 5 seconds · 2 MB · stays on this device</span>
						</div>
					</Show>
					<Show when={layout()}>
						<div class="seg moulded rows">
							<For each={[2, 1, 0]}>
								{(row) => (
									<button
										type="button"
										aria-pressed={String(props.instrument.row === row)}
										aria-description={`${soundKind(props.instrument.rows[row].inst)}. ${rowLabel(props.instrument.surface, row)}`}
										onClick={() => props.select({ row })}
									>
										<span data-kind={soundKind(props.instrument.rows[row].inst)}>
											{props.instrument.surface === 'gears' ? layout()[row].name : layout()[row].mark} {props.instrument.rows[row].inst}
										</span>
									</button>
								)}
							</For>
						</div>
					</Show>
					<div class="sound-legend">
						<SoundKind label="Physical" />
						<SoundKind label="Synth" />
					</div>
				</div>
				<div class="sounds">
					<For each={GROUPS}>
						{([group, list]) => (
							<>
								<h3>{group}</h3>
								<div class="seg moulded">
									<For each={list.filter(([inst]) => !DISABLED_SOUNDS.has(inst))}>
										{([inst, does]) => (
											<button
												type="button"
												aria-pressed={String(sound() === inst)}
												aria-description={`${soundKind(inst)}. ${does}`}
												onClick={() => props.select({ sound: { inst } })}
											>
												<span data-kind={soundKind(inst)}>{inst}</span>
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
