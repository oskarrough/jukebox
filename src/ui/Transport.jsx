// Play or stop, how loud, and which bar you're on. The top bar uses Play and Volume too.
import { Repeat } from 'solid-js'
import { createVolume } from '../../jam/src/volume.js'
import { PlayIcon, StopIcon } from './Icons.jsx'
import { jb } from './state.js'

export function Play() {
	return (
		<span class="k wobbly play">
			<button id="play" class="go" type="button" aria-label={jb.live() ? 'Stop (Space, ⌘↩)' : 'Play (Space, ⌘↩)'} onClick={jb.toggle}>
				{jb.live() ? <StopIcon /> : <PlayIcon />}
			</button>
		</span>
	)
}

export function Volume(props) {
	return (
		<span class="k wobbly volume">
			<div
				role="slider"
				tabindex="0"
				aria-label="Volume"
				aria-description="Volume: press and drag"
				aria-valuemin="0"
				aria-valuemax="100"
				ref={(el) => createVolume(el, jb.setVolume, props.saveAs ?? 'jukebox:volume')}
			>
				<svg viewBox="0 0 20 20">
					<path class="track" d="M4.34 15.66a8 8 0 1 1 11.32 0" />
					<path class="arc" d="M4.34 15.66a8 8 0 1 1 11.32 0" pathLength="1" />
					<path class="hand" d="M10 10V6" />
				</svg>
			</div>
		</span>
	)
}

export function Transport() {
	// A drawing is four bars, once round the loop.
	const bar = () => (jb.live() ? Math.floor((jb.pos() / jb.length(jb.song())) * 4) : -1)
	return (
		<div class="transport">
			<span class="bars" aria-hidden="true">
				<Repeat count={4}>{(i) => <i class={{ lit: bar() === i }} />}</Repeat>
			</span>
			<Volume saveAs="jukebox:bare-volume" />
			<Play />
		</div>
	)
}
