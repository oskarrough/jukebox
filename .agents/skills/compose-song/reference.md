# The song format

A song is a head, some voices, some parts and an `order` line. Anything after `#` is a comment.

## Head

One setting a line, before the first part.

- `title`: the song's name; the file name is its slug (`Hermannstraße um drei` → `hermannstrasse-um-drei.song`).
- `about`: one line on what it is, where it plays, what music it's after.
- `composer` (or `by`).
- `key G`, `key Dm`: the key. The page's key switch transposes from it, and loop bricks land in it. New songs start in D minor.
- `tempo 120`: beats a minute, 20 to 400.
- `beats 4`: beats to a bar, 1 to 16. `steps 4`: steps to a beat, 1 to 12. A bar is beats × steps steps (16 by default; `beats 3` `steps 2` is 6).
- `swing 0.1`: 0 to 0.75, delays every other step. Only with an even `steps`. To move just one voice, use `offset=` on its line.
- `reverb 0.3`: how loud the shared room is, 0 to 1.
- `tags nkgta wip`: any words, to find the song by in the list. The first names its folder.
- `game ekko`: which game it's for; none means NK GTA. A four-bar solo for the `demo` folder takes `game demo`, which keeps it off NK GTA's radios, with `tags demo`, or `tags demo physical` for a physical model.
- `street Sonnenallee`, `at bar cafe`: where it plays in NK GTA.

## Notes

- Each word is one step. `A4` is one step; each dash holds it one more (`A4-` two, `A4---` four). Each dot is a step of rest (`....` four). Bars are split by `|`, and every bar adds up to exactly beats × steps.
- Start the next bar with dashes to keep a note ringing: `| .... .... .... .. A4- | -- .. D5----------- |` holds A4 for four steps.
- The next part is no different: start the voice's line there with dashes (or `=` for a whole bar) and it holds the note the part before ended on, in the new part's tempo. A dot on either side ends it.

<details>
<summary>Holding notes across parts</summary>

```
part burn tempo=56
riff | [C5]!!----------- |
part day tempo=90
riff | ------ C3?-- G3?-- |
```

- A voice with no line in the next part stops at the seam.
- Marks go on as they would in one pattern: `[C5]!!- <--- …` can lean in before the seam and `>---` step back after it, and a flute's `~` stays on the same breath.
- It crosses repeats, whole parts of dashes, the join from `play` to `order` and the turn where the order starts again. Opening dashes are silent where the part before ends on a rest, as on the first time through an order with nothing before it. When no part leaves that voice holding a note, they are an error.
- It keeps its pitch: `B+5` moves the notes struck in B, not the one held into it, and a held chord doesn't follow B's chord row.
- Looping one part on the page plays it without what came before, so listen to a held note from the part that strikes it.

</details>

- `[Am7]`, `[C/E]`, `[D5]` are chords; stack notes yourself with `C4+E4+G4`.
- `~D4` slides into D4 from the voice's last note. `D4!` is louder, `D4?` softer; marks stack. On a split hold, only `flute` can change loudness with `?` or `!` (`D4- --?`). Write the notes out rather than using `x` steps. On other sounds, strike again (`D4- D4?-`).
- `q` is a half-flat, a quarter tone down. `Eq4` is the E of maqam Rast and Bayati, `Bq3` the B of Rast; `~` slides into quarter tones too.
- Alone in a bar: `%` repeats the bar before, `_` is silence, `=` holds the last note through.
- Two lines for the same voice in one part run on: the second's bars follow the first's.

## Chords

`chords | Dm9 | % | Gm9 | Bbmaj9 C6/9 |` in a part gives the chords, a bar at a time; voices play them in their own rhythm. Chords in a bar share it evenly; `-` holds the one before a share longer (`Am - - G` is Am for three beats), `.` is a share with no chord. `%` and `_` work as in notes. The last chord rings on to the part's end. A `from` part inherits the row, `chords@3 | … |` patches it, and `+5` on the order line and the key switch move it.

