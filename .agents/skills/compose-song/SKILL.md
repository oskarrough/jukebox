---
name: compose-song
description: Write or compose a song for the jukebox, NK GTA (nkgta) or Ekko, as a plain-text .song file in music/ played by the jukebox's Web Audio synth. Use for "write a song for the jukebox", "compose a track for nkgta", "a song for Sonnenallee", or reworking an existing .song.
---

# Compose a song

## From a loose ask

Half a sentence ("can we do some X?") is a whole brief. Don't ask back, write it:

1. Settle the size. If the ask gives one, that's it. Otherwise take it from the wording: a sketch, idea or loop is one pattern, a song has sections that each bring something new, an epic runs about three minutes. No hint at all: start small, one pattern of roughly 4 to 20 seconds, and stop there. Someone who loves it will ask for more.
2. Find one unforgettable idea. Before writing notes, finish this sentence: "it's the one where…". It can be a tune, a groove, a sound or a chord change. Everything else makes room for it; a part that doesn't help it goes.
3. Write in the spirit, never a copy. From an artist or record they name, take the feel, groove, harmony and arrangement. Never its melody, riff or lyrics.
4. Use only the physical instruments (`bun scripts/physical-sounds.js`), without `brush`, unless they ask for a synth. Most older songs use synths: learn their bars, not their sounds.
5. Fake nothing. If the style leans on a sound we don't have (a sitar, a pedal steel), leave its part out; a near sound in its place, or a voice named after it, is still a fake. Write for what the instruments we have do well, and say what's missing in one line.
6. If it gets chaotic or harsh, take away before you add.

A second round polishes the same song: keep its idea, chords and shape, and change how it's played (timing, ghost notes, force, balance), unless the person asks for a new one. “Nice, but too easy” asks for more bite, not another tune.

For NK GTA, Ekko or anything a game plays, read [games.md](games.md) too: its lengths and sounds go before 1 and 4.

### The answer

At most four short lines, no tour of the sections:

