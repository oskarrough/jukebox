import { For } from 'solid-js'
import { registry } from '../../jam/src/instruments/index.js'
import { playable, surfaceHelp } from '../../tools/surfaces.js'

// oxlint-disable-next-line solid/no-innerhtml -- the glyphs are Jam's own source
export const Glyph = (props) => <svg class="glyph" viewBox="0 0 32 32" aria-hidden="true" innerHTML={props.of.glyph} />

// On its own below the sheet, or in the full player's strip above it.
export function SurfacePicker(props) {
	const current = () => registry.get(props.surface)
	return (
		<>
			<span class="k">
				<button type="button" popovertarget="pick-surface" data-inspect="Playing surface" aria-description="Change surface">
					<Glyph of={current()} />
					<span>{current().name}</span>
				</button>
			</span>
			<div id="pick-surface" class="pop pick" popover>
				<div class="seg" role="group" aria-label="Surface">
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