In the page, the chord pad writes chords into the row by tapping: the key's chords in the middle, 7, 9, sus and add9 on the side; click a chord on the tape to pick its bar.

A voice that takes notes follows the row when a bar is written in steps, like a drum lane: `pad | x--------------- |`, `bass | x... ..x. x... .... |`. `-` holds; a held chord is struck again where the row changes. `tones=` sets which of the chord's notes it plays: `chord` (the default) the whole chord, `rootless` without its root (when a bass has it), `root` the root (or the note after `/`), `top` the top note, `up` the next note up on each hit. Chords move to the nearest voicing around `center=`. Note bars and step bars mix freely, even on one line. Within one bar they can't: a bar is all steps or all notes, so a comping bar that ends in a fill writes its chord out, `| .. [Gm6/9]- .... D5 F5 A5 C6 Eb6--- |`.

Chord kinds: none (major), `m`, `5`, `6`, `m6`, `7`, `m7`, `maj7`, `mmaj7`, `9`, `m9`, `maj9`, `add9`, `madd9`, `6/9`, `m6/9`, `11`, `m11`, `13`, `m13`, `maj13`, `sus2`, `sus4`, `7sus4`, `9sus4`, `dim`, `dim7`, `m7b5`, `aug`, `7b9`, `7#9`, `maj7#11`, and `/E` after any of them for another bass note. Their 9ths, 11ths and 13ths sit above the octave, as a pianist plays them.

## Drums

Each hit or rest takes one step: `x` a hit (0.80), `X` an accent (1.05), `o` a soft hit (0.42), `.` a rest. Spaces don't count: `x... x... x... x...` is four on the floor.

For a five-step rise, write `x? x!? x x! x!!` (0.48, 0.60, 0.80, 1.00, 1.25). Put `?` for softer (×0.6) or `!` for harder (×1.25) right after `x`, `X` or `o`, before any dashes. Marks stack up to a strength of 1.35 and take no steps: `o??o?x!x` is four steps. The same marks work on a voice following the chord row: `x?---` is four steps too.

On `conga`, hit an open `x` harder and it becomes a slap: `x!` or `X`. Keep the strength at or below 0.95 for the open tone. Bongos slap on `X`; the cuíca sings high on `X` and low on `o`.

On `roof`, rain on a corrugated tin roof, `x` and `o` are single drops, left and right in turn, and anything over 0.95 (`X`, `x!`) is a bough letting go of its water: a wet backbeat. A held hit is rain for as long as it lasts, across bars too (`x--------------- | ----------------`), thinner when it's softer: `o??---` is nearly over. Rain that follows rain hands over without a gap. Give drops, boughs and rain a voice each, for their own `vol=`.

`brush` still plays in older scores (`x` taps, `x---` is one sweep), but leave it out of new songs.

Each `hat` or `ohat` voice has its own pair of cymbals. `x`, `X` and `o` strike it closed on `hat`, open on `ohat`. On either, `O` (capital O) strikes open, `c` strikes closed and `p` closes the ringing pair with just the foot. Put the foot on the same voice as the open strike: `x.oo X.o. x.o. O.p.`.

On `crash`, a soft `o` fades straight away, while the bright wash of an `X` swells after the strike. Use one voice so the next tap lands on the ringing cymbal.

On `ride`, `x X o` strike the bow (ordinary, accented, soft). `b B O` strike the bell at the same three strengths; the soft bell is a capital O. Keep both on one voice so the wash carries under the next tap. At three steps per beat, try `x.. x.o b.. x.O`.

## Voices

`voice <name> <sound> <options>` declares a voice, for example `voice lead flute vol=0.6 pan=-0.3`.

In `voice bass upright tones=root` the voice is `bass`, its sound is `upright` and it plays the chord's `root`: `tones=` never names the voice. A track is something else: what someone draws on a surface over the song. For a fade, use separate voices at different volumes.

