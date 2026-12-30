# Scores and loopjams

The plan for how the parts of the jukebox fit together, so that every page and game can run the same song. What works today is marked; the rest is planned. How each part plays now is in [music.md](music.md).

A **score** is written. A **loopjam** is played. You can turn one into the other when you want to.

## The words

- **Score**: the song, written, as a file you can take anywhere. Nothing you draw changes it.
- **Loopjam**: the song plus everyone's drawings over it. It's what you start, join and come back to.
- **Instrument**: a surface + a sound.
- **Table**: the circle you see a loopjam on. It shows the four bars a drawing lasts, even when the song's loop is longer.

A **voice** is a part typed in the score, and a **track** is one you draw. Proposed, not settled: a **ring** is a track seen on the table.

## Keeping something

Three different wishes, never one button that guesses:

| You want to         | You get                                      | Today                                                                                                                    |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| carry on jamming    | the drawings, saved by themselves            | Works, for one person in one browser. Dropped clips and unkept takes don't survive a reload.                             |
| let someone hear it | a recording of the sound                     | Planned. `bun run render` makes a WAV of a score, without drawings.                                                      |
| turn it into a song | notes in a score, with some of the feel lost | One track at a time: Keep last loop, then make an editable copy, which is a song of its own. Whole loopjams are planned. |

So a score doesn't have to express every gesture.

## What each part owns

Today most of this is tangled together in `tools/play.js` and `src/ui/state.js`, and `src/ui/about-song.js` rebuilds a small piece of it. The plan is one loopjam that pages show and never keep time for.

```mermaid
flowchart TD
  P[Player] -->|draws on| T[Track]
  S[Score] -->|key, chords, tempo, meter| L[Loopjam]
  L -->|time and chords| T
  T -->|notes| E[Sound engine]
  V[Flat surface, table, piano roll] -.->|show| L
  L -.->|if you choose| S
  L -.->|if you choose| R[Recording]
```

| Part                      | Owns                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Score                     | the written notes, chords, key, tempo and meter                                                                              |
| Loopjam                   | the open score, the clock, play and stop, the tracks, the players, and the take: what was heard                              |
| Clock                     | where we are, the grid, which steps are due                                                                                  |
| Track                     | its instrument, its drawings (one per surface), level, mute, and every sound it has started                                  |
| Surface                   | the drawing, and turning it into gestures. It knows how its sound behaves (struck, held or breathed), never which one it is. |
| Player                    | which track they have in hand                                                                                                |
| Table, flat surface, roll | size and pixels only                                                                                                         |

The hard parts belong to the track: held notes and their bends, the one breath Contour's flute plays a line on, and a kept loop standing in for the drawing. A 3/4 page is split: the clock owns the meter, the surface a drawing for each.

## In what order

Each step moves code out of the Jukebox's own Surface, with a second page using it as proof. A second copy would drift.

1. The clock. Both pages share the grid (`drawingTime`, `stepDrawing`) but each works out for itself which steps are due.
2. A track's plain notes, then held notes and breaths, then kept loops.
3. Play and stop.
4. Players, and joining a loopjam with a friend. Today that's only in [Jam](https://jam.0sk.ar), without a score.

## Where the code says something else

- **instrument**: a surface in `jam/src/instruments/`, a sound in `src/instruments.js`. `createInstrument` in `tools/instrument.js` has it right. Drums and Gears have a sound per row.
- **track**: `tools/play.js` and the inspector use it for the score's voices too.
- **player**: `src/player.js` is the playback engine, not a person.
- **dial**: Jam's own code and docs keep this word for the table.
- One at a time: the key belongs to the audio context (`kit(audio).key`) and the take to the whole page (`tools/take.js`), so two loopjams can't share a page yet.
