# Shared music model

Where this is heading, not how to build it. One song, two views: a shared performance ([Jam](https://jam.0sk.ar)) and a score (this jukebox). Each keeps its own design and deploys on its own.

## Proposed words

These are our working words, not a universal standard.

- **Player**: a human or robot who makes gestures.
- **Gesture**: one action on a playing surface.
- **Playing surface**: a keyboard, Swarm, Steps, Drums or Strum. It includes the rules, such as turning wire crossings into notes.
- **Instrument**: surface + sound.
- **Sound**: what you hear, such as the Blood vibraphone.
- **Part**: a musical contribution. It's editable, whoever plays it.
- **Pattern**: a named passage that can span parts, as in `.song`.
- **Arrangement**: order and repeats.
- **Clock**: shared musical time.
- **Mix**: levels, pan, effects and placement.

A part keeps whatever is needed to reproduce it. For Swarm that's wires, fly paths and seed; for Steps, each step's pitch, length, loudness and fog, plus the swing. For Strum, where each swipe landed, which strings it crossed and how hard. For Drums in Flip it's the sound of each row and the position and loudness of each hit. Keeping the drawing isn't the same as recording the resulting notes.

"Voice" doesn't mean sound: in synth polyphony, a four-note chord normally uses four voices.

## Today

The Guide and the editor's hints use the words above. `.song` files and saved Jam parts keep their old ones, and nothing needs migrating:

| In a `.song` file              | Means                                           |
| ------------------------------ | ----------------------------------------------- |
| `voice bass upright part=root` | part `bass`, sound `upright`, chord role `root` |

- **Shared sounds**: Jam plays the jukebox's sounds from the same code, `src/synth.js`, Blood's physical ones included. Change a sound and it changes in both. Some Jam instruments also have sounds of their own.
- **Flip**: `bun run dev` opens it at <http://localhost:5173>, in development only. Play Swarm, Steps, Drums or Strum over a passage of a song, Midnight Octet to begin with. Only the chosen surface plays. Change surface or sound mid-take: all four drawings stay, and earlier notes and hits keep their sound. Flip to the score to read your last time through the passage, and back, without stopping playback. The score is read only: a take can't be edited or saved, and pressing Play starts a new one.
- **Choosing a song**: stop, press the song's title, then pick a song. It opens whole, intro and then loop, as Jukebox plays it, if it fits; or pick a passage to repeat just that. Tempo, key, swing, chords, mix and score follow; your drawings stay. It sounds as it does in Jukebox, through the same level, tone and reverb. Surfaces start empty, so you hear only the song until you draw or press Try an example. Harmony, Strum's strings and the score follow each section. The whole song and each passage keep their own mix and last take until you press Play on it again. A reload forgets them. A drawing is four bars, so it comes round twice in an eight-bar passage. Flip offers passages of four bars, eight or any multiple of four, with four beats a bar and four steps a beat, from songs with a `key`. The others are listed with what doesn't fit. The whole song also needs every section to fit, in one tempo and key; Close Shave's two-bar intro doesn't. Set a song's `key` in its score and those that fit can join.
- **Strum**: swipe across six strings where you want a strum. They're tuned to the chord the backing has at that moment, changes mid-bar included, and a passage with no chord there leaves them quiet. It starts on acoustic guitar. Inspect a strum to see its notes each time it comes round.
- **Drums**: tap to add or remove a hit. Higher in the row hits harder. Drag sideways to paint, Shift-drag to erase. Pick a row in Sound to change just that row. Swarm and Steps keep their shared pitched sound.
- **Live inspection**: pick a note or hit in the readout or score to see what made it: a fly and a wire, a step, or a drum row and step. Or press Inspect, then tap a wire, fly, step, hit or control to look at it without changing it. Fog has a page too: it lists the notes on Steps that play only some of the time.

Jam and the jukebox are still two sites with their own pages, clocks and saved formats. Jam lives in [`jam/`](../jam/README.md).

## Roadmap

1. **The program explains itself**, begun with Swarm, Steps and Drums, and growing. No separate wiki or manual: the words above are ways into the running program, and each opens the real thing, where you can play it, look inside it and change it. Next, more of the words, and following any of them further in. Two influences: Emacs, where you can ask any part of the running system what it is, and Bret Victor, where you change a thing and see at once what it does.
2. **Flip**: a whole song or one passage, read only, works. Editing and keeping a take come later.
3. Play with both, then generalise.

Each step shares only the sounds, clock, parts and UI it needs.

Ekko Sound stays as it is.