Click <kbd>+</kbd> beside the voice or type a space to see what you can change. Drag an underlined number or click an underlined word to try another value.

<!-- Voice options -->

`oct=1` and `trans=-2` add up. `trans=-0.5` lowers the voice a quarter tone. `gate=0.5` is staccato. Without `center=`, chords sit around D4, or D2 on low instruments. Each sound has its own defaults for `att=`, `rel=` and `rev=`.

Try `voice back clap offset=14` against a kick on the beat, or `voice tick hat offset=-8` to push the hat. The gap stays the same in milliseconds through a tempo bend. An early downbeat plays just before the order comes round, even in the intro. Only at the very start of the song does it wait for zero.

Drum sounds (the Drums group) take drum lanes; every other sound takes notes.

## Parts and the order

- `part A` starts a part; its lines follow as `name | bar | bar |`. It lasts as long as its longest voice. `part A tempo=90 beats=3` changes timing for that part alone; `tempo`, `beats`, `steps` and `swing` also work as lines inside it.
- `part riff tempo=132>90` slows from 132 to 90 over the whole part. `tempo=96>112>84` reaches 112 halfway through the beats, then slows to 84. Each pair gets the same number of beats, with BPM changing evenly over them. Repeat a number to stay there: `tempo=100>100>60` slows only in the second half. Each speed must be 20 to 400. No spaces around `>`.
- `tempo 132>90` inside a part works too. In the head it sets the default bend for each part, not one bend across the song. Each repeat starts again at the first speed. To carry the last speed into the next part, start that one at the same BPM.
- `part A loose=1>0` lets everything that falls (`roof` and `drip` voices) land around its step instead of on it, and pulls it into time by the end of the part. At 1 a drop lands up to about a beat either side, and a bough comes down as separate drops. `loose=0>1` falls apart, `loose=0.5` stays half loose. Players and held rain keep time. The same score lands the same way every time, and a part built `from` a loose one is loose too. `rain-check` does both.
- `part B from A` starts as a copy of A. A voice's line in B replaces A's whole line; `lead@3 | … |` replaces bar 3 onwards, as many bars as you write, and keeps the rest. `mute hat snare` drops voices.
- `play intro` plays once. `order A A2 B*2 C+5` names the parts that go round forever: `*2` twice, `+5` or `-2` transposes. With no `play` or `loop`, every part goes round as written. A part called `intro` on the order line repeats with everything else. Games join most songs partway through the order, since a radio doesn't wait for you, so the order has to stand on its own and the intro is a treat for whoever hears the start. Older scores say `pattern`, `loop` and `part=` for `part`, `order` and `tones=`. They still play; don't write them.

## Playing the instruments

<details>
<summary>Flute: slurs, swells and flutter-tongue</summary>

On a `flute` voice, `~` notes that touch the note before them are slurred: one breath, envelope and vibrato run on while the pitch moves. Write `glide=0.01` on the voice for a slur, a trill or a turn (longer glides slide). Single notes only; a rest, a chord or a new part or repeat starts a new breath, unless dashes open it, and `gate=` shortens only the phrase's last note. A trill: `C5 ~D5 ~C5 ~D5`.

On a `flute` voice, breath marks shape a note or hold (`-`) on the same breath, including inside slurs: `<` swells (louder and brighter), `>` tapers (softer and darker), `<>` swells and fades; `:novib` plays straight tone, `:vib` widens vibrato, `:flutter` rolls a flutter-tongue without re-attacking. Split a hold to change mid-note: `G5<-------:novib --------:vib`, `C6---:flutter --------`. Marks go before or after the dashes. Hear it in [The Fourth Tumbler](?song=the-fourth-tumbler).

</details>

<details>
<summary>Trumpet: breath, vibrato and scoops</summary>

