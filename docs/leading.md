# Leading music work

For whoever turns someone's wishes into songs and better sounds by handing work to others. Writing a song yourself: the [compose-song skill](../.agents/skills/compose-song/SKILL.md). Changing a sound: [sounds.md](sounds.md).

## What good means here

- One unforgettable idea first. Twenty seconds worth hearing again beat a minute of filler, so there is no minimum length.
- New pieces use the physical instruments (`bun scripts/physical-sounds.js`) and leave out `brush`, which has never sounded like a brush.
- When a song feels chaotic or harsh, take away before you add or turn anything down. Mango Express settled when each chorus lost a bell and its ghost notes, and the horns and marimba took turns with the tune. Sea of Tranquility stopped being shrill when its climax grew downwards and only one instrument carried the tune, instead of three doubling up on high notes.
- Playing the whole band all the time hides the sounds. Exposed parts show what's good and what still needs work.

Learn from these songs, and don't change them unless asked:

| Song                 | Listen for                                                    |
| -------------------- | ------------------------------------------------------------- |
| `glass-ticket`       | mood, melody, a story with a beginning and an end             |
| `pocket-terminal`    | swing; mallets, bass and drums                                |
| `night-ferry`        | dub echoes played by musicians, with the sounds left bare     |
| `six-in-the-bath`    | tenor over conga; a phrase left one note short for the player |
| `the-fourth-tumbler` | flute gestures set side by side                               |
| `one-beat-short`     | palm mutes and one ringing chord through the amp              |

The cello's bow, conga, guitar, electric guitar with its amp, upright, marimba and tenor are approved too. Change one only when asked, and compare it with the approved version.

## Briefs

A few lines: the outcome, why it matters, what must not change, and what to hand back. Leave the method to the worker.

- A song brief says what size it's after, from a 4-second loop to a 3-minute epic. If nobody said, start small and extend only when the music earns it.
- Name the feeling, the place or the meeting of styles, not the notes. Pass on the person's own words; a paraphrase loses the useful part.
- Ask back for a link, the second to listen at, one question for the listener, and what the composer couldn't express.
- Give each new task a fresh agent. It stumbles over what the docs leave out, which an old hand no longer notices. Go back to the same agent only for corrections to its own work.

## Several at once

- One agent at a time changes sounds. They all rebuild the same `src/dsp-wasm.js`, and two changes in one listening test can't be told apart.
- Anyone experimenting works in a private copy made from a commit, not from a checkout others are editing: `git archive <commit> | tar x -C <empty folder>`. Blood needs its own store there, as in [sounds.md](sounds.md#private-builds).
- In the shared checkout, give each agent its own files and let it commit only those.

## Rounds

1. Have one or two songs written, not six. Parallel composers can't learn from each other.
2. Ask each composer what they wanted to play and couldn't.
3. Fix one real limit, preferably one that two composers met. The known ones are at the end of the [format reference](../.agents/skills/compose-song/reference.md#what-it-cant-do-yet).
4. Give the fix to fresh composers on new songs, and see whether they find it and use it without being told.

## Asking for a verdict

A person decides by ear. An agent can't hear, and good numbers only show that nothing is broken, so never report a sound or song as good on measurements alone. Say what was measured and that nobody has listened yet.

Ask for one thing at a time: one song link or one level-matched WAV, the second to listen at, one question, and what you'd pick. "At 0:09.7, does the conga choose to wait, or miss its cue?" can be answered; "what do you think?" can't. If it's a tie, keep what's there.

## Call the band

When someone asks for it, or a song, a sound or part of the instrument is losing its way, stop and look at it through contrasting eyes. The `arbe-call-the-band` skill does this. Without it: take one concrete decision, imagine three or four musicians and designers who would disagree about it (say Prince on whether it feels good to play, Brian Eno on leaving it alone, Bret Victor on what's still invisible), then make your own call and end with one thing to protect, one to cut and one small thing to try.

A brief can ask for it. Keep it occasional; it isn't a step in every job, and it doesn't approve any change by itself.
