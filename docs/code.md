# The code

What the parts are and how to run them. The words for what's on the page are in [music.md](music.md).

## Where it lives

- `src/score.js`: parses a `.song` text into a song: voices, a timeline of notes for the intro and the loop, and any errors. `compile(text)`. Use `musicLine(line)` in the editor too: `name` identifies the line (`clav.wah`), `owner` the voice (`clav`). A drum’s pedal line isn’t a row of drum pads.
- `src/sequence.js`: use `sequence(song, list, offset)` for playback. A voice offset can put an attack outside its written turn. `t` is when it plays in this turn, `ev` the original event for the synth and roll.
- `src/wah.js`: the wah pedal: the circuit and its sources, the foot line's words, and each note's path for the foot (`ev.foot`), so a player can join anywhere.
- `src/tempo.js`: converts written steps to seconds and back for the score, roll, drawings and renders. Use `stepTime` and `stepAt` within a section, `barTime` for a bar line and `passageTime` across loop turns. Only steady sections have a fixed `barDur`.
- `src/synth.js`: the Web Audio synth that plays them. `createSynth(context, destination)` plays songs; `playSound` plays one note without a song.
- `dsp/`, `src/dsp.js`, `src/dsp.wasm`: physical sounds (`bun scripts/physical-sounds.js` lists the score names) written in [Blood](https://github.com/anomalyco/blood) and compiled into one zero-import WebAssembly module (`bun run build:dsp`).
- `src/player.js`: plays a compiled song as a source of some kind at some distance, picked up wherever it has got to: `begin`, `feed`, `tune`, `shape`, `end`, `synthFor`.
- `src/effects.js`: `shape(kind, distance, own, inCar)` sets the level, reverb and filter for Listen and games.
- `src/key.js`: song key, transposing a score, and naming a new song.
- `src/roll.js`: draws the score and the live take together. `src/ui/roll.jsx` sends clicks on your take to the inspector and score edits to the editor.
- `src/bricks.js`: the loop bricks, and `addBrick(text, brick)`, which adds one to a song's text in the song's key.
- `src/surfaces/`: the 15 drawing surfaces, their settings and the empty ring. Keep ids and drawing formats stable. Every surface sends gestures to its track (`playNote`, `previewNote`, `holdNote`); only the track plays them, including on `/about`. Saved drawings also keep an ink number with each stroke (`lib/voiced.js`), which isn’t the sound picker’s sound.
- `src/play/`: playing surfaces over a song. `play.js` mounts them; `src/ui/surface.jsx` loads it under the roll. `backings.js` checks which songs and parts fit, `steps.js` cuts them into drawings, and `clock.js` keeps the drawing grid and supplies due ticks to both Surface and `/about`. `step-in-hand.js` moves a step you took from the roll.
- `src/track/`: what one instrument plays. `surfaces.js` takes gestures from `src/surfaces/`, `instrument.js` pairs them with sounds, `take.js` keeps what played for the roll, `recovery.js` saves and restores the drawings, and `named.js` and `named-store.js` are named instruments.
- `src/strum/`: Strum’s guitar: its tuning, sound, the rest of your hand on it and string length. `live-blood/` is the guitar as it plays live.
- `src/keep/`: kept loops, from Keep last loop to Edit as new song.
- `src/inspector/`: traces a note or hit on the roll back to the gesture, with Notes and Mix beside it.
- `src/table/`: the table. `table.js` shows the tracks as rings, `view.js` draws them, `heart.js` the eye and `harmony.js` the chords.
- `src/loopjam/`: `loopjam.js` joins a loopjam and tracks who’s at each seat, `client.js` talks to the relay, `worker.js` is the relay on Cloudflare and `protocol.js` what they share. `src/ui/state.js` chooses which room to join and `src/ui/top-bar.jsx` shows who’s there. Keep connection notices over the surface, not in a row of their own: resizing the table moves the rings under a player’s hand.
- `tools/`: the development pages, at `/tools/` on the dev server. Nothing the program runs lives there.
- `src/play/robot.js`: reads a motif off any surface by playing its drawing to itself, and works out a robot's part. The room stores the motif and the turn it started on, never each variation: every browser gets the same part from the clock, so keep it free of chance. A robot has no connection of its own, so to the relay its seat is empty, which is why anyone can take it or send it away.
- `src/songs.js`: every song in `music/` as text, via Vite's `import.meta.glob`.
- The [song reference](../.agents/skills/compose-song/reference.md) is also the Guide beside the score. Vite turns its Markdown into HTML at build time. Keep shortcuts in `src/ui/guide.jsx` and voice options in `src/instruments.js`, not in a second table.
- `src/app.jsx`, `src/document.jsx`, `src/app.css` and `src/ui/`: the jukebox page, in [Solid 2](https://v2.solidjs.com) through `@solidjs/vite-plugin`'s start mode (no `index.html`). `src/ui/state.js` holds the page's state and actions; each part of the page is a component beside it: `TopBar`, `SongList`, `Roll`, `Surface`, `ChordPad`, `Bricks`, `Editor`, `Listen`, `Guide`. The score (`Editor`) is CodeMirror: `cm/look.js` draws it and `cm/controls.js` finds the numbers to drag and what the pointer is over; `paint.js` colours the score, `lint.js` places its mistakes, `link.js` ties it to the roll, `nudge.js` nudges notes, numbers and drum steps, `complete.js` suggests names, `keyboard.js` makes the keyboard a piano. After Teenage Engineering, Ableton, Logic and Dance eJay: the songs on the left, filtered by tag; a black screen with the piano roll, and under it the chord pad or the loop bricks, one at a time like the OP-1's modes; the surface or score below; Listen and the guide a click away.

The page depends on `solid-js` and `@solidjs/web`; what games import (`score`, `synth`, `player`, `roll`, `songs`) depends on nothing. Vite, oxlint, oxfmt and the offline audio renderer are dev tools.

- `src/ui/about.jsx` and `about-song.js`: the playable diagram at `/about`. Keep it lazy and outside `Session` so the home page needn’t load the table and trying the example can’t replace the listener’s last song. `node scripts/paint-about.js` paints its pictures with the table’s landscape brush.

## Songs on disk

A `.song` file put in `music/` shows up on its own. On the dev server, Save in the page writes it there; the built site downloads the file instead. `bun run render` also takes a path to a `.song` file elsewhere, and stops at ten minutes; its options are in the [compose-song skill](../.agents/skills/compose-song/SKILL.md#check-it).

To hear drawings without a browser, `node scripts/render-robot.js` renders a motif and eight turns of a robot's part, with notes and levels for each. Give it a surface and its state as JSON for another motif; `--with-you` keeps yours going.

## Preview with friends

`bun run build && bun run preview` runs the built site and its real Worker locally. Loopjams need the WebSocket at `/sync/ws` on the same host as the page. The ordinary Vite dev server is for playing alone. Use `cf dev` via the preview script, not plain Wrangler, which misses `cloudflare.config.ts`.

For a shared preview on port 8444 follow [AGENTS.md](../AGENTS.md): check who’s using it first, then run the preview on port 5376 behind Tailscale. No deploy is needed.

## Browser tests

`bun test` skips `tests/*.browser.js`. The root install includes Playwright and the test relay. On a fresh machine run `bunx playwright install chromium` once. Run one short muted check at a time. If a page never finishes loading, listen for `requestfailed`: on WSL the network can change for a moment, and Chromium then drops the page’s files with `ERR_NETWORK_CHANGED`. Run it again.

- `node tests/hand.browser.js` for the hand; each file gives its command at the top.
- `node tests/robot.browser.js` for a robot, alone and in a loopjam.
- `node tests/loopjam.browser.js` for a loopjam. It starts its own Vite server and two separate muted browsers. This and the slow-connection test (`tests/relay.test.js`) each start the local WebSocket relay on a free port; neither needs a running preview. Extend this test for sharing, seat changes, drawings or timing.

## Other devices

Open the dev server over https. On a plain http address, browsers switch off low-latency audio: hi-hats, ride, crash and conga are silent, Strum’s guitar is only a stand-in, and the page says so. On a Tailscale network with HTTPS certificates on, run this once:

```sh
sudo tailscale serve --bg --https=8443 http://127.0.0.1:5173
```

`node scripts/address.js` then prints the address. Browser drafts belong to the address they were made at, so ones from an http address stay there.
