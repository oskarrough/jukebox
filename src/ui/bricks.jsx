import { For } from 'solid-js'
import { HIT_STEP } from '../score.js'
import { BRICKS } from '../bricks.js'
import { jb } from './state.js'

// A loop brick: hover to hear it, click or tap to add it to every pattern, or
// drag it onto the song, or onto one pattern up in the display. A tap adds it
// and the song plays it, so it isn't heard twice.
export function Bricks() {
	// Where a brick's voice is in the song, once it's placed.
	const placed = (b) => jb.song()?.voices.findIndex((v) => v.name === b.voice && v.inst === b.inst) ?? -1
	return (
		<div id="bricks">
			<For each={BRICKS}>
				{(b) => (
					<span class="k">
						<button
							type="button"
							class="brick"
							style={{ '--c': jb.colors()[placed(b)] }}
							draggable="true"
							aria-label={`Add ${b.label} (${b.inst}) to every pattern, or drag it onto one`}
							onClick={() => jb.drop(b.id)}
							onPointerEnter={() => jb.hearBrick(b.id)}
							onPointerLeave={() => jb.stopSample()}
							onFocus={(e) => {
								if (!e.currentTarget.matches(':hover')) jb.hearBrick(b.id)
							}}
							onDragStart={(e) => {
								e.dataTransfer.setData('application/x-brick', b.id)
								e.dataTransfer.effectAllowed = 'copy'
								jb.setDragging(true)
							}}
							onDragEnd={() => jb.setDragging(false)}
						>
							<span class="steps">
								<For each={b.steps ? b.steps.match(HIT_STEP) : b.notes}>{(c) => <i class={c === '.' ? '' : c === '-' ? 'h' : 'x'} />}</For>
							</span>
						</button>
					</span>
				)}
			</For>
		</div>
	)
}
