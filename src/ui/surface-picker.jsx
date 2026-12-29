import { For } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { playable, surfaceHelp } from '../../tools/surfaces.js'

// oxlint-disable-next-line solid/no-innerhtml -- the glyphs are Jam's own source
export const Glyph = (props) => <svg class="glyph" viewBox="0 0 32 32" aria-hidden="true" innerHTML={props.of.glyph} />

// How you play, beside the controls for this surface.
export function SurfacePicker(props) {
	const current = () => registry.get(props.surface)
	let picker
	return (
		<>
			<span class="k">
				<button ref={picker} type="button" popovertarget="surface-picker" data-inspect="Playing surface" aria-description="Change surface">
					<Glyph of={current()} />
					<span>{current().name}</span>
				</button>
			</span>
			<div id="surface-picker" class="pop picker" popover>
				<button
					type="button"
					class="more-about"
					aria-haspopup="dialog"
					onClick={(e) => {
						e.currentTarget.closest('[popover]').hidePopover()
						props.inspect('Playing surface', undefined, picker)
					}}
				>
					How to play {current().name} ›
				</button>
				<div class="seg moulded" role="group" aria-label="Surface">
					<For each={playable}>
						{(it) => (
							<button
								type="button"
								aria-pressed={String(props.surface === it.id)}
								data-surface={it.id}
								aria-description={surfaceHelp(it.id)}
								onClick={(e) => {
									props.select({ surface: it.id })
									e.currentTarget.closest('[popover]').hidePopover()
								}}
							>
								<Glyph of={it} />
								{it.name}
							</button>
						)}
					</For>
				</div>
			</div>
		</>
	)
}
