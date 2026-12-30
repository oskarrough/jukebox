# Jukebox

Oskar's jukebox: the place to compose music for his games. Songs are plain-text `.song` files in `music/`, played live by a small Web Audio synth (no samples). Surface and Score share one song, clock and piano roll. Switch between playing over the song and writing it without stopping.

On Surface, press Tools → Try an example, then Play. Open Tools → Instruments to browse the surfaces and see how many sounds you can play. Pair any surface with any [sound in the catalog](src/instruments.js), in either order. Your take appears on the roll in both views. Pick one of your notes to trace it back to the drawing. Press Inspect, then a mark or a control to see what it does. Each song keeps its own drawings in this browser, not in the `.song` file. The take is temporary. To keep what you heard, open Notes and press Keep last loop: it lasts until you close the tab, and Edit as new song opens a copy in Score when the score can hold it.

On Score, the song replays as you type. The bar you're writing lights up on the roll. Click to add a note, drag to move or stretch it, double-click to delete. Click a score note to put the caret on it. The loop button loops the pattern you're in.

The editor shows what doesn't parse, suggests sounds, options, tracks and patterns as you type, and nudges notes and numbers with ⌥↑/↓. There are step pads for drum lines and a computer-keyboard piano. Each track's name is its channel: it lights while the track plays, a click mutes it, ⌥-click or a long press solos it. Save in the menu writes into `music/` while the dev server runs; unsaved edits wait in the browser. Loop bricks (after Dance eJay) drop a bar of drums, bass, chords or melody into the song as a new track: drag one in or tap it. The headphones beside volume open Listen: hear the song from a Späti radio, a bar door, an open window, a passing car, a wedding convoy or your own car radio. Listening settings stay out of the score.

