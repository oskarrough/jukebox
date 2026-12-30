# Using the jukebox in a game

NK GTA and Ekko both install it as a package. How to write a song that suits a game is in [games.md](../.agents/skills/compose-song/games.md).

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

Keep Vite from pre-bundling the package, or `jukebox/songs` can't find its files:

```js
// vite.config.js
export default { optimizeDeps: { exclude: ['jukebox'] } }
```

For a few songs instead of all of them, import each file: `import('jukebox/music/rain-check.song?raw')`.

`jukebox/songs` needs Vite (it uses `import.meta.glob`). Without Vite, fetch or read the files from `jukebox/music/*.song` and `compile` the text yourself. Distances are in the game's tiles; `HEAR` and `KINDS` in `src/player.js` say how far each kind of source carries and how it sounds.
