# The code

What the parts are and how to run them. The words for what's on the page are in [music.md](music.md).

## Where it lives

- `src/score.js`: parses a `.song` text into a song: voices, a timeline of notes for the intro and the loop, and any errors. `compile(text)`.
- `src/sequence.js`: use `sequence(song, list, offset)` for playback. A voice offset can put an attack outside its written turn. `t` is when it plays in this turn, `ev` the original event for the synth and roll.
- `src/tempo.js`: converts written steps to seconds and back for the score, roll, drawings and renders. Use `stepTime` and `stepAt` within a section, `barTime` for a bar line and `passageTime` across loop turns. Only steady sections have a fixed `barDur`.
- `src/synth.js`: the Web Audio synth that plays them. `createSynth(context, destination)` plays songs; `playSound` plays one note without a song, which is how Jam uses it.
- `dsp/`, `src/dsp.js`, `src/dsp.wasm`: physical sounds (`bun scripts/physical-sounds.js` lists the score names) written in [Blood](https://github.com/anomalyco/blood) and compiled into one zero-import WebAssembly module (`bun run build:dsp`).
- `src/player.js`: plays a compiled song as a source of some kind at some distance, picked up wherever it has got to: `begin`, `feed`, `tune`, `shape`, `end`, `synthFor`.
- `src/effects.js`: the Ableton-style device chain (Source, Distance, Inferno). `runChain(state)` is what `shape()` uses; add a device by appending to `EFFECTS`.
- `src/key.js`: song key, transposing a score, and naming a new song.
- `src/roll.js`: draws the score and the live take together. `src/ui/roll.jsx` sends clicks on your take to the inspector and score edits to the editor.
- `src/bricks.js`: the loop bricks, and `addBrick(text, brick)`, which adds one to a song's text in the song's key.
- `jam/`: [Jam](../jam/README.md), a site of its own at https://jam.0sk.ar, with its own pnpm packages, checks and deploy. Jam uses the jukebox synth; the jukebox imports playing surfaces from `jam/src/instruments/`.
- `tools/`: `src/ui/surface.jsx` loads `play.js` under the roll. `surfaces.js` takes gestures from Jam’s surfaces, `instrument.js` pairs them with sounds, `take.js` keeps what played for the roll, and `inspector.jsx` traces it back to the gesture. `table.js` runs Jam’s own dial (`jam/src/view.js` and `heart.js`) over the same tracks, and here it’s called the table: change how it looks or feels in Jam, never here. `backings.js` checks which songs and patterns fit. `clock.js` keeps the drawing grid and supplies due ticks to both Surface and `/about`. Only the separate HTML tools are development pages.
- `src/songs.js`: every song in `music/` as text, via Vite's `import.meta.glob`.
- `src/app.jsx`, `src/document.jsx`, `src/app.css` and `src/ui/`: the jukebox page, in [Solid 2](https://v2.solidjs.com) through `@solidjs/vite-plugin`'s start mode (no `index.html`). `src/ui/state.js` holds the page's state and actions; each part of the page is a component beside it: `TopBar`, `SongList`, `Roll`, `Surface`, `ChordPad`, `Bricks`, `Editor`, `Listen`, `Guide`. The score (`Editor`) is CodeMirror: `cm/look.js` draws it and `cm/controls.js` finds the numbers to drag and what the pointer is over; `paint.js` colours the score, `lint.js` places its mistakes, `link.js` ties it to the roll, `nudge.js` nudges notes, numbers and drum steps, `complete.js` suggests names, `keyboard.js` makes the keyboard a piano. After Teenage Engineering, Ableton, Logic and Dance eJay: the songs on the left, filtered by tag; a black screen with the piano roll, and under it the chord pad or the loop bricks, one at a time like the OP-1's modes; the surface or score below; Listen and the guide a click away.

The page depends on `solid-js` and `@solidjs/web`; what games import (`score`, `synth`, `player`, `roll`, `songs`) depends on nothing. Vite, oxlint, oxfmt and the offline audio renderer are dev tools.

- `src/ui/about.jsx` and `about-song.js`: the playable diagram at `/about`. Keep it lazy and outside `Session` so the home page needn’t load the table and trying the example can’t replace the listener’s last song. `node scripts/paint-about.js` paints its pictures with Jam’s landscape brush.

## Songs on disk

A `.song` file put in `music/` shows up on its own. On the dev server, Save in the page writes it there; the built site downloads the file instead. `bun run render` also takes a path to a `.song` file elsewhere, and stops at ten minutes; its options are in the [compose-song skill](../.agents/skills/compose-song/SKILL.md#check-it).

## Deploys

Use `bun run build && bun run deploy`, not `cf deploy`. [Cloudflare can serve the page and its scripts from different versions](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/), even with a 100% rollout. The page revalidates on every visit. Before switching it, `scripts/deploy.js` copies all of Vite’s hashed files to the private `jukebox-assets` R2 bucket. Keep them there: an old tab may open the editor for the first time weeks later. Cloudflare serves the current files directly; the Worker looks up only missing `/assets/` paths in R2.

When introducing the archive, create the bucket once (`bunx cf r2 buckets create --name jukebox-assets`). First deploy the new Worker with the **unchanged live** `dist/client` so both versions serve the same page. Once the archive is reachable, deploy normally. Backfill earlier builds with `bun run deploy --archive-only <old-client-directory>`; this never switches traffic. Add `--local` to seed a local `cf dev` instead.

To check a rollout, save the old script URL and open a tab before deploying. Afterwards both old and new scripts should return JavaScript, and `/assets/missing.js` should return 404, not HTML. Open the score in the old tab without reloading it.

## Browser tests

`bun test` skips `tests/*.browser.js`. In a fresh checkout, `pnpm --dir jam install --frozen-lockfile` supplies Playwright; for the local relay also run `pnpm --dir jam/sync install --frozen-lockfile`. Run one short muted check at a time:

- `node tests/hand.browser.js` for the hand; each file gives its command at the top.
- `node tests/together.browser.js` for a loopjam. It starts its own Vite server, local WebSocket relay and two separate muted browsers. Extend this test for sharing, seat changes, drawings or timing. To test the Cloudflare Worker itself instead, `bun run build` then `npx cf dev -- --ip 127.0.0.1 --port <free-port>`; plain Wrangler misses `cloudflare.config.ts`.
- For the separate Jam site, see [its checks](../jam/AGENTS.md#landing). Give `pnpm two-tabs` a few minutes, not 50 seconds. If a browser check times out under load, retry once when idle, then compare with unchanged main before blaming the edit.

## Other devices

Open the dev server over https. On a plain http address, browsers switch off low-latency audio: hi-hats, ride, crash and conga are silent, Strum’s guitar is only a stand-in, and the page says so. On a Tailscale network with HTTPS certificates on, run this once:

```sh
sudo tailscale serve --bg --https=8443 http://127.0.0.1:5173
```

`node scripts/address.js` then prints the address. Browser drafts belong to the address they were made at, so ones from an http address stay there.
