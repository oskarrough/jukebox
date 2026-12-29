// Listening changes playback, never the score. Tap the lit preset to hear the song as written.
import { For, Show } from 'solid-js'
import { ListenIcon } from './icons.jsx'
import { SOURCES } from '../effects.js'
import { jb } from './state.js'

const HEARD = {
	radio: 'Hear it from a Späti radio',
	bar: 'Hear it through a bar door',
	window: 'Hear it from an open window',
	car: 'Hear it from a passing car',
	convoy: 'Hear it from a wedding convoy',
	own: 'Hear it on your own car radio',
}

export function Listen() {
	const lit = (id) => jb.inGame() && jb.fx.source.kind === id
	return (
		<>
			<span class="k wobbly listen-toggle">
				<button
					type="button"
					class={{ on: jb.inGame() }}
					popovertarget="listen"
					aria-label="Listen"
					aria-description={
						jb.inGame() ? `Listen · ${SOURCES.find((s) => lit(s.id))?.label ?? 'Custom'}` : 'Listen · try the song in different places'
					}
				>
					<ListenIcon />
				</button>
			</span>
			<div id="listen" class={{ pop: true, on: jb.inGame() }} popover aria-label="Listen">
				<strong>Listen</strong>
				<div class="pads seg moulded">
					<For each={SOURCES}>
						{(src) => (
							<button
								type="button"
								aria-pressed={String(lit(src.id))}
								aria-description={lit(src.id) ? 'Hear the song as written' : HEARD[src.id]}
								onClick={() => jb.pickSource(src.id)}
							>
								{src.label}
							</button>
						)}
					</For>
				</div>
				<Show when={!jb.inGame() || !jb.own()}>
					<label class="fader" aria-description="Move closer or further away">
						<input
							type="range"
							aria-label="Distance"
							min="0"
							max="45"
							step="0.5"
							value={jb.fx.distance.d}
							disabled={!jb.inGame()}
							onInput={(e) => {
								const d = Number(e.currentTarget.value)
								jb.setFx((s) => void (s.distance.d = d))
							}}
						/>
						<output>{Math.round(jb.fx.distance.d * 3)} m</output>
					</label>
					<span class="k toggle">
						<button
							type="button"
							aria-pressed={String(!!jb.fx.inferno.inCar)}
							disabled={!jb.inGame()}
							aria-description={jb.fx.inferno.inCar ? 'Hear it out on the street' : 'Hear it from inside a car'}
							onClick={() => jb.setFx((s) => void (s.inferno.inCar = !s.inferno.inCar))}
						>
							In a car
						</button>
					</span>
				</Show>
				<small>{jb.inGame() ? 'Tap again to hear the original.' : 'Only changes what you hear, not the song.'}</small>
			</div>
		</>
	)
}
