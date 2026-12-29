# Jukebox

Oskar's jukebox: the place to compose music for his games. Songs are plain-text `.song` files in `music/`, played live by a small Web Audio synth (no samples). The page lists every song, plays it, and lets you edit it while it plays: it replays as you type, shows what doesn't parse, draws a scrolling piano roll tied to the score that you can draw on (the bar you're writing lights up on the roll; click to add a note, drag to move or stretch it, double-click to delete; a note clicked on the roll puts the caret on it; the loop button loops the pattern you're in), suggests sounds, options, parts and patterns as you type, nudges notes and numbers with ⌥↑/↓, has step pads for drum lines and a computer-keyboard piano, and makes each part's name its channel: it lights while the part plays, a click mutes it, ⌥-click or a long press solos it. Save in the menu writes into `music/` while the dev server runs; unsaved edits wait in the browser. Loop bricks (after Dance eJay) drop a bar of drums, bass, chords or melody into the song as a new part: drag one in or tap it. You can also hear a song the way a game would place it: as a Späti radio, a bar door, an open window, a passing car, a wedding convoy or your own car radio, at any distance.

It started as the jukebox in [NK GTA](https://github.com/oskarrough/nkgta), with its history carried over.

Where it is heading, alongside [Jam](jam/README.md): [the shared music model](docs/music.md), which also says what the words mean. A part is written `voice` in a `.song` file.

## Run it

```sh
bun install
bun run dev      # http://localhost:5173: the jukebox at /, straight to the score at /jukebox, and Jam at /jam
bun run build    # lint + format check, then a static build in dist/client/
bun test         # every song compiles and loops, plus the format and playback rules
bun run render konvoi --seconds 20  # offline WAV and levels, no audio device needed
```

Links open a song placed just so, `/?song=konvoi&kind=convoy&d=20&car=1`, and play straight away if the browser allows it; otherwise the play button waits. The address bar always links to what's playing.

## Writing songs

The format is Simon Willison's [Scrimshaw](https://tools.simonwillison.net/scrimshaw-jukebox), with some additions: quarter tones (`Eq4`), many more sounds, `drive=` dirt on an 808, a log drum or a guitar, and `lead@3 | … |` in a `from` pattern to patch one bar. The page's "Guide" lists every sound and option; the same in plain text is [`.agents/skills/compose-song/reference.md`](.agents/skills/compose-song/reference.md), with every sound described in `src/instruments.js`. A `key G` or `key Dm` line in the head sets the song's key; the key switch transposes what you wrote, and loop bricks land in that key.

To add a song, click "New", write it, click "Export" (downloads the current song as a `.song` file, the same format `music/` and `bun test` already use), and put it in `music/`. It shows up on its own, and `bun test` checks it compiles and loops.

`bun run render <song> [--from pattern] [--seconds 20] [--voices]` accepts a name from `music/` or a `.song` path. It uses Node 22+ and the dev dependency `node-web-audio-api` to run the same synth offline, writing a stereo PCM16 WAV into `renders/` beside the song (gitignored). Without `--seconds`, it renders the intro and one whole loop; with it, it starts at the intro and repeats the loop to fill that duration. `--from drop` starts at the first played occurrence of `drop`, without earlier notes or reverb tails, and continues in play order to the end of the first loop, or for `--seconds` if given. The cutoff is exact, including any unfinished note or reverb tail. Renders are limited to ten minutes. Progress prints as it goes; the mix levels come first, and only `--voices` adds the slower solo renders.

The readout gives peak and RMS in dBFS, sample clipping, the intro's RMS against the rendered loop, each pattern's RMS in play order, and one loudness character per bar, respecting pattern tempo and meter. Higher characters mean louder bars; `_` means silence. With `--voices`, voice levels include their volume and reverb, measured solo through the synth's existing rough K-weighting path before shared compression. Their energy shares estimate which voices dominate; they aren't percentages of the compressed waveform or LUFS. The overall levels and strip measure the finished mix written to the WAV, without normalization. Lower `vol=` on a dominant voice or when it clips, and render again. A short render labels an incomplete loop comparison or pattern; a later pattern start skips the intro comparison. Synth noise varies slightly between runs; these measurements guide balance without claiming how the music feels.

A song's head can have `tags`, any words you like (`tags nkgta wip`), and the song list filters by them. It can also say which game it's for, `game dodgethis` (no `game` means NK GTA), and where it belongs in that game: `street Sonnenallee`, `at doener cafe`, `at feld`, `at autoradio`. The jukebox only parses these; it's up to the game what they mean.

## Code

- `src/score.js`: parses a `.song` text into a song: voices, a timeline of notes for the intro and the loop, and any errors. `compile(text)`.
- `src/synth.js`: the Web Audio synth that plays them. `createSynth(context, destination)` plays songs; `playSound` plays one note without a song, which is how Jam uses it.
- `dsp/`, `src/dsp.js`, `src/dsp-wasm.js`: physical sounds (`cello`, `piano`, `upright`, `guitar`, `trumpet`, `sax`, `vibes`, `akick`, `asnare`, `atom`) written in [Blood](https://github.com/anomalyco/blood) and compiled into one zero-import WebAssembly module (`bun run build:dsp`).
- `src/player.js`: plays a compiled song as a source of some kind at some distance, picked up wherever it has got to: `begin`, `feed`, `tune`, `shape`, `end`, `synthFor`.
- `src/effects.js`: the Ableton-style device chain (Source, Distance, Inferno). `runChain(state)` is what `shape()` uses; add a device by appending to `EFFECTS`.
- `src/key.js`: song key, transposing a score, and writing a new song or brick in that key.
- `src/roll.js`: the scrolling piano roll.
- `src/bricks.js`: the loop bricks, and `addBrick(text, brick)`, which adds one to a song's text in the song's key.
- `jam/`: [Jam](jam/README.md), a site of its own at https://jam.0sk.ar, with its own pnpm packages, checks and deploy. It plays the sounds in `src/synth.js`; the jukebox page imports nothing from it.
- `tools/`: the surface you play on under the roll (`play.js`, mounted by `src/ui/Surface.jsx`), and pages for development only. Play Jam's Swarm, Steps, Drums or Strum over the song that's open; `backings.js` says what a drawing can play over. On Drums, pick a sound for each row and follow a hit from the score back to its step.
- `src/songs.js`: every song in `music/` as text, via Vite's `import.meta.glob`.
- `src/App.jsx`, `src/Document.jsx`, `src/App.css` and `src/ui/`: the jukebox page, in [Solid 2](https://v2.solidjs.com) through `@solidjs/vite-plugin`'s start mode (no `index.html`). `src/ui/state.js` holds the page's state and actions; each part of the page is a component beside it: `TopBar`, `SongList`, `Roll`, `ChordPad`, `Bricks`, `Editor`, `GamePanel`, `Guide`. The score (`Editor`) is CodeMirror: `cm/look.js` draws it and `cm/controls.js` finds the numbers to drag and what the pointer is over; `paint.js` colours the score, `lint.js` places its mistakes, `link.js` ties it to the roll, `nudge.js` nudges notes, numbers and drum steps, `complete.js` suggests names, `keyboard.js` makes the keyboard a piano. After Teenage Engineering, Ableton, Logic and Dance eJay: the songs on the left, filtered by tag; a black screen with the piano roll, and under it the chord pad or the loop bricks, one at a time like the OP-1's modes; the score below, its voices' names as channels; the game's sound and the guide a click away.

The page depends on `solid-js` and `@solidjs/web`; what games import (`score`, `synth`, `player`, `roll`, `songs`) depends on nothing. Vite, oxlint, oxfmt and the offline audio renderer are dev tools.

## Using it in a game

Add the repo as a git dependency (it's private, so the machine installing it needs GitHub access):

```sh
bun add github:oskarrough/jukebox
```

Then, in a Vite game:

```js
import { compile } from 'jukebox/score'
import { AHEAD, begin, feed, shape, synthFor, tune } from 'jukebox/player'
import { SONGS } from 'jukebox/songs' // { konvoi: '…song text…', … }, bundled by Vite

const context = new AudioContext()
const synth = synthFor(context, context.destination)
const song = compile(SONGS.konvoi)
const p = begin(synth, context, { kind: 'radio', since: 0 }, song)

function frame() {
	const now = context.currentTime
	tune(p, shape('radio', distanceInTiles), pan, now)
	feed(p, now + AHEAD, now) // schedule the next notes; call every frame
	requestAnimationFrame(frame)
}
```

`jukebox/songs` needs Vite (it uses `import.meta.glob`). Without Vite, fetch or read the files from `jukebox/music/*.song` and `compile` the text yourself. Distances are in the game's tiles; `HEAR` and `KINDS` in `src/player.js` say how far each kind of source carries and how it sounds.

## How nkgta could switch to this repo

nkgta still has its own copy, untouched: `src/jukebox/` (score, synth, roll, page), `src/music.js`, `jukebox.html`, `public/music/*.song` and `tests/music.test.js`. To switch:

1. `bun add github:oskarrough/jukebox` in nkgta.
2. In `src/music.js`, import `compile` from `jukebox/score` and `cueAt`, `join`, `feed`, `synthFor`, `shape`, `begin`, `tune`, `end`, `HEAR`, `KINDS` from `jukebox/player` instead of defining them, keeping the game-only parts there: placing sources on the map, `pickScore`, the open field, the car radio station, the convoy.
3. Load songs with `SONGS` from `jukebox/songs` instead of fetching `/music/*.song`, and drop `public/music/` and the hardcoded `SCORES` list (it becomes `Object.keys(SONGS)`; the wedding convoy's song is still `konvoi`).
4. Replace `jukebox.html` and `src/jukebox/` with a link to wherever this jukebox is hosted, or keep a thin `jukebox.html` that loads `jukebox`'s page code.
5. Move the score and playback tests out of `tests/music.test.js` (they live here now in `tests/jukebox.test.js`) and keep the game ones.

Then composing happens here, and nkgta picks up new songs with `bun update jukebox`.

## Licence and credits

- The score format, synth and piano roll started from Simon Willison's [Scrimshaw Jukebox](https://tools.simonwillison.net/scrimshaw-jukebox), under the Apache License 2.0. `LICENSE` is that licence, and it covers the jukebox, not `jam/`; the changes since are Oskar's.
- Most songs in `music/` were written for NK GTA; `dodgethis-theme`, `altamesa`, `overthrow` and `flagfall` are for Dodgethis. Some say in their `about` line which music they're after. There are no audio samples here: every sound is synthesised.
- NK GTA's sound effects (`public/sfx/`) did not come over; their source isn't recorded.