On a `trumpet` voice, `<`, `>` and `<>` are one breath's pressure: `<` swells from soft and round to full and brassy, `>` relaxes back, `<>` does both, and a split hold places them (`Eb5<--- ---- >----` is 4 + 4 + 4 steps; breath marks take no steps). One rise and one fall per note; the top of a swell is as loud as an unmarked note and brassier, the soft end about 10 dB under it. Only the blowing pressure moves, so the brightening is modest and comes with the loudness. A held note with `!` and no breath mark brightens by itself over its first half second, so give it time to ring.

- `:vib` makes the note sing: a jaw vibrato, wider than the faint one every trumpet note has, grown over about half a second. Split the hold to bring it in late: `F5!:novib------- --------:vib` is dead straight for eight steps, then sings. Leave out `:novib` and the first half keeps its usual faint vibrato. A mark covers its own word only, so repeat it on every word of a long hold, across bars too. Give the sung part half a second or more. It mixes with breath marks: `F5<-------:novib --------:vib`.

- `:scoop` slides up into a note from a bit less than a semitone below, and is on pitch about a fifth of a second after the attack: `F4!:scoop---`. It goes on the note you strike, before its dashes. On a very short note it is quicker. `~` still slides from the voice's last note, so a note takes one or the other.

- `:flutter` and slurs are for flute only.

</details>

<details>
<summary>Bass clarinet</summary>

On a `bassclarinet` voice, write concert pitch. Give the low notes time to speak: try `C2!<>----------- .. G2?-` at 80 bpm, as in `below-stairs`. `<` swells from hollow to reedy as the player blows harder and eases the lip, `>` tapers, `<>` does both on one note. Put one rise and one fall anywhere in a hold. Even a swell starts with the tongue. This models the low register, not the register key.

</details>

<details>
<summary>Saxophone</summary>

On a `sax` voice, `<`, `>` and `<>` are the breath. A note that opens with `<` (or `<>`) is not tongued: air first, then the tone slips in a quarter of a second or so late, rounder than a tongued note, and blooms a few dB, ending a touch fuller than the tongued note would (`D4<---------------`). Write it early if it has to land on a beat. `>` relaxes a tongued note back to a soft tone, and a `<` later in a hold swells without a new attack. One rise and one fall per note; the pitch stays put. An unmarked note is tongued, as always. `?` makes it darker as well as quieter, so a soft answer sounds further away. `!` opens it up: brighter, and about 4 dB louder.

</details>

<details>
<summary>Clavinet: strike and let go</summary>

