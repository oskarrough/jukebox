# Shared music model

The jukebox lets you play over a song on Surface and write it on Score. Press Loopjam to play one part with friends. Send them the link it copies. For an empty table, press ⋯ and choose New room.

The program explains itself, after Emacs and Bret Victor: ask any part of the running program what it is, change it from inside, and hear and see at once what that does. No separate manual.

## Working words

Song, score, loop, loopjam and table, and where they're heading, are in [loopjam.md](loopjam.md).

- **Player**: a human or robot who makes gestures.
- **Gesture**: one action on a playing surface.
- **Playing surface**: a keyboard, Swarm, Steps, Drums or Strum. It includes the rules, such as turning wire crossings into notes.
- **Instrument**: surface + sound.
- **Interpretation**: how an instrument reads a gesture. The surface holds the drawing; the sound decides how it's read. Part of the instrument, never a third picker.
- **Sound**: what you hear, such as the Blood vibraphone.
- **Voice**: what one sound plays, typed in the score and named on a `voice` line.
- **Track**: what one instrument plays, drawn on a surface. It's editable, whoever plays it.
- **Part**: one section of a song, like A or B, with its own bars for any of the voices.
- **Order**: the order the parts go round in.
- **Arrangement**: the intro, the order and its repeats.
- **Clock**: shared musical time.
- **Mix**: levels, pan, effects and placement.

A track keeps whatever is needed to reproduce it. For Swarm that's wires, fly paths and seed; for Steps, each step's pitch, length, loudness and fog, plus the swing. For Strum, where each swipe landed, which strings it crossed and how hard. For Drums it's the sound of each row and the position and loudness of each hit. Keeping the drawing isn't the same as recording the resulting notes.

A voice isn't a sound: two voices can share one. In `src/synth.js`, as in other synths, it can also mean one sounding note of a chord.

### On the faceplate

- **Faceplate**: the strip of keys above the drawing.
- **Songs**: pick a song to open its score and drawings in the current view. Back retraces your song choices, not your edits or view changes. Press + for a new song. Discarding a browser draft removes its drawings too; Undo brings both back.
- **Instrument controls**: what shapes the next note, such as swing, octave, breath or strings. Only what the surface and sound in use answer to.
- **Surface**: where you play.
- **Track keys**: 1 and 2 to start; + adds another, up to four. The surface and sound pickers belong to the one you hold. Press its number again for level, mute and Keep last loop.
- **Robots**: hand your motif to a robot at an empty seat, or send one away.
- **Surface picker**: how you play, such as Steps or Strum.
- **Sound picker**: what you hear. A filled diamond marks a physical model, a hollow circle a synth. The `demo` folder uses the same marks for its four-bar solos.
- **Table**: your tracks as rings in a circle, over the song you’re in, from the table key beside the piano roll’s.
- **Transport**: play or stop, volume and which bar you're on.
- **Listen**: the headphones beside volume. Pick a place, such as My car. Press the lit key again to hear the original. A song link includes your listening settings; the score doesn't.

## Today

The Guide and the editor's hints use the words above. In a score, `voice bass upright tones=root` is the voice `bass`, with the sound `upright` and only the chord’s root.

### Surface and Score

`/` reopens the last song and view, stopped. On your first visit, or when you press + in Songs, Surface opens with four bars of chords for your drawing to follow and no backing notes. Even an older draft with only a title, key and tempo plays: the strings follow the home chord for four bars until you write a part. Saving that draft adds the four silent bars to the file. Press Songs for the list or the staggered bars for the piano roll. Switch to Score to edit the song while it plays. Saving writes the score, not the drawing.

A song link opens on Score unless it asks for Surface. `/jukebox` opens Midnight Octet in Score. Both views share the clock and mix. Unsaved score edits are heard too. Muting a track in one view mutes it in the other; the faders in Mix don’t write to the score.

Draw over the whole song or loop one part. A drawing lasts four bars. It needs a `key`, four steps per beat and a part whose length is a multiple of four bars. A whole song needs a loop, one meter and no section transpositions. The intro and loop must each fit a whole number of drawings. Drawings follow tempo bends (`part riff tempo=132>90`); songs with only abrupt tempo changes still play alone. Otherwise the song plays alone and Surface says why. Drawings stay with the song you drew them on. To play together in a loopjam, choose a part with a steady tempo.