It started as the jukebox in [NK GTA](https://github.com/oskarrough/nkgta), with its history carried over.

Where it is heading, alongside [Jam](jam/README.md): [the shared music model](docs/music.md), which also says what the words mean. A track is written `voice` in a `.song` file.

How to improve a sound is in [docs/sounds.md](docs/sounds.md), and how to lead others making music here in [docs/leading.md](docs/leading.md).

## Run it

```sh
bun install
bun run dev      # http://localhost:5173/ to resume, /?view=score for Score, /jam for Jam
bun run build    # lint + format check, then a static build in dist/client/
bun test         # every song compiles and loops, plus the format and playback rules
bun run render konvoi --seconds 20  # offline WAV and levels, no audio device needed
```

`/` reopens the last song and view, stopped. The first visit and Songs → + open a new song on Surface: four bars, chords to tune the strings, no backing notes. Draw on two tracks to start, up to four with +. Score opens the text without stopping your drawing. In development `/jukebox` opens Midnight Octet in Score.

A song link like `/?song=konvoi` opens Score; add `&view=surface` to open Surface instead. The address bar keeps the song, view and game placement, for example `/?song=konvoi&kind=convoy&d=20&car=1`. Song links play straight away if the browser allows it, except in development.

### Other devices

Open the dev server over https. On a plain http address, browsers switch off low-latency audio: hi-hats, ride, crash and conga are silent, Strum’s guitar is only a stand-in, and the page says so. On a Tailscale network with HTTPS certificates on, run this once:

```sh
sudo tailscale serve --bg --https=8443 http://127.0.0.1:5173
```

`node scripts/address.js` then prints the address. Browser drafts belong to the address they were made at, so ones from an http address stay there.

## Writing songs

The format is Simon Willison's [Scrimshaw](https://tools.simonwillison.net/scrimshaw-jukebox), with some additions: quarter tones (`Eq4`), many more sounds, `drive=` dirt on an 808, a log drum or a guitar, and `lead@3 | … |` in a `from` pattern to patch one bar. The page's "Guide" lists every sound and option; the same in plain text is [`.agents/skills/compose-song/reference.md`](.agents/skills/compose-song/reference.md), with every sound described in `src/instruments.js`. A `key G` or `key Dm` line in the head sets the song's key; the key switch transposes what you wrote, and loop bricks land in that key.

To add a song, press + in Songs, switch to Score, write it, then use Download on the built site (downloads the current song as a `.song` file, the same format `music/` and `bun test` already use), and put it in `music/`. It shows up on its own, and `bun test` checks it compiles and loops.

`bun run render <song> [--from pattern] [--seconds 20] [--voices]` accepts a name from `music/` or a `.song` path. It uses Node 22+ and the dev dependency `node-web-audio-api` to run the same synth offline, writing a stereo PCM16 WAV into `renders/` beside the song (gitignored). Without `--seconds`, it renders the intro and one whole loop; with it, it starts at the intro and repeats the loop to fill that duration. `--from drop` starts at the first played occurrence of `drop`, without earlier notes or reverb tails, and continues in play order to the end of the first loop, or for `--seconds` if given. The cutoff is exact, including any unfinished note or reverb tail. Renders are limited to ten minutes. Progress prints as it goes; the mix levels come first, and only `--voices` adds the slower solo renders.

The readout gives peak and RMS in dBFS, sample clipping, the intro's RMS against the rendered loop, each pattern's RMS in play order, and one loudness character per bar, respecting pattern tempo and meter. Higher characters mean louder bars; `_` means silence. With `--voices`, voice levels include their volume and reverb, measured solo through the synth's existing rough K-weighting path before shared compression. Their energy shares estimate which voices dominate; they aren't percentages of the compressed waveform or LUFS. The overall levels and strip measure the finished mix written to the WAV, without normalization. Lower `vol=` on a dominant voice or when it clips, and render again. A short render labels an incomplete loop comparison or pattern; a later pattern start skips the intro comparison. Synth noise varies slightly between runs; these measurements guide balance without claiming how the music feels.

The first tag in a song’s head (`tags nkgta wip`) names its folder in the song list. The head can also say which game the song is for, `game ekko` (no `game` means NK GTA), and where it belongs in that game: `street Sonnenallee`, `at doener cafe`, `at feld`, `at autoradio`.

For a four-bar solo in the `demo` folder, use `tags demo` or `tags demo physical` for a physical model. Add `game demo` to keep it off the radio in NK GTA. The backing picker only lists a demo while it’s open.

## Code

- `src/score.js`: parses a `.song` text into a song: voices, a timeline of notes for the intro and the loop, and any errors. `compile(text)`.
- `src/synth.js`: the Web Audio synth that plays them. `createSynth(context, destination)` plays songs; `playSound` plays one note without a song, which is how Jam uses it.
- `dsp/`, `src/dsp.js`, `src/dsp-wasm.js`: physical sounds (`bun scripts/physical-sounds.js` lists the score names) written in [Blood](https://github.com/anomalyco/blood) and compiled into one zero-import WebAssembly module (`bun run build:dsp`).
- `src/player.js`: plays a compiled song as a source of some kind at some distance, picked up wherever it has got to: `begin`, `feed`, `tune`, `shape`, `end`, `synthFor`.
- `src/effects.js`: the Ableton-style device chain (Source, Distance, Inferno). `runChain(state)` is what `shape()` uses; add a device by appending to `EFFECTS`.
- `src/key.js`: song key, transposing a score, and writing a new song or brick in that key.
- `src/roll.js`: draws the score and the live take together. `src/ui/roll.jsx` sends clicks on your take to the inspector and score edits to the editor.
- `src/bricks.js`: the loop bricks, and `addBrick(text, brick)`, which adds one to a song's text in the song's key.
- `jam/`: [Jam](jam/README.md), a site of its own at https://jam.0sk.ar, with its own pnpm packages, checks and deploy. Jam uses the jukebox synth; the jukebox imports playing surfaces from `jam/src/instruments/`.
- `tools/`: `src/ui/surface.jsx` loads `play.js` under the roll. `surfaces.js` takes gestures from Jam’s surfaces, `instrument.js` pairs them with sounds, `take.js` keeps what played for the roll, and `inspector.jsx` traces it back to the gesture. `backings.js` checks which songs and patterns fit. Only the separate HTML tools are development pages.
- `src/songs.js`: every song in `music/` as text, via Vite's `import.meta.glob`.
- `src/app.jsx`, `src/document.jsx`, `src/app.css` and `src/ui/`: the jukebox page, in [Solid 2](https://v2.solidjs.com) through `@solidjs/vite-plugin`'s start mode (no `index.html`). `src/ui/state.js` holds the page's state and actions; each part of the page is a component beside it: `TopBar`, `SongList`, `Roll`, `Surface`, `ChordPad`, `Bricks`, `Editor`, `Listen`, `Guide`. The score (`Editor`) is CodeMirror: `cm/look.js` draws it and `cm/controls.js` finds the numbers to drag and what the pointer is over; `paint.js` colours the score, `lint.js` places its mistakes, `link.js` ties it to the roll, `nudge.js` nudges notes, numbers and drum steps, `complete.js` suggests names, `keyboard.js` makes the keyboard a piano. After Teenage Engineering, Ableton, Logic and Dance eJay: the songs on the left, filtered by tag; a black screen with the piano roll, and under it the chord pad or the loop bricks, one at a time like the OP-1's modes; the surface or score below; Listen and the guide a click away.

The page depends on `solid-js` and `@solidjs/web`; what games import (`score`, `synth`, `player`, `roll`, `songs`) depends on nothing. Vite, oxlint, oxfmt and the offline audio renderer are dev tools.

## Using it in a game

Add the repo as a git dependency:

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
- Most songs in `music/` were written for NK GTA; `dodgethis-theme`, `altamesa`, `overthrow`, `flagfall`, `close-shave`, `six-in-the-bath` and `rain-check` are for Ekko. Some say in their `about` line which music they're after. There are no audio samples here: every sound is synthesised.
- NK GTA's sound effects (`public/sfx/`) did not come over; their source isn't recorded.
