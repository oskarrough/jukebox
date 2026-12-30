# Songs and loopjams

The plan for how the parts of the jukebox fit together, so that every page and game can share them. What works today is marked; the rest is planned. How each part plays now is in [music.md](music.md).

A **song** is the whole piece. A **loopjam** goes round one part of it, or a fresh empty loop, and you play on it, alone or with friends. You can turn one into the other when you want to.

## The words

- **Song**: the whole piece, from its first part to its last.
- **Score**: a song, written, as a file you can take anywhere. Nothing you draw changes it.
- **Loop**: one part of a song going round, or a fresh empty one.
- **Loopjam**: one loop going round, with one or more players on it. It's what you start, join and come back to.
- **Table**: the circle you see a loopjam on. Each ring is a seat, and a player can sit down at any free one.
- **Instrument**: a surface + a sound.
- **Voice**: what one sound plays, typed in the score.
- **Track**: what one instrument plays, drawn on a surface.

Alone, it's still a loopjam: the other seats are empty, and you can move between them yourself. Alone, you can also let the whole song go round instead of one part. What friends share is always one loop, never a whole song.

Press Loopjam to share a pattern. Everyone at the link gets the score and plays the same pattern. Press Invite to copy the link again. The display shows who’s here, including listeners. Press ⋯ to set your name or choose New room. New room takes just you to an empty table and copies its link. The people and drawings in the old room stay there. Your solo drawings stay in your browser.

## Keeping something

Three different wishes, never one button that guesses:

| You want to         | You get                                      | Today                                                                                                                    |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| carry on jamming    | the drawings, saved by themselves            | Works, for one person in one browser. Dropped clips and unkept takes don't survive a reload.                             |
| let someone hear it | a recording of the sound                     | Planned. `bun run render` makes a WAV of a score, without drawings.                                                      |
| turn it into a song | notes in a score, with some of the feel lost | One track at a time: Keep last loop, then make an editable copy, which is a song of its own. Whole loopjams are planned. |

So a score doesn't have to express every gesture.

## What each part owns

Today most of this is tangled together in `src/play/play.js` and `src/ui/state.js`, and `src/ui/about-song.js` rebuilds a small piece of it. The plan is one **live song**: a score while it's open, playing whole or going round one loop. Pages show it and never keep time themselves. A loopjam is a live song with players; with friends, it stays on one loop.

```mermaid
flowchart TD
  P[Player] -->|draws on| T[Track]
  P -->|sits down in| J
  S[Score] -->|key, chords, tempo, meter| L[Live song]
  L -->|time and chords| T
  J[Loopjam] -->|one loop, and who sits where| L
  T -->|notes| E[Sound engine]
  V[Flat surface, table, piano roll] -.->|show| L
  L -.->|if you choose| S
  L -.->|if you choose| R[Recording]
```

| Part                      | Owns                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Score                     | the written notes, chords, key, tempo and meter                                                                              |
| Live song                 | the open score, the clock, play and stop, the tracks, and the take: what was heard                                           |
| Loopjam                   | which loop goes round, the players, and who sits where                                                                       |
| Clock                     | where we are, the grid, which steps are due                                                                                  |
| Track                     | its instrument, its drawings (one per surface), level, mute, and every sound it has started                                  |
| Surface                   | the drawing, and turning it into gestures. It knows how its sound behaves (struck, held or breathed), never which one it is. |
| Player                    | which track they have in hand                                                                                                |
| Table, flat surface, roll | size and pixels only                                                                                                         |

The hard parts belong to the track: held notes and their bends, the one breath Contour's flute plays a line on, and a kept loop standing in for the drawing. A 3/4 page is split: the clock owns the meter, the surface a drawing for each.

## In what order

Surface and `/about` now share `src/play/clock.js`. It follows the start time the player gives it, keeps the grid (`drawingTime`) and says which ticks are due. Both pages ask on a timer, not while painting: a hidden tab can stop painting. Each page still plays the steps (`stepDrawing`) and handles its own sounds.

Next, in order:

1. A track's plain notes, then held notes and breaths, then kept loops.
2. Play and stop.

## Where the code says something else

- **instrument**: a surface in `src/surfaces/`, a sound in `src/instruments.js`. `createInstrument` in `src/track/instrument.js` has it right. Drums and Gears have a sound per row.
- **track**: `src/play/play.js` uses it for the score's voices too, and so does the code of the inspector, though not its words.
- **player**: `src/player.js` is the playback engine, not a person.
- One at a time: the key belongs to the audio context (`kit(audio).key`) and the take to the whole page (`src/track/take.js`), so two live songs can't share a page yet.
- **loop**: in a score, the `loop` line is the order of the patterns that repeat, often the whole song, not one part going round.
- **table**: it shows the four bars a drawing lasts, even when what's playing is longer.