Every surface plays in 4/4. In 3/4, play Steps, Drums, Bass or Swarm over Nocturne in G Minor. Strum also plays in 3/4 if the score has a chord row. Steps repeats every twelve sixteenths. The flies take four bars to come round, crossing wires between steps. Other surfaces sit out until you return to 4/4.

### The table

Press the table key on Surface to see your tracks as rings round one table, on the song’s clock. The hand goes round once every four bars, the length of a drawing, so in 3/4 a turn is four bars of three. Steps repeats its one bar four times round. The music carries on as you go between the table, the roll and Score, and it’s one drawing wherever you draw it.

- Press a ring to take that track and draw on it. The faceplate follows: pick its surface and sound there.
- Press the badge of the track you hold to open its sheet. Press the small table or Escape to go back.
- Press an empty badge to add a track.
- The broom clears the ring you hold. The square opens the mixer: drag up or down for level, tap a dot to mute.

In a loopjam each player takes one ring. Playing alone, you can draw on every ring.

When you play over a song, it sets the chords. Strum’s wood, damper and wheel are only on the flat sheet. The table key is hidden on a phone.

### Robots

Draw something, press the robot key and ask a robot to an empty seat. It works alone, with friends and in the open room, and none turn up by themselves.

It learns four bars of what you hold, from any surface but Scribble, and plays them on an instrument of its own: a low one under a high motif, a high one over a low motif, hand drums for a beat. Of a chord it takes the top note. Over eight times round it plays your motif, thins it, lifts it (a beat comes in late instead), answers in the second half, plays it as it was, comes in late, plays only the opening, then answers again.

It sits under you in level and never plays more notes than you gave it. If your motif is shorter than four bars, it leaves every other time round to you.

- Press Give it this to hand it a new motif. It doesn’t follow what you draw after that.
- Sit down in its seat and what it’s playing becomes yours. A newcomer gets a seat without a robot if there is one.
- Send away empties the seat. Anyone in the room can do it.
- When everyone has left, the robot and its motif stay for whoever comes next.

### Instruments

Open Tools → Instruments to browse the surfaces and sounds. Pair any surface with any [sound in the catalog](../src/instruments.js), in either order. The controls for each sit beside its picker. In the sound picker, press Find and preview sounds to listen without choosing or filter by family or Physical. The tag beside Sound opens Named instruments. Name saves the pairing and its settings, not the drawing. Hold a name to hear it on a drawing on the same surface, or press Use to put it on the track.

In Songs, the `demo` folder has solos for every physical instrument and a selection of synth sounds. The hi-hat has two sound names (`hat` and `ohat`) but one solo: [Hat](../music/hat.song) opens and closes the same pair on one track.