- a link that opens on their device: `<address>/song/<name>`, with the address `node scripts/address.js` prints. Give the https one: on plain http, hi-hats, ride, crash and conga are silent. If it prints localhost, see “Other devices” in [code.md](../../../docs/code.md#other-devices). The dev server is normally running already; start one only if nothing answers.
- the size you made, and the second to listen at, with what happens there
- what's missing, if anything
- that you can't hear it, so it's theirs to judge

## The score

Songs live in `music/<name>.song`, one per file; the page and `bun test` find new ones on their own. Everything the format can say is in [reference.md](reference.md), which ends with what it can't do yet; every sound, with a line on it, is in `src/instruments.js`. Then read one or two of the examples below, nearest your style first: they show how much goes in a bar, not how long to write.

A Sound is what you hear. An Instrument is a playing surface plus a sound. A score names only the sound: `voice bass upright part=root` is the voice `bass`, its sound `upright` and its chord role `root`. A track is what someone draws on a surface, never a line in a score.

For the physical palette, run `bun scripts/physical-sounds.js` from the repo root. It lists the exact `.song` names for notes and drums. Count the playable instruments in the ensemble, not the code behind them: kick, snare and tom share a drumhead solver but are three drums. `hat` and `ohat` are one pair with different default strikes (closed or open). Each voice gets its own pair, so keep open strikes and foot closes on the same voice.

```
title    Weserstraße bei Nacht
about    One line: what it is, where it plays, what music it's after.
key      Am
tempo    96
tags     physical

voice lead  rhodes  vol=0.5 pan=-0.2
voice bass  upright vol=0.9
voice kick  akick
voice hat   hat     vol=0.4

pattern A
lead | A4- C5- E5--- .... D5- C5- | [Am7]--------------- |
bass | A1------- .. A1- ~E2--- | F1------- .. F1- ~G1--- |
kick | X... .... X.x. .... | % |
hat  | x.x. x.x. x.x. x.x. | % |

# B is A with a new second bar for the lead
pattern B from A
lead@2 | E5--- D5--- C5------- |

pattern intro from A
mute bass kick

play intro
loop A B A B*2
```

To bend the tempo, write `pattern riff tempo=132>90`. For a slow ending try `tempo=96>96>56`; to lean into a landing and hang back after it, `tempo=96>112>84`. The middle speed falls halfway through the written beats. Each repeat starts the bend again. Dashes hold a note through it.

For piano, give the bass its own voice so it can ring under changing notes. Stack touch marks for in-between strengths: `?` is soft (0.48), `!?` is a little stronger (0.60), unmarked is normal (0.80). The same marks work on drum hits. No volume changes needed.

```
voice line piano
voice low  piano

pattern dusk
line | B4!?------- G4?------- |
low  | E2--------------- |
```

## Examples by style

| Style                              | Read                                          |
| ---------------------------------- | --------------------------------------------- |
| One idea in 20 seconds             | `kitchen-light`                               |
| Melody and story                   | `glass-ticket`                                |
| Mallets, bass and drums that swing | `pocket-terminal`                             |
| Dub echoes played by musicians     | `night-ferry`                                 |
| Tenor over conga                   | `six-in-the-bath`                             |
| Techno, dub, anything kick and sub | `hermannstrasse-um-drei`, `wriezener-bahnhof` |
| Broken beat, a kit crushed as one  | `subsidence`                                  |
| Trap, phonk                        | `tempo-30`                                    |
| Amapiano                           | `schiller-amapiano`                           |
| Cumbia, reggaeton                  | `doble-fila`                                  |
| Boom bap                           | `same-hand`                                   |
| Maqam: Turkish, Arabic             | `maybachufer`, `karl-marx-strasse`            |
| Jazz-funk, samba                   | `overthrow`, `flagfall`, `dodgethis-theme`    |
| Spy jazz, woodwind articulation    | `the-fourth-tumbler`                          |
| Technopop over half-time weight    | `close-shave`                                 |
| Orchestral                         | `tempelhofer-feld`, `luftbruecke`             |
| Folk, acoustic                     | `altamesa`, `buschkrugallee`                  |
| Rock                               | `grenzallee`, `a100`                          |
| Desert rock, a riff through an amp | `one-beat-short`                              |
| Flamenco, one guitar alone         | `faltan-palmas`                               |
| Flamenco, a run handed to a cello  | `no-te-apagues`                               |

Write for what the player does while a note rings, not only which notes ([sounds.md](../../../docs/sounds.md) has the principle for instrument work; the marks are in the reference). `the-fourth-tumbler` leaves the flute exposed and sets two gestures side by side, so a listener can tell them apart:

```
# 0:32, bridge: one breath swells from straight tone into vibrato, then a slurred trill; bar 4 is the same trill tongued
flute | G5<-------:novib --------:vib | G5 ~A5 ~G5 ~A5 ~G5 ~A5 ~G5 ~A5 ~G5------- | .... Bb5--- ~D6------- | C6 D6 C6 D6 C6 D6 C6 D6 C6--- .... |
# 1:12, reveal: a flutter inside a held note, no new attack
flute | C6---:flutter -------- Bb5- Ab5- |
# 1:06.5, third tumbler: the trumpet alone, one breath from round to brassy and back
horn  | D4 F#4 A4 C5 ~Eb5<>------- .... |
```

Hand over the timestamps with the song: count from the top with the intro. At a steady tempo use bars × beats × 60 / tempo; for bends read the times from `compile` (add `song.intro.dur` to loop times).

## Balance

For levels only, run `bun run render <name> --voices --no-wav`. You get the same mix levels, energy shares and solo RMS without creating or replacing an audition WAV.

Finished mixes sit around −14 to −18 dBFS RMS with no clipping. A deliberately quiet piece can sit lower.

When one instrument takes over another's note in unison, put `trans=0.06` on one of them. Dead in tune, two steady notes can cancel, and the note drops out just as it changes hands (`no-te-apagues`).

## Check it

- `bun test`: every song compiles without errors and loops; a failure names its song file.
- `bun run render <name>`: render the intro and one loop to `music/renders/<name>.wav` (gitignored), and read the levels as they arrive. Use `--seconds 20` for a short check; it repeats the loop as needed. Add `--from drop` to start at the first played `drop`, without earlier notes or reverb tails, except a note held into it; it continues in play order, and combines with `--seconds`. The WAV stops exactly there, unfinished notes and reverb included. Add `--voices` for the slower per-voice solo measurements; otherwise only the mix is rendered. Node 22+ is required; no audio device is needed.
- Check the overall peak/RMS and clipping, each pattern's RMS in play order, intro vs loop RMS, and the loudness strip (one character per bar). With `--voices`, also check each voice's peak/RMS and energy share. The solo RMS table (weighted dBFS) has one row per played pattern occurrence and one column per voice. `*` marks a partial pattern, `.` silence or a level below −120 dBFS. A resting voice may still show its reverb tail. Voice measurements are solo, roughly K-weighted and before shared compression; overall measurements are the finished mix. Shares estimate balance, not exact contributions to the compressed mix. Lower `vol=` for a voice that dominates or clips; render again. A short check labels partial patterns and may not reach the loop or may cover only part of it; `--from` skips the intro comparison when starting later. Use the default render for the full comparison.
- In the page, errors show under the score, their line numbers in red. Stop a dev server you started yourself.
- Watch the piano roll: it shows the shape of the hook, voices crowding one register, a bar left empty by mistake.

## You can't hear it

Render it and use the numbers to check levels between voices. Describe the song from the score and measurements, honestly: which sounds, rhythms and harmony are there, not that it "slaps" or "sits well in the mix". RMS isn't a listening judgment: tone, masking and musical feel still need ears.

To look at it in the page, use `agent-browser --session <your-name>`: the default session is shared with other agents. The page waits for a click on Play before it makes a sound.

The commit message is the song's title and one line of what it is, as in `git log`. Landing is in AGENTS.md.
