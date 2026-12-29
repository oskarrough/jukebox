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

The jukebox's UI and `.song` files still use the current words.

| Today                          | Proposed                                        |
| ------------------------------ | ----------------------------------------------- |
| `voice bass upright part=root` | part `bass`, sound `upright`, chord role `root` |
| instrument (Guide, picker)     | sound                                           |
| keyboard, chord pad, step pads | playing surfaces                                |

Nothing is renamed or migrated yet. Jam lives in [`jam/`](../jam/README.md) and shares no code with the jukebox yet.

## Roadmap

1. **The program explains itself**, next. No separate wiki or manual: the words above are ways into the running program, and each opens the real thing, where you can play it, look inside it and change it. Open Playing surface, then Swarm, draw some wires, change its sound from vibraphone to cello, see the notes it makes, and follow any word further in. Two influences: Emacs, where you can ask any part of the running system what it is, and Bret Victor, where you change a thing and see at once what it does.
2. **Flip**. Loop four bars of Midnight Octet in the score, flip to Swarm, play the Blood vibraphone over the loop, then flip back and see what you played. Playback never restarts.
3. Play with both, then generalise.

Each step shares only the sounds, clock, parts and UI it needs.

Ekko Sound stays as it is.
