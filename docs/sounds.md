# Improving a sound

For adding an instrument or making one more playable or believable. Which ones are furthest from recordings, and the likely causes, is in [sound-gaps.md](sound-gaps.md); the electric guitars' amps are in [guitar-amp.md](guitar-amp.md).

## Where a sound lives

- Give a new instrument its name, group and one line on how it sounds in `src/instruments.js`, which the score, the Guide, the instrument picker and the song reference read. Keep the line under 50 characters: it ends the picker's tooltip. Web Audio voices live in `src/synth.js`.
- Define voice options in `VOICE_OPTIONS` in `src/instruments.js`: the reader, score controls and guide all use it. Check the tone controls beside each sound against what it actually plays: old scores can set some options the sound ignores, so parsing alone can’t tell you which ones to offer.
- Physical instruments live in `dsp/` in [Blood](https://github.com/anomalyco/blood) (install from that repo; needs `clang` 16+ and `wasm-ld`). Read Blood's agent skill first: the copy matching the installed compiler is `$(dirname "$(readlink -f ~/.blood/bin/blood)")/share/skill/SKILL.md`, with `references/` beside it; upstream it is [skills/blood/SKILL.md](https://github.com/anomalyco/blood/blob/dev/skills/blood/SKILL.md).
- Verify with `cd dsp && PATH="$HOME/.blood/bin:$PATH" sh -c 'blood test && blood check && blood lint'` (the installer doesn't put `blood` on `PATH`), then run `bun run build:dsp`. All instruments share `src/dsp.wasm`, so combine changes to the physics before building it once.
- For a physical voice, follow `dsp/trumpet.blood` (model, tests and export) and `src/trumpet.js` (mix, cache key, tail and render). That keeps tuning changes out of the shared files. Move existing voices to this layout only when you're working on them anyway. Add the voice to `PHYSICAL` in `src/dsp.js` and its mix and `physicalVoice` to `INST` in `src/synth.js`. Drums use `PHYSICAL_DRUMS` and `DRUM`.
- Blood 0.0.26 keeps every `@export("dsp_*")` by itself. Don't add a wrapper or a call in `dsp/exports.blood`. A plain function can't call an export (`service_wiring`); only `dsp_root`, a test or `main` can. If changing an existing signature, check for an old call in `dsp_root`.
- Keep WASM loading lazy in `src/dsp.js`, so non-physical songs pay nothing at startup. Refresh `Float32Array(e.memory.buffer, ...)` after every WASM call. Check pitch across the register in `blood test`, and [level key by key](#check-every-key): a resonance fed into a string can make one key 8 dB louder than its neighbour while every other test passes.

### Private builds

In a private copy, give Blood its own store, or it shares one with every other checkout. The folder must be outside any checkout, or Blood refuses it (`cache_inside_checkout`):

```sh
export BLOOD_DB="$(mktemp -d)"
```

`blood` and `bun run build:dsp` both use it. Delete it when you're done.

### Many hits, one body

The `roof` is linear: drops rendered one at a time and added sound exactly like drops on one ringing roof. So `dsp/roof.blood` renders a single drop, and `src/roof.js` adds a few dozen of those into boughs and showers, a slice at a time while the music plays. That is far cheaper than running the whole roof live, but it only works while nothing in the body depends on how hard it is already ringing: a snare's wires or a crash don't qualify.

## Choosing the change

- Ask what the player can change while the note rings, and what physical cause changes the tone, not just the gain: breath brightens a flute as it swells, and a flutter is one breath, not repeated attacks. Where the instrument has one continuous excitation, let the gesture evolve through it.
- Base a model on the acoustics literature, not on taste. Have Sonnet agents search for primary sources and read the whole paper or PDF, then cite the measurement or figure the model rests on. Say in the Blood source which numbers are measured and which were tuned or assumed.
- When a tone is wrong, check the model's parts against the real object's sizes before adding a filter. The trumpet's dull low notes came from a bell too simple and a missing mouthpiece; with both built to size, the filters that had been covering for them could go.
- Turn one measured relationship at a time into a Blood → WASM control with a `blood test`, playable from a score or a surface. A loopjam shares the player's gestures, never rendered sound, so a control has to be something a gesture can carry.
- Old scores sound the same unless they opt in. When a better sound replaces the old one instead, rebalance the songs, as below.

### Compare a note with a recording

```sh
bun run compare-sound clavinet --recording F#5 note.wav
bun run compare-sound clavinet --recording F#5 keyboard.mp3 --from 49.75 --velocity 0.8
```

Use concert pitch and a single held note. Start just before the strike (`--from` in seconds). The command reads the first channel, looks for the first sample at 3% of the next two seconds’ peak and prints the time it found. Check that time: a stray click can start the clock. Give it at least 250 ms of note, ideally a second. Keep recordings outside the repo.

Read the last column as synth minus recording. Both start at their own attack, so microphone gain and leading silence don't decide the result.

- Pitch and harmonics use 50–250 ms. Cents are relative to the named note. H1 is the fundamental; each peak is in dB relative to the strongest of the first twelve. Use a steady tone with a clear fundamental: this looks near the expected frequencies, not for missing fundamentals or unrelated bell modes.
- RMS shows how the level changes against that same window, not absolute loudness. Edge compares 2–8 kHz with 20 Hz–2 kHz.
- Knock compares energy below the note (40 Hz to 0.7 times its frequency) with energy around it (0.8 to 1.2 times). A positive difference at the start and a negative one at 100 ms suggest a knock that dies too fast. Rumble counts too. Below 200 Hz the bands are too close to separate in 40 ms, so use Edge and RMS instead.

### Check every key

```sh
bun run compare-sound clavinet --keys F1 E6
bun run compare-sound sax --keys Ab2 E5 --velocity 0.25
```

Give the lowest and highest notes. Each gets one dry strike offline, at velocity 0.8 unless you set it. Try soft and hard too.

- Time to speak is when the tone arrives, not the first breath or scrape. A short window must reach half the whole note’s RMS and repeat near the expected period for 10 ms. `late` means after the first 120 ms; `never` means no such tone in 1.1 s, even if there’s noise. Use this on blown or bowed notes, not to judge bells or check tuning. A slow swell can be deliberate.
- The level check names silent keys and neighbours at least 4 dB apart, first over the attack and then while held. A jump only at the attack can be a late start; check that before turning a key up. These are leads, not test failures.

### Generated sounds

Use real recordings as targets. Asked for 110 Hz, all six ElevenLabs guitar plucks peaked near 220 Hz, and none of three low vibraphone strikes had the recorded bar’s high metallic knock. A hummed voice in a mix is a more promising use.

ElevenLabs terms checked 30 December 2026:

- [Use policy §12](https://elevenlabs.io/use-policy): listening for ideas appears fine for a noncompeting physical synth. Don’t use output to develop AI models or competing products.
- [Sound Effects, Exhibit 4 §2](https://elevenlabs.io/creative-terms): publish in a mix, never as isolated clips or samples. Commercial use needs a plan that permits it.
- [Music, §4 and Exhibit A](https://elevenlabs.io/music-terms): streaming distribution needs Creator or higher. Standard plans don’t clear music output for Studio Games.

### Papers

- For multiple copies of a paper, fetch in parallel with a short timeout (`curl -fsSL --max-time 8`). Use the first valid PDF of the right paper; cancel the other downloads and don't retry a stalled copy.
- If a publisher's PDF is blocked or stalls, try `https://web.archive.org/web/2019id_/<pdf address>`. Look for the authors' own page too: the Clavinet's had recordings to measure and a patch whose tables gave the sizes the papers leave out.
- When a note's end changes, compare its peak after release with its peak while held, at the softest strength too. A click at key-up hides from averages, and shows first on ghost notes.
- Check a sample set before trusting it: compare the harmonics of neighbouring keys and strengths. Identical ones are the same recording, repitched or turned down. Choose the notes to keep aside before tuning to any.
- Zenodo answers range requests, so read a big zip's index over HTTP and fetch only the recordings you need, not the gigabyte. Many sets forbid derivatives: measure those, and copy nothing into the repo.
- If `pdftotext` is missing, check `~/.bun/install/cache/unpdf@3.*/dist/index.mjs` before installing anything. In Node, import `extractText` from that absolute path; `(await extractText(new Uint8Array(readFileSync(file)))).text` gives one string per PDF page, starting at index 0.

## A clip from one idea

For a loose idea ("what if the bars were glass?") that should become ten seconds worth hearing, not a new instrument. Nothing here touches the shared build, the live instruments or a song.

1. `bun run clip <name>` makes a private copy of the last commit in `~/.cache/jukebox-clips/<name>` and prints where. It already plays.
2. Write the phrase and the parts in its `clip.js`; the comments there explain the four helpers. A phrase is [score text](../.agents/skills/compose-song/reference.md), for our instruments and your own model alike.
3. If the idea needs something the score can't change, edit the copy's `dsp/`. Read only the model you need. Copy its function into a new `.blood` file, turn the inner number into a parameter, and put an `@export("dsp_…")` beside it. Slices and numbers go in and out, and nothing else needs to list it. For a property that moves while the sound rings, keep the model in a handle, as `dsp_conga_*` does in `exports.blood`, and pass the property with each block.
4. `bun run clip <name>` again first checks every score in `clip.js` and lists all its mistakes with their fixes, then builds what changed, renders the parts side by side, writes `music/renders/<name>.wav`, prints levels at your timestamps and checks that the link plays this take. Try a slow model on a short `seconds` first. If a model has several pieces (a case, a lid, keys), give each its own `mut` slice and `add` it by name: the levels then show which one is too loud, and `add`'s gain balances it without a rebuild.

What makes it worth hearing:

- Music first: one phrase with a groove that someone would play anyway, at most one or two instruments under it, and the surprise at a moment the phrase sets up. For a comparison, repeat the same phrase exactly.
- Change the physical cause (length, tension, density, damping) and let pitch, tone and loudness follow. First check that the model has that cause: `asnare`'s wires are fitted noise bands, so there was no tension to turn. If it's missing, model it; don't imitate the result with an EQ, a crossfade or a volume curve.
- A clip skips the player's compressor; a song doesn't. To turn an approved clip into a song that sounds the same, scale every `vol=` by one factor until the render matches the clip, and accept that it's quieter.
- The first render is roughly balanced: whatever a part adds that didn't come from `song()` is lifted until its loudest moment matches our instruments, and a gain of 0.5 in `add` then means what `vol=0.5` does. The mix from there is yours, by gain. If parts are versions of one thing to compare, list them in `together` so they share one lift.
- One gain for the whole clip, which the command applies. Leave the differences between sections alone: they are part of the answer.
- Say which numbers are measured, derived or assumed, what you retuned, and that nobody has listened yet. End with the WAV and its timestamps as text: show the WAV in the answer with `![](path.wav)` if the chat can play it, else give the link.

Blood wants a type on a float that starts a sum: `let x: f64 = 0.0`.

## Working in small steps

- Run one short thing at a time, with a time limit, and say what you found before starting the next. A long batch, such as rendering every song in one command, shows nothing until it ends, so nobody can tell slow from stuck or steer you.
- Start background jobs in the same shell and save `$!` to `wait` for or `kill` that PID. Never loop on `pgrep -f` or stop with `pkill -f`: the command can match its own shell.

## Songs that already use it

A changed sound shifts the balance of every song that uses it, and not evenly. When the acoustic snare was replaced, quiet rim hits came up while centre backbeats went down, by up to 7 dB between them in one song.

1. `bun run compare-sound asnare` compares HEAD to this checkout before committing; add a base revision after the sound to go further back. It renders only matching solo voices, intro and one loop, one pair at a time. It holds the room and noise constant, compares both channels sample for sample and prints RMS/peak dBFS. Added or removed parts have no pair. Use only trusted revisions: it runs their code.
2. For a changed balance, `bun run render <name> --voices --no-wav` gives the mix and levels by part. Averages hide single hits: add `--events snare` to compare soft hits and backbeats on a voice named `snare`. If shared code changed, spot-check a few other songs. Never render the whole library: it takes over half an hour and `bun test` already reads every score.
3. Restore the old balance with that track's `vol=`: first the gap between its quiet and loud parts, then its level against the band. Leave notes, positions and other tracks alone, and leave shifts under about 2 dB.
4. Check that nothing clips. Check `tests/surface-sounds.test.js` too.

## Proving it

A person decides by ear; how to ask is in [leading.md](leading.md#asking-for-a-verdict). Make a short comparison WAV early: the same exposed phrase on old and new, contrasting two gestures. Send the WAV with timestamps, what you measured and what still misses the target. The worked example is in the [compose-song skill](../.agents/skills/compose-song/SKILL.md).

- Blind A/B: import `compare` from `scripts/compare.js` in Node. `compare(freshDirectory, { solo: { old, new: take }, groove: { old, new: take, backing } })` takes arrays of 44.1 kHz channels, matched in length within each clip. It matches K-weighted power (not perceived loudness) before adding the same backing, then applies one gain across the WAVs. A starts at 0; the return value gives B's start in seconds per clip. Share the WAVs only: `order` holds the same random A/B key for all of them. An existing directory is refused.
- In `node-web-audio-api` offline tests, copy rendered samples before reading them: `buffer.getChannelData(0).slice()` or `buffer.copyFromChannel(samples, 0)`. Iterating the borrowed view can give garbage peaks or segfault.