- Swarm: a fly crossing a wire plays a note. Higher wires give higher pitches. Range spreads them out and Length sets how long they ring. Seed changes the flight paths without moving the wires. Trails shows or hides the paths.
- Steps: draw one bar of twelve steps in 3/4 or sixteen in 4/4. Each meter keeps its own drawing, with the same sound and swing. Hold for loudness, pull the knob for length. Fog makes a step play less often.
- Strum: swipe six strings. Each meter keeps its own four bars of swipes. The strings follow the backing chord, even if it changes mid-bar. No chord means silence, even with an unpitched sound. The guitar has six live strings: swipe one that’s still ringing and you pluck that same string again. Roll the mouse wheel over them for a rasgueado: each notch flings off a finger, little finger first, and rolling back is the index on its way up. Two fingers on a trackpad drag the nails as slowly as you like, and on a touchscreen every finger after the first is a nail of its own. Hold still between two strings, put two fingers down or hold the right mouse button, and all six stop until you let go; strum or roll under the right button for a dry chuck. A string you press rings for as long as you hold it. Knock on the wood below: fingertip near the strings, nail further down, and drag up from it to knock and strum in one stroke. Touch the blue strip to damp all six, lightly on the left or firmly on the right, or hold D. All of that is live, not drawn, so Keep can’t copy it. String length lets all six out until each pluck comes back as an echo, and reels them in while they ring. The marks put the lowest string’s echo on ¼, ½, ¾ or a whole beat; the others keep the chord’s ratios, so a fifth comes round three times for its two. Move freely in between. Strings that are out follow the chord changes, so they always come home in the chord that’s playing. The length is live too: it isn’t drawn or saved, and Keep can’t copy it yet.
- Drums: draw four bars, 48 steps in 3/4 or 64 in 4/4. Each meter keeps its own hits, with the same kit. Tap or drag to paint hits, higher in the row for louder. Shift-drag to erase. Each row has its own sound. Pitched sounds play the root, fifth and octave from bottom to top. Put cello on all three rows in D minor and a simultaneous hit plays D3, A3 and D4.
- Bass: draw a riff, then pull the knot to stretch it or squeeze it. Each meter keeps its own riff and knot. Drawing again snaps the notes to the nearest sixteenth.
- Bell: drag up to drop a marble from higher. Each bounce sounds a little softer.
- Orbits: place planets that play at twelve o’clock. Drag outward to grow one and lower its pitch.
- Tide: draw a wave. Each thread it crosses plays a note of the backing chord.
- Gears: tap a dot to add a pulse. Turn a gear to shift the rhythm, drag in or out to change the number of pulses.
- Embers: tap or drag to throw sparks. A live spark returns at the same point every four bars. Life is how many times it returns; zero is forever. Each spark is a sweep of ink that fans out as it returns and fades as it dies, with a ring that unwinds until the next pop. Flick up to revive fading sparks. Crackle sets the fire around your sound: at zero the pops, hiss and gusts go silent and your sound still plays.
- Contour: draw one line that each sound reads its own way. The line itself doesn't change between sounds, and the drawing shows which moments will sound.
  - Flute: one breath, until a gap in the line.
  - Piano and other pitched sounds: a strike on each new pitch.
  - Kick and other unpitched sounds: a hit where a stroke starts and wherever the line bottoms out and turns up.
- Drift: drop up to five stones. Drag sideways for pitch, up for a brighter sound. Tap a stone to lift it.
  - Held sounds: each stone is one note that swells and fades, and bends as you drag it.
  - Struck sounds: one note per stone every four bars, at the crest of its ripple, harder the higher it lies.
  - Unpitched sounds: across is when the hit falls in the four bars, up is how hard.
- Bloom: draw how far the backing chord opens. Rising through the lines adds a seventh, a ninth and a high fifth. Gaps are silent.
  - Held sounds: the chord sustains, gets louder and brighter as you rise, and bends into the next one.
  - Struck sounds: the chord is struck where a line starts and where the chord changes; after that, only the notes a rise adds.
  - Unpitched sounds: one hit at each of those moments.
- Sweep: hold and move to play a filter. Up opens it, right adds resonance. While the song plays, your moves are recorded and come round again.
  - Held sounds: the backing chord sustains under the filter. Pump dips it on every beat.
  - Struck sounds: the chord is struck again on every beat, through the same filter.
  - Unpitched sounds: one hit on every beat, through the same filter.
- Scribble: draw through a single note or hit of your sound. Left to right is where in it you are, from attack to tail; higher plays it faster and higher. It comes back in short grains, in the order you drew them, once every four bars. A quick stroke makes shorter grains, a slow one longer. Every sound is cut up the same way, so even a hat changes pitch.

Held sounds, like strings or choir, sustain on Drift, Bloom and Sweep; every other pitched sound plays separate notes, so a cello or sax there won’t hold until you lift it. Bloom needs a backing chord, and so does Sweep unless its sound is unpitched.

Swarm and Steps start on vibraphone, Strum on guitar, Bass on synbass, Bell on glockenspiel, Orbits on marimba, Tide on Rhodes, Embers on celesta, Contour on flute, Drift and Bloom on strings, Sweep on saw and Scribble on piano. Drums and Gears share a kit: kick, snare and hat. Once you choose a sound it follows you between surfaces. On Drums and Gears it goes to the selected row or gear only. Selecting another row picks up that row’s sound. Except on Scribble, unpitched sounds keep the timing and loudness of each strike but ignore pitch and length: strum a kick and each string triggers one hit, in swipe order.

### Shaping a sound

The controls beside the sound picker affect the next note. Each track remembers them for each sound. Name the instrument to carry them to another track. Normal gives you the original sound.

