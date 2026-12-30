// How to write a song, opened beside the score or by ?guide. Vite renders the shared format reference.
import reference from '../../.agents/skills/compose-song/reference.md'
import { For, createEffect, onSettled } from 'solid-js'
import { GROUPS, VOICE_OPTIONS, choiceHint, optionHint } from '../instruments.js'
import { jb } from './state.js'

// Compiled in tests/guide.test.js, so it always plays.
export const FIRST = `voice bass upright
pattern A
bass | D2--- F2--- A2--- C3--- |
loop A`

// oxlint-disable-next-line solid/no-innerhtml -- only the two halves of the checked-in reference, never a player's text
const Reference = (props) => <div innerHTML={reference[props.part]} />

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
			<p>A whole song. Copy it into a new one, press Play and change a note:</p>
			<pre>{FIRST}</pre>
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
			<Reference part={0} />
			<For each={Object.entries(VOICE_OPTIONS)}>
				{([name, option]) => (
					<div>
						<code>{name}</code> {optionHint(option)}
						{typeof option.initial === 'number' && ` (default ${option.initial})`}
						{option.only && ` (${option.only.join(', ')})`}
						<For each={Object.keys(option.choices ?? {})}>
							{(word) => (
								<div style={{ 'padding-left': '1rem' }}>
									<code>{word}</code> {choiceHint(option, word)}
								</div>
							)}
						</For>
					</div>
				)}
			</For>
			<Reference part={1} />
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
			<p>
				The song format started as Simon Willison's <a href="https://tools.simonwillison.net/scrimshaw-jukebox">Scrimshaw</a>.
			</p>
		</div>
	)
}
