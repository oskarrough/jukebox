import { createSignal, onSettled, For, Repeat } from 'solid-js'
import { aboutSong, chords, score } from './about-song.js'
import { PlayIcon, StopIcon } from './icons.jsx'
import { InstrumentControls } from './instrument-controls.jsx'
import { pageKeydown } from './page-keys.js'
import { paint } from './paint.js'
import { drawn, starting } from './ready.js'
import { Glyph } from './surface-picker.jsx'
import { playable } from '../../tools/surfaces.js'
import jukebox from './about/jukebox.png'
import vibes from './about/vibes.png'
import guitar from './about/guitar.png'
import cello from './about/cello.png'
import trumpet from './about/trumpet.png'
import string from './about/string.png'
import friends from './about/friends.png'
import game from './about/game.png'
import './about.css'

const sounds = [
	['vibes', 'Vibes', vibes],
	['guitar', 'Guitar', guitar],
	['cello', 'Cello', cello],
	['trumpet', 'Trumpet', trumpet],
]

function Score(props) {
	const [bars, setBars] = createSignal(chords)
	function change(i) {
		const next = bars().with(i, chords[(chords.indexOf(bars()[i]) + 1) % chords.length])
		setBars(next)
		props.rewrite(next, i)
	}

	return (
		<>
			<div class="score-heading">
				<h2>Score</h2>
				<a download="four-bars.song" href={`data:text/plain;charset=utf-8,${encodeURIComponent(score(bars()) + '\n')}`}>
					Download .song
				</a>
			</div>
			<pre>
				<For each={score(chords).split('\n')}>
					{(line) => (
						<span class="line">
							<For each={paint(line, ['bass', 'keys'])}>
								{([kind, text, voice]) => {
									if (kind !== 'chord')
										return (
											<span class={kind} data-track={voice}>
												{text}
											</span>
										)
									const i = chords.indexOf(text)
									return (
										<button
											class={['chord', { now: props.bar === i }]}
											aria-label={`Change chord ${i + 1}: ${bars()[i]}`}
											onClick={() => change(i)}
										>
											{bars()[i]}
										</button>
									)
								}}
							</For>
						</span>
					)}
				</For>
			</pre>
		</>
	)
}

export default function About() {
	let sheet, stage, roll, song
	const [beat, setBeat] = createSignal(-1)
	const [sound, setSound] = createSignal('vibes')
	const [controls, setControls] = createSignal([])
	// Opened from the Jukebox, which is still there in its own tab with everything as you left it.
	const [opened, setOpened] = createSignal(false)
	function back(e) {
		if (!window.opener || window.opener.closed) return
		e.preventDefault()
		window.close()
	}
	const playing = () => beat() >= 0
	onSettled(() => {
		document.title = 'About the Jukebox'
		setOpened(!!window.opener)
		starting('about')
		song = aboutSong({ sheet, stage, roll, onBeat: setBeat, onStop: () => setBeat(-1) })
		setControls(song.controls())
		drawn('about')
		const keys = (e) => pageKeydown(e, song.toggle)
		document.addEventListener('keydown', keys)
		return () => {
			document.removeEventListener('keydown', keys)
			song.dispose()
		}
	})
	return (
		<main id="about">
			<header>
				<h1>
					<img src={jukebox} alt="" />
					Jukebox
				</h1>
				<p>Draw music or type it out, from a single sound to a whole song. Have fun!</p>
				<span class="k wobbly">
					<a href="/" onClick={back}>
						{opened() ? 'Back to Jukebox' : 'Open Jukebox →'}
					</a>
				</span>
			</header>
			<section class="map" aria-label="Play a four-bar song">
				<div class="clock">
					<span class="k wobbly">
						<button class="go" onClick={() => song.toggle()}>
							{playing() ? <StopIcon /> : <PlayIcon />}
							{playing() ? 'Stop' : 'Play'}
						</button>
					</span>
					<div class="beats" aria-hidden="true">
						<Repeat count={4}>
							{(bar) => (
								<div>
									<Repeat count={4}>{(i) => <i class={{ on: beat() === 4 * bar + i }} />}</Repeat>
								</div>
							)}
						</Repeat>
					</div>
				</div>
				<figure class="written">
					<Score bar={Math.floor(beat() / 4)} rewrite={(bars, changed) => song.rewrite(bars, changed)} />
					<figcaption>
						The bass and piano, typed out. It’s just text, so you can email it or edit it anywhere. Tap a yellow chord to change it.
					</figcaption>
				</figure>
				<figure class="drawn">
					<h2>Surface</h2>
					<canvas ref={sheet} aria-label="Steps. Tap or drag to draw notes." />
					<figcaption>
						Draw a tune over the bass and piano. Tap to add or remove notes. This surface is called Steps. Try the others:
					</figcaption>
					<nav class="k wobbly" aria-label="Other surfaces">
						<For each={playable.filter((it) => ['strum', 'swarm', 'orbits', 'bell'].includes(it.id))}>
							{(it) => (
								<a href={`/play/${it.id}/${sound()}`}>
									<Glyph of={it} />
									<span>{it.name}</span>
								</a>
							)}
						</For>
					</nav>
				</figure>
				<figure class="round">
					<div id="table" ref={stage} />
					<h2>Table</h2>
					<figcaption>
						Your tune in a circle, four times round. Draw here or on the surface and both change. Each track you draw gets its own ring.
					</figcaption>
				</figure>
				<figure class="notes">
					<h2>Piano roll</h2>
					<canvas ref={roll} aria-label="The score and the notes you’ve played" />
					<figcaption>Everything together, as it plays. The bass is red, the piano is blue and your tune is green.</figcaption>
				</figure>
				<figure class="sounds">
					<h2>Sound</h2>
					<div class="k" role="group" aria-label="Choose a sound for Steps">
						<For each={sounds}>
							{([id, label, picture]) => (
								<button
									aria-pressed={String(sound() === id)}
									onClick={() => {
										setSound(id)
										setControls(song.sound(id))
									}}
								>
									<img src={picture} alt="" />
									{label}
								</button>
							)}
						</For>
					</div>
					<InstrumentControls controls={controls()} set={(id, value) => setControls(song.control(id, value))} />
					<figcaption>Pick what plays your tune, and how it’s played.</figcaption>
				</figure>
			</section>
			<footer>
				<section>
					<div>
						<h2>Simulated, not recorded</h2>
						<p>
							Lots of music programs play back recordings of real instruments. The four sounds above are worked out from physics instead:
							how a plucked string shakes, how a bow grabs a string and lets it go, how a trumpet player’s lips buzz. That’s why you can
							change the bow or the breath. Jukebox has ordinary synths too.
						</p>
					</div>
					<img src={string} alt="" />
				</section>
				<section>
					<div>
						<h2>Play together</h2>
						<p>
							Open <a href="https://jam.0sk.ar/">Jam</a> with your friends. You all sit round one table, everyone draws on their own ring,
							and you hear the whole loop together. Jam is a separate site, so you start a new loop there.
						</p>
					</div>
					<img src={friends} alt="" />
				</section>
				<section>
					<div>
						<h2>Music for games</h2>
						<p>
							Games can play these text files too, for example <a href="https://ekko.0sk.ar/">Ekko</a>. Listen to{' '}
							<a href="/song/rain-check">Rain Check</a>, where the rain on the roof turns out to be the drummer.
						</p>
					</div>
					<img src={game} alt="" />
				</section>
			</footer>
		</main>
	)
}