- Bow on cello and Breath on sax, bass clarinet, trumpet and flute shape a single stroke or breath. Try swell on a long note.
- Pluck on upright moves the finger from the bridge towards the neck. Strings on guitar switches between nylon, steel and flamenco: nylon set low, dry, and buzzing on the frets when you dig in. On Strum, a knock on its wood also shakes the strings.
- Motor on vibes turns the tremolo off, slows it to two pulses a second or speeds it up to eight.
- Tone on piano changes the brightness. Pickup on Rhodes moves the tine closer to the pickup axis for more bite.
- Strike on asnare and atom moves the stick from the centre of the head towards the rim. Pedal on akick changes the force of the hits you drew.
- Hi-hat lets you strike the pair closed or open, or stop the ring with the foot alone.

### Drawings and takes

A named song starts with one drawing track and an empty drawing for each surface. Draw, or open Tools and press Try an example. Switching surfaces changes which drawing that track plays and keeps the others for later.

To play two tracks together, draw a beat on Drums, press + above the drawing and draw on Steps. The new track starts silent. Pick either track to edit it while both play. Each has its own drawings, instrument, row sounds, mute and level.

The roll shows your take in both views. Pitched notes sit at their pitches, even from Drums. Hits have lanes below, by row on Drums and Gears and by sound elsewhere. Held notes on Drift, Bloom and Sweep sound but aren’t in the take. Click a note or hit to return to its track and see what played it. Under the drawing, press the bar number to choose a song or part, Notes to read the track by bar, or Mix for levels. Press Inspect, then a control or a mark to look inside without changing it. Escape cancels or closes the details.

Each Play starts a new take. Loop notes stay until the music comes round again; intro notes stay for the take. The drawing plays, not the take. A loopjam shares its own drawings, not your solo drawing or take.

To hold on to what you heard, open Notes under the drawing and press Keep last loop. It keeps one loop per track for each song or part, whatever you draw next, until you discard it or close the tab. A kept loop can’t include local clips.

- It holds only what you heard from that track in the loop: no intro, no muted notes, and gaps if you press before the loop has come round. Embers’ crackle isn’t in it, and a line Contour plays on flute can be kept only whole: pressed part way through a breath, Keep waits for its last note, and a line across the start of the loop can’t be kept. Scribble’s grains and Sweep’s moving filter can’t be kept, nor can notes held on Drift and Bloom, which aren’t in the take.
- Hear kept loop plays it in place of that track’s drawing while the song plays, or alone when it’s stopped.
- Edit as new song opens it in Score as a song of its own, without the backing; the song you’re in doesn’t change, unsaved edits included. The copy starts with no drawings of its own. Back to, in Notes, returns you to the song with your drawings and Backing as they were. A score rounds lengths and loudness, so Notes lists what differs. When a score can’t hold the loop, as with Strum’s guitar or notes off the grid, it says why instead.

Each song keeps its tracks in this browser, even empty ones. The drawings, sounds, settings, mute and level come back when you switch songs, reload or open the same song in another tab. With two tabs open, the last edit wins. The take, Backing switch and the mix of the score’s own voices don’t survive a reload.

Kept loops and the way back from an editable copy survive a reload in the same tab. A loop kept over one part is linked in Notes, since a reload opens the whole song. If the browser has no room for a kept loop, Notes says it lasts only until you reload; the ones already saved stay.

On a pitched surface, open the sound picker and press Choose clip, or drop audio on the track (up to five seconds and 2 MB). Steps plays the clip at the pitch and length you draw. On Scribble, draw across its waveform to play tiny pieces in stroke order. The clip stays on its track when you switch songs. It never leaves the page and is gone after a reload.

A link such as `/play/contour/flute` shows on the track you hold and isn’t kept until you change something there. Leave it untouched and Back returns what that track had, a dropped clip included.

## Unfinished

Musical moments a player can't have yet, most wanted first. Placeholders so nothing is forgotten; none appears as a control before it works.

- [ ] Tell a drawing, a captured take and a named instrument apart, and keep each: a take you can edit and put in the score, an instrument you can name and reuse. Today a kept loop lasts as long as the tab, and its copy is a separate song.
- [ ] Give the other rhythm drawings the song’s meter.
- [ ] Shape a note from the surface while it rings (swell, taper, vibrato, flutter). Today those marks are written in Score only.
- [ ] Record everyday sounds and play them as a sound. An idea only.

Ekko Sound stays as it is.
