// How to write a song: opened from the key beside the score, or by an address ending in ?guide. Its words for agents
// are in .agents/skills/compose-song/reference.md: change both together.
import { For, createEffect, onSettled } from 'solid-js'
import { GROUPS } from '../instruments.js'
import { jb } from './state.js'

export function Guide() {
	let pop
	// The address opens and closes it; however else it opens or closes, the address hears.
	createEffect(
		() => jb.guide(),
		(open) => {
			if (open !== pop.matches(':popover-open')) pop.togglePopover(open)
		},
	)
	// It stays open while you write, so it has its own ways to close.
	onSettled(() => {
		const keys = (e) => e.key === 'Escape' && !e.defaultPrevented && jb.setGuide(false)
		document.addEventListener('keydown', keys)
		return () => document.removeEventListener('keydown', keys)
	})
	return (
		<div id="guide" class="pop guide" popover="manual" ref={pop} onToggle={(e) => jb.setGuide(e.newState === 'open')}>
			<span class="k close">
				<button type="button" aria-label="Close" onClick={() => jb.setGuide(false)}>
					×
				</button>
			</span>
			<p>
				The song format started as Simon Willison's <a href="https://tools.simonwillison.net/scrimshaw-jukebox">Scrimshaw</a>. A song is a
				head, some voices, some patterns and a <code>loop</code> line. Anything after <code>#</code> is a comment.
			</p>
			<h3>Writing</h3>
			<p>
				<kbd>⌥↑</kbd> <kbd>⌥↓</kbd>, or <kbd>⌥</kbd>-drag, nudges what's under the caret: a note by a semitone (<kbd>⇧</kbd> an octave), a
				number by its last digit, a drum step from <code>.</code> to <code>o</code> <code>x</code> <code>X</code>. On a drum line, the pads
				under the score switch its steps. Drag the strip along the top of the roll, or scroll on the roll, to move through the song; the
				line over the sections drags too. Click the roll to find a note in the score; the loop button loops the pattern you're in.{' '}
				<kbd>⌘↩</kbd> plays and stops; save from the menu. Sounds, options, voices and patterns are suggested as you type, or wherever the
				caret is with <kbd>⌃Space</kbd>: <kbd>Tab</kbd> takes one. The piano button makes the keyboard a piano in the song's key: the row
				from <kbd>A</kbd> plays its scale, the row above the notes between, <kbd>Z</kbd> <kbd>X</kbd> an octave down and up. On a voice's
				line, while the song plays, what you play is recorded in time; stopped, each note is written at the caret.
			</p>
			<h3>Head</h3>
			<p>
				<code>title</code>, <code>about</code>, <code>composer</code>, <code>tags nkgta wip</code> (the first tag sets the song’s folder),{' '}
				<code>tempo 120</code>, <code>beats 4</code> (beats to a bar), <code>steps 4</code> (steps to a beat),
				<code>swing 0.1</code> (0 to 0.75, delays every other step), <code>reverb 0.3</code> (0 to 1). <code>key G</code> or
				<code>key Dm</code> sets the song's key: the key switch transposes what you wrote, and loop bricks land in that key. New songs start
				in D minor.
			</p>
			<h3>Notes</h3>
			<p>
				With <code>beats 4</code> and <code>steps 4</code>, each bar holds 16 steps, and every bar has to add up to exactly that; the error
				says which bar is off. Each word is a step. A note like <code>A4</code> uses one; each dash holds it a step longer, so
				<code>A4-</code> is two steps and <code>A4---</code> four. Each dot is a step of rest, <code>...</code> three. Separate bars with
				<code>|</code>.
			</p>
			<p>
				Start the next bar with dashes to keep a note ringing: <code>| .... .... .... .. A4- | -- .. D5----------- |</code> holds A4 for
				four steps. The next pattern works the same way: open a voice’s line there with dashes and it holds the note the pattern before
				ended on, in the new tempo. A dot on either side ends it.
			</p>
			<p>
				Chords: <code>[Am7]</code>, <code>[C/E]</code>, <code>[D5]</code>, or stack notes yourself with <code>C4+E4+G4</code>.
				<code>~D4</code> slides into D4 from the voice's previous note. <code>D4!</code> is louder, <code>D4?</code> softer; marks stack.
				Only flute can change loudness on a split hold (<code>D4- --?</code>), with notes written out rather than x steps. On other sounds,
				strike again (<code>D4- D4?-</code>).
				<code>q</code> is a half-flat, a quarter tone down: <code>Eq4</code> is the E of maqamat Rast and Bayati, <code>Bq3</code> the B of
				Rast, and <code>~</code> slides into quarter tones too.
			</p>
			<p>
				On a <code>flute</code>, touching <code>~</code> notes slur on one breath (set <code>glide=0.01</code> for trills and turns). Shape
				a note or split hold on that same breath with <code>&lt;</code> to swell, <code>&gt;</code> to taper, <code>&lt;&gt;</code> to bloom
				and fade, <code>:novib</code> for straight tone, <code>:vib</code> for wider vibrato, and <code>:flutter</code> for a rolled
				flutter-tongue. For example, <code>G5&lt;-------:novib --------:vib</code> swells straight into warm vibrato, as in{' '}
				<a href="?song=the-fourth-tumbler" link>
					The Fourth Tumbler
				</a>
				. On a <code>trumpet</code>, <code>F5:novib------- --------:vib</code> starts straight and sings late, and <code>F4:scoop---</code>{' '}
				slides up into the note from just below. On <code>trumpet</code>, <code>sax</code> and <code>bassclarinet</code>, <code>&lt;</code>,{' '}
				<code>&gt;</code> and <code>&lt;&gt;</code> are the breath alone: blow harder, then ease back. Breath marks take no steps:{' '}
				<code>Eb5&lt;--- ---- &gt;----</code> swells for four steps, holds steady for four and tapers for four. On a <code>cello</code> they
				are one bow stroke: through a <code>&lt;</code> the bow drifts toward the bridge, faster and heavier, and the note grows without a
				new attack.
			</p>
			<p>
				An <code>eguitar</code> voice plays every note through one small amp. <code>:palm</code> rests the hand on the strings, on the notes
				that have it: <code>[C5]!:palm- [C5]?:palm- .. [Eb5]!---</code>, as in{' '}
				<a href="?song=one-beat-short" link>
					One Beat Short
				</a>
				. Pick harder for grit more than level. <code>[C5]</code> is root, fifth and octave on the low strings. <code>&lt;</code> leans the
				guitar into its amp until the chord howls, and <code>&gt;</code> steps back, each over the dashes after it:{' '}
				<code>[C5]!!- &lt;--- ---------------- &gt;---</code>. How close, <code>near=</code> on the voice, decides which note takes over, as
				in{' '}
				<a href="?song=leaning-in" link>
					Leaning In
				</a>
				.
			</p>
			<p>
				On a <code>guitar</code> voice, a mark says how the right hand strikes: <code>:picado</code> for runs, index and middle in turn,{' '}
				<code>:thumb</code>, <code>:down</code> and <code>:up</code> for the nails across the strings, and <code>:mute</code> with any of
				them for a dry chuck. Marked notes stop where they end, so <code>[A]?:up- [A]:down- [A]!:down-----</code> is a rasgueado. After a
				stroke, <code>~</code> is the left hand hammering on or pulling off the string that is still ringing:{' '}
				<code>A4:picado- ~Bb4- ~A4-</code>. Give the knock on the wood a <code>golpe</code> voice, <code>x</code> the nail and{' '}
				<code>o</code> the fingertip, as in{' '}
				<a href="?song=faltan-palmas" link>
					Faltan Palmas
				</a>
				.
			</p>
			<p>
				<code>cleanguitar</code> is an electric guitar through a clean amp. A chord on a short step is a chop, and a held note rings. It
				takes <code>:down</code>, <code>:up</code> and <code>:mute</code>, played with a pick:{' '}
				<code>G3+Bb3+D4!:up . G3+Bb3+D4?:down:mute .</code> is a chop and its scratch. <code>:half</code> is halfway to <code>:mute</code>,{' '}
				<code>:scrape</code> drags the pick over the strings first, and <code>:gate=0.4</code> cuts that one stroke short.{' '}
				<code>drive=</code> pushes the amp.
			</p>
			<p>
				<code>action=low</code> on a <code>guitar</code> voice makes it a flamenco one: dry, with its strings so low that they buzz on the
				frets when you strike them hard.
			</p>
			<p>
				Alone in a bar, <code>%</code> repeats the previous bar, <code>_</code> leaves it silent and <code>=</code> holds the last note
				through it. Two lines for the same voice in one pattern run on: the second line's bars follow the first's.
			</p>
			<h3>Chords</h3>
			<p>
				<code>chords | Dm9 | % | Gm9 | Bbmaj9 C6/9 |</code> in a pattern gives the chords, a bar at a time. Chords in a bar share it evenly,{' '}
				<code>-</code> holds one a share longer and <code>.</code> is a share with none; the last chord rings on. A voice plays them when
				its bar is written in steps like a drum lane, <code>x--- ..x. x... ....</code>, and moves to the nearest voicing as they change.{' '}
				<code>part=</code> sets its chord role, the notes it takes: <code>chord</code>, <code>rootless</code> (when a bass has the root),{' '}
				<code>root</code>, <code>top</code>, or <code>up</code> the next note up on each hit. Kinds: <code>m</code> <code>7</code>{' '}
				<code>m7</code> <code>maj7</code> <code>9</code> <code>m9</code> <code>maj9</code> <code>add9</code> <code>6/9</code>{' '}
				<code>11</code> <code>m11</code> <code>13</code> <code>sus2</code> <code>sus4</code> <code>7sus4</code> <code>dim7</code>{' '}
				<code>m7b5</code> and more, and <code>/E</code> for another bass note.
			</p>
			<h3>Drums</h3>
			<p>
				Each hit or rest takes one step: <code>x</code> a hit, <code>X</code> an accent, <code>o</code> a soft hit, <code>.</code> a rest.
				Spaces don't count, so <code>x... x... x... x...</code> is a bar of four on the floor.
			</p>
			<p>
				For a five-step rise, write <code>x? x!? x x! x!!</code>. Put <code>?</code> for softer or <code>!</code> for harder right after{' '}
				<code>x</code>, <code>X</code> or <code>o</code>, before any dashes. Marks stack and take no steps, even on a voice following the
				chord row. On conga, hit an open <code>x</code> harder and it becomes a slap: <code>x!</code> or <code>X</code>.
			</p>
			<h3>Voices</h3>
			<p>
				<code>voice bass upright part=root</code>: <code>voice</code> starts one, here named <code>bass</code>, with the sound{' '}
				<code>upright</code>, then options. For a fade, use separate voices at different volumes. <code>part=root</code> is its chord role,
				the root. <code>vol</code> 0 to 2 (0.8);
				<code>pan</code> -1 left to 1 right; <code>rev</code> reverb send 0 to 1 (each sound has its own); <code>oct=1</code> shifts whole
				octaves, <code>trans=-2</code> semitones. They add up. <code>trans=-0.5</code> lowers the part a quarter tone. <code>gate</code> how
				much of each note sounds, 0.05 to 1 (0.5 is staccato);
				<code>glide</code> seconds a <code>~</code> slide takes (0.07); <code>bright</code> 0.1 dark to 4 bright (1); <code>att</code> and
				<code>rel</code> attack and release in seconds; <code>center=E4</code> where chords are voiced; <code>part</code> the chord role;{' '}
				<code>drive</code> 0 to 4, dirt for
				<code>808</code>, <code>logdrum</code> and <code>drive</code>, gain for the <code>eguitar</code> and <code>cleanguitar</code> amps.{' '}
				<code>echo=3</code> repeats the sound every 3 steps, in time with the song; <code>tail</code> 0 to 0.9 (0.5) is how much of each
				repeat comes back.
				<code>pump=0.6</code> ducks the voice on every kick and lets it swell back over a beat, 0 to 1 (off).
				<code>crush=0.6</code> drives the voice into one dirty channel with every other crushed voice, so loud hits squash what’s under
				them, 0 to 1 (off).
				<code>motor=4</code> gives <code>vibes</code> one motor, so every bar pulses together, 0 (off) to 12 pulses a second.{' '}
				<code>near=0.65</code> is how many metres from its amp a <code>&lt;</code> brings an <code>eguitar</code>, 0.2 to 3.
			</p>
			<p>
				<code>voice back clap offset=14</code> puts the clap 14 milliseconds behind the beat. <code>voice tick hat offset=-8</code> puts the
				hat 8 milliseconds ahead. Any voice can move up to 50 milliseconds either way. The gap stays the same through swing and tempo
				changes. An early downbeat plays just before the loop comes round. Only at the very start of the song does it wait for zero.
			</p>
			<h3>Patterns and the loop</h3>
			<p>
				<code>pattern A</code> starts a pattern; its music lines follow, <code>name | bar | bar |</code>. A pattern lasts as long as its
				longest voice. <code>pattern A tempo=90 beats=3</code> changes timing for that pattern alone. <code>tempo=132&gt;90</code> slows
				down across the pattern. <code>tempo=96&gt;112&gt;84</code> reaches 112 halfway through the beats, then slows to 84. Each repeat
				starts at 96 again.
			</p>
			<p>
				<code>pattern B from A</code> starts as a copy of A. A voice you write in B replaces A's whole line for that voice;
				<code>lead@3 | … |</code> replaces only bar 3 onwards, as many bars as you write, and keeps the rest.
				<code>mute hat snare</code>
				drops voices.
			</p>
			<p>
				<code>loop A A2 B*2 C+5</code> repeats forever: <code>*2</code> plays a pattern twice, <code>+5</code> or <code>-2</code> transposes
				it. Put <code>play intro</code> before it to play the intro once first; a pattern called <code>intro</code> on the loop line repeats
				with everything else. Games join most songs mid-loop, since a radio doesn't wait for you, so the loop has to stand on its own and
				the intro is a treat for whoever hears the start. With no <code>play</code> or <code>loop</code>, every pattern loops in order.
			</p>
			<h3>Placing it in a game</h3>
			<p>
				<code>game ekko</code> in the head says which game a song is for; a song without one is NK GTA's, and NK GTA skips songs for other
				games. In NK GTA, <code>street Sonnenallee</code> in the head makes the song the song of that street: Spätis, bars, windows and cars
				there usually play one of its songs. <code>at doener cafe</code> does the same for kinds of place: <code>spaeti</code>,
				<code>bar</code>, <code>doener</code>, <code>imbiss</code>, <code>cafe</code>, and <code>feld</code> for a wide open field like
				Tempelhof. <code>at autoradio</code> puts the song on your own car radio: it always runs once you sit in a car, and plays its songs
				one after another. Konvoi belongs to the wedding convoy alone and plays nowhere else. <code>at</code> takes any words; kinds the
				game doesn't know yet, like <code>markt</code> for a market, wait harmlessly until it does.
			</p>
			<h3>Listen</h3>
			<p>
				The headphones beside volume open Listen. Pick a place, then press it again to hear the song as written. A link includes your
				listening settings. Saving the song leaves them out.
			</p>
			<h3>Sounds</h3>
			<For each={GROUPS}>
				{([group, list]) => (
					<p>
						{group}:{' '}
						<For each={list}>
							{([inst, sound], i) => (
								<>
									<code title={sound}>{inst}</code>
									{i() < list.length - 1 ? ', ' : '.'}
								</>
							)}
						</For>
					</p>
				)}
			</For>
		</div>
	)
}
