// What you hear: one sound, or one for each row on Drums and Gears.
import { For, Show } from 'solid-js'
import { rowLayout, rowLabel } from '../../tools/surfaces.js'
import { GROUPS } from '../instruments.js'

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
	return (
		<>
			<span class="k">
				<button type="button" popovertarget="sound-picker" aria-description="Change sound">
					<Show when={props.instrument?.sample} fallback={layout() ? props.instrument.rows.map((v) => v.inst).join(' ') : sound()}>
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
				<Show when={props.instrument && !layout()}>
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
									aria-description={rowLabel(props.instrument.surface, row)}
									onClick={() => props.select({ row })}
								>
									{props.instrument.surface === 'gears' ? layout()[row].name : layout()[row].mark} {props.instrument.rows[row].inst}
								</button>
							)}
						</For>
					</div>
				</Show>
				<div class="sounds">
					<For each={GROUPS}>
						{([group, list]) => (
							<>
								<h3>{group}</h3>
								<div class="seg moulded">
									<For each={list}>
										{([inst, does]) => (
											<button
												type="button"
												aria-pressed={String(sound() === inst)}
												aria-description={does}
												onClick={() => props.select({ sound: { inst } })}
											>
												{inst}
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
