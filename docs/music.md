# Shared music model

Where this is heading, not how to build it. One song, two views: a shared performance ([Jam](https://jam.0sk.ar)) and a score (this jukebox). Each keeps its own design and deploys on its own.

## Proposed words

These are our working words, not a universal standard.

- **Player**: a human or robot who makes gestures.
- **Gesture**: one action on a playing surface.
- **Playing surface**: a keyboard, or Swarm. It includes the rules, such as turning wire crossings into notes.
- **Instrument**: surface + sound.
- **Sound**: what you hear, such as the Blood vibraphone.
- **Part**: a musical contribution. It's editable, whoever plays it.
- **Pattern**: a named passage that can span parts, as in `.song`.
- **Arrangement**: order and repeats.
- **Clock**: shared musical time.
- **Mix**: levels, pan, effects and placement.

A part keeps whatever is needed to reproduce it. For Swarm that's wires, fly paths and seed, which is not the same as recording the resulting notes.

"Voice" doesn't mean sound: in synth polyphony, a four-note chord normally uses four voices.

## Today

The Guide and the editor's hints use the words above. `.song` files and saved Jam parts keep their old ones, and nothing needs migrating:

| In a `.song` file              | Means                                           |
| ------------------------------ | ----------------------------------------------- |
| `voice bass upright part=root` | part `bass`, sound `upright`, chord role `root` |

- **Shared sounds**: Jam plays the jukebox's sounds from the same code, `src/synth.js`, Blood's physical ones included. Change a sound and it changes in both. Some Jam instruments also have sounds of their own.
- **Flip**: `bun run dev` opens it at <http://localhost:5173>, in development only. Swarm plays over four bars of Midnight Octet; flip to the score to read the last four bars you played, and back, without stopping playback. The score is read only: a take can't be edited or saved, and pressing Play starts a new one.
- **Live inspection**: beside Swarm you can open its playing surface, sound and part, change the first two and see which fly and wire made each note.

Jam and the jukebox are still two sites with their own pages, clocks and saved formats. Jam lives in [`jam/`](../jam/README.md).

## Roadmap

1. **The program explains itself**, begun with Swarm and growing. No separate wiki or manual: the words above are ways into the running program, and each opens the real thing, where you can play it, look inside it and change it. Next, more of the words, and following any of them further in. Two influences: Emacs, where you can ask any part of the running system what it is, and Bret Victor, where you change a thing and see at once what it does.
2. **Flip**: four bars, read only, works. Editing and keeping a take come later.
3. Play with both, then generalise.

Each step shares only the sounds, clock, parts and UI it needs.

Ekko Sound stays as it is.