On a `clavinet` voice, the string sounds only while the key is down and stops within a few hundredths of a second when it's let go, so the length you write is the note. `gate=0.4` on the voice gives the short chatter; without it, a one-step note already runs into the next. `??` is a finger brushing past, plain is firm, `!` digs in: from `??` to `!` a note gets about 13 dB louder but hardly brighter, as on the real one. Try `A2! . A2?? G2? . A2! . C3?`, a loud riff with ghosts in some of the holes and nothing in the others. Give long notes a voice of their own without `gate=`: a low key held with `!!` growls for seconds, then drops three semitones and dies as it's let go. Both are in [Hot Stove](?song=hot-stove). `~` does nothing, and there is no mute slider or tone tabs. For funk, give it a [wah](#effects).

</details>

<details>
<summary>Cello: the bow</summary>

On a `cello` voice, `<`, `>` and `<>` are one bow stroke: at the soft end the bow is slow, light and out toward the fingerboard, and through a `<` it drifts to the bridge, speeds up and digs in, so the note grows 6 to 10 dB without a new attack, a little darker at the soft end and more open at the full one (`C3<--- ---- ---- >----`, or `G2<>---------------`). One rise and one fall per note; the full end is the unmarked note.

</details>

<details>
<summary>Electric guitar: palm muting and feedback</summary>

On an `eguitar` voice, all the notes go through one small amp together, and `vol=` comes after it. `:palm` rests the hand on the strings: a thump that cleans up. Put it on every note that has it, before the dashes: `[C5]!:palm- [C5]?:palm- .. [Eb5]!---`, as in [One Beat Short](?song=one-beat-short). Pick harder (`!`) for grit more than level; a chord left ringing cleans up as it fades. `[C5]` is root, fifth and octave from the low strings, C2 at the bottom. Keep a riff on one voice: two voices are two amps.

On an `eguitar` voice, `<` leans the guitar into its amp and `>` steps back, over the dashes that follow the mark: `[C5]!!- <--- ---------------- >---`. Close to the amp the chord stops fading and one of its notes howls; stepping back, or the end of the note, stops it. It dips first and is fully up 3 to 8 seconds after the stroke, so hold it that long, and lean in within a second, or it sinks away first. `near=` on the voice picks the note, and every chord answers differently: a hard `[C5]` gives its fifth at 0.75, a slightly flat seventh at 0.65, B at 0.5, and only fades more slowly past 1. Try a few and listen, as in [Leaning In](?song=leaning-in). Without `<` or `>` nothing changes. The marks go before their dashes, and each new stretch is a word of its own.

</details>

<details>
<summary>Clean guitar: chops and scratches</summary>

On a `cleanguitar` voice, all the notes go through one clean amp. A chord on one step is a chop, cut when the step ends; dashes let it ring. `:down` and `:up` strum it with a pick from the low or the high string, and with either of them: `:mute` is a dead scratch, `:half` is half-muted, a short thud that still has the chord in it, and `:scrape` drags the pick over the strings first, on a chop, a `:half` or a `:mute`. The chord then lands 10 to 40 ms late, string by string, so keep it for accents and pick-ups. `:gate=0.4` cuts one stroke to that share of its written length, in place of the voice's `gate=`: `G3+Bb3+D4+F4!:up:gate=0.4 . G3+Bb3+D4+F4?:down:mute G3+Bb3+D4+F4:up:half`. A scratch starts as loud as a chop with the same mark and is gone much sooner, so `?` makes it a ghost. Write the chord out on three or four strings from G3 up for a skank; a chord name under a stroke is all the strings it has by the nut. `!` is mostly louder and a little brighter. `drive=2` starts to break up. There is no `:palm`, `<` or ligado: `~` slides.

</details>

<details>
<summary>Guitar: strokes, slurs and taps</summary>

On a `guitar` voice, a mark says how the right hand strikes, on the note before its dashes. `:picado` is a rest stroke with index and middle in turn, one note at a time, for runs. `:thumb` is the thumb, rounder; on a chord it sweeps down. `:down` flings the nails across the strings from the low one, `:up` comes back from the high one. Add `:mute` (`[A]:down:mute`) to lay the left hand on the strings, a dry chuck. A marked note stops where it is written to end, or when a finger comes back to its string, so write dashes for as long as it should ring. Unmarked notes play as they always did.

- Rasgueado is strokes in a row, softer first: `[A]?:up- [A]!?:down- [A]:down- [A]!:down-----`. Two steps each, about 90 ms, is a quick hand; one step each only for a flick of four fingers.

- Alzapúa is `A2!:thumb- A3+C#4!?:thumb- A3+C#4!?:up-`: bass, sweep, back.

- A chord name under a stroke is the guitar shape by the nut: `[A]` is x02220, `[E]` 022100. Write any other shape out: `Bb2+F3+Bb3+D4+E4`. `trans=2` is a capo at the second fret.

- Ligado: `~` on the notes that touch a stroke, with no stroke mark of their own, is the left hand on the string still ringing: up is a finger hammered on, down is one pulled off. `A4:picado- ~Bb4- ~A4-` strikes once and slurs two; `A4!:picado- ~Bb4 ~A4--` is a mordent. `!` and `?` are how hard the finger lands or pulls. All of it stays on one string, so each note is within five frets of the last (any distance to or from the open string); the score says when no finger can. After a chord it is the string nearest the first `~` note, and the others ring on. A rest, a new stroke or a new part ends it. A slurred note is a few dB softer than a struck one: strike where the accent goes.

- `golpe`, the tap on the top, is a drum sound on a voice of its own: `x` the nail, `o` the fingertip. [Faltan Palmas](?song=faltan-palmas) has all of it.

- `action=low` on the voice makes it a flamenco guitar: the treble dies fast, a plain stroke just touches the frets, and `!` and `!!` rattle on them, so save those for the accents. A hard single note is up to 5 dB softer than on the usual guitar, since the frets stop its swing: turn the voice up a little. The rattle carries on through ligados, and a `golpe` faintly shakes strings that are still ringing. `action=normal` is the same as leaving it out.

</details>

## Effects

- One shared room reverb. `reverb` in the head sets how loud it is; each voice's `rev=` sets how much it sends.
- Per voice: `bright=` darkens or opens the tone, `drive=` dirties `808`, `logdrum` and `drive` and turns up the `eguitar` and `cleanguitar` amps, `att=` and `rel=` shape each note, `gate=` shortens it.
- The whole mix then runs through a gentle bass lift, a slight top cut, a compressor and a limiter. Nothing to set.
- `echo=3` on a voice repeats it every 3 steps, in time with the song; `tail=` sets how much of each repeat comes back. [Hermannstraße um drei](?song=hermannstrasse-um-drei) uses it on its stab. During a tempo bend the delay changes at each new attack, not on echoes already ringing.
- `wah=0.3` on any voice, drums too, puts it through a wah pedal with the foot resting there: 0 is the heel, dark and nasal, 1 the toe, thin and bright. It comes before the voice's amp, `vol=` and echo. To move the foot, give the voice a line of its own in a part, named after it: `clav.wah | <--- >--- <>--- 0.4... |`.
  - `<` opens from heel to toe and `>` closes, over the dashes that follow. `<>` does both. Write numbers for a smaller move: `0.2<0.7---`, `>0.5-`, `<>0.6---`. A number alone goes there at once, dots leave the foot where it is.
  - In time: `<>- <>- <>- <>-`. Slowly: `| <--------------- | = | = | = |` opens over four bars, and dashes or `=` at the start of the next part carry on. Every bar adds up, as with notes; `%`, `_`, `=` and `clav.wah@3` work too. A new part leaves the foot where it was.
  - `touch=0.7` opens the pedal by how hard each note is played, and it falls back in about a third of a second: `??` barely moves it, `!!` goes all the way to 0.7. It adds to `wah=` and to the foot line, so a slow opening can still quack.
  - A wah thins the bass: the lows are 15 to 30 dB under the peak. Leave the bottom to another voice. Give it notes rich in overtones, played hard. Around E3 it talks more clearly than an octave lower, where little is left for the toe to open. If the vowel has to open late in a long note, strike again: by then a string has lost its treble.
  - Move it as far as players do: each rock in a recording goes about two octaves, heel nearly to toe (`<>0.85-` to `<>-`), in about a tenth of a second each way. `0.5` is only a third of the way up in pitch. A foot needs 0.08 s for a jump, so on steps shorter than that it never quite arrives. [Foot in Mouth](?song=foot-in-mouth) says a question and its answer on one key.
- `crush=0.6` on several voices drives them through one overdriven channel together, as on a desk with every drum on one input. A hard kick squashes the hat on top of it, and ghost notes come up in between. The number is how hard that voice goes in (1 is 24 dB), and `vol=` counts too: the louder voice wins. The channel's own level tops out, so once it's full, turning a voice up only makes it dirtier; turn the voices outside it up or down instead. `rev=` is still sent clean. Keep the deepest bass out of it, or everything wobbles with each note. `pump` works as usual. [Subsidence](?song=subsidence) has its whole kit in it, with the chord and the sub left out.
- `motor=4` on `vibes` turns the fans the way the instrument does: one shaft, so the notes of a chord swell and fade together and a note struck late joins the pulse already running. 1 to 5 is what a modern motor gives; `motor=0` switches it off and the bars ring plain, the dry sound of bebop vibes. Without `motor` each note has its own tremolo, as older songs expect. For both in one song, give it two vibes voices.
- `spot=` on `asnare` places the stick. In the centre (`spot=0`) the hit is loudest and lowest; further out it gets quieter, about 6 dB by the rim (`spot=1`), and a ring a fifth or so up comes through, as loud there as the drum's own note. The drum rings equally long wherever it is struck. Hits without a `spot` land about a third of the way out. For a backbeat in the centre and ghost notes near the edge, give the song two `asnare` voices.
- `spot=` on `atom` moves the stick from the centre to just inside the rim. The low note rings on at every position. Halfway out (`spot=0.6`) a second note about a fifth up starts to come through; by the rim (`spot=1`) it is almost as loud as the low note. See the `Atom` demo.
- `spot=` on `upright` places the plucking finger: 0 is hard by the bridge, thin, bright and about 10 dB quieter at the same pull; 0.4 is the end of the fingerboard, the jazz spot; towards 1 the finger is well up the neck and the note is round, all fundamental. It is the hand's place, so the same `spot` is a larger share of a stopped note than of an open string. Without `spot` every note is plucked a little above the fingerboard's end, as before. Raise `vol` on a voice played by the bridge if it has to sit level with the others.
- `pump=0.6` on pads, chords or bass makes the mix breathe with the kick, as in house; the song needs a voice that plays `kick`. `0.3` is a nudge, `0.6` is house, `1` cuts the voice on every hit.

## Placing it in a game

`game ekko` in the head says which game a song is for; a song without one is NK GTA's, and NK GTA skips songs for other games. In NK GTA, `street Sonnenallee` in the head makes the song the song of that street: Spätis, bars, windows and cars there usually play one of its songs. `at doener cafe` does the same for kinds of place: `spaeti`, `bar`, `doener`, `imbiss`, `cafe`, and `feld` for a wide open field like Tempelhof. `at autoradio` puts the song on your own car radio: it always runs once you sit in a car, and plays its songs one after another. Konvoi belongs to the wedding convoy alone and plays nowhere else. `at` takes any words; kinds the game doesn't know yet, like `markt` for a market, wait harmlessly until it does.

## What it can't do yet

- `loose` covers the whole part and every `roof` and `drip` voice in it. One voice can't come loose alone, and a player can't.
- `pump=` only follows a `kick` voice. With `akick`, nothing ducks.
- One voice holds one note or chord at a time, so a chord can't ring under a riff on the same voice, in one part or across two. Give the riff a second voice with the same sound; on `eguitar` and `cleanguitar` that is a second amp.
- Dashes hold notes, not drums: a `roof` shower or a `brush` sweep starts again in the next part. A guitar's `~` can't slur from a note held over a seam; strike it.
- Notes on physical instruments last 14.8 seconds at most, however long they are held.
- A howl belongs to its chord: notes struck over it don't hear it, and it stops when the chord does. To let it ring on, open the next part with dashes. For another `near=`, use another voice, which is another amp.
- `vol=`, `pan=` and every other voice option but `wah=` hold for the whole song. For a fade or a move across the room, use several voices with the same sound at different `vol=` and `pan=`. `?` and `!` change how hard a note is played, so its tone may change too.
- The only filter that moves is the wah. A plain low-pass that opens and keeps the bass isn't there.
- `spot=` belongs to the voice, not the note. Each stick or finger position needs its own voice.
- `:palm` and the guitar's strokes don't go on `x` steps. Write it out as notes or chords.
- A guitar hand knows only its own voice: a bass note on one voice doesn't stop a string on another. `~` on a note with its own stroke does nothing.
- A loud mix is squeezed by the player's compressor, and soft and hard strokes come out alike. For a voice that lives on touch, turn every voice down by the same factor until the difference comes back, as `one-beat-short` does.
- Only the flute and a guitar under a stroke slur. On other sounds `~` slides the pitch but starts a new note.
