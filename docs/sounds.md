# Improving a sound

For adding an instrument or making one more playable or believable. Which ones are furthest from recordings, and the likely causes, is in [sound-gaps.md](sound-gaps.md); research for an amp is in [guitar-amp.md](guitar-amp.md).

## Where a sound lives

- A new instrument: its sound in `src/synth.js`, its name in `src/score.js` (`MELODIC` or `DRUMS`), and its group and one line on how it sounds in `src/instruments.js`, which the Guide, the instrument picker and the song reference read. Keep the line under 50 characters: it ends the picker's tooltip.
- Physical instruments live in `dsp/` in [Blood](https://github.com/anomalyco/blood) (install from that repo; needs `clang` 16+ and `wasm-ld`). Read Blood's agent skill first: the copy matching the installed compiler is `$(dirname "$(readlink -f ~/.blood/bin/blood)")/share/skill/SKILL.md`, with `references/` beside it; upstream it is [skills/blood/SKILL.md](https://github.com/anomalyco/blood/blob/dev/skills/blood/SKILL.md).
- Verify with `cd dsp && PATH="$HOME/.blood/bin:$PATH" sh -c 'blood test && blood check && blood lint'` (the installer doesn't put `blood` on `PATH`), then run `bun run build:dsp` to embed the WASM in `src/dsp-wasm.js`.
- Every `@export("dsp_*")` must be called inside `dsp_root` in `dsp/exports.blood` (else `--emit cdylib` drops it); wire it into `src/dsp.js` (`PHYSICAL` or `PHYSICAL_DRUMS`) plus `synth.js`, `score.js` and `instruments.js`.
- Keep WASM loading lazy in `src/dsp.js`, so non-physical songs pay nothing at startup. Refresh `Float32Array(e.memory.buffer, ...)` after every WASM call. Check pitch across the register in `blood test`.

### Private builds

In a private copy, give Blood its own store, or it shares one with every other checkout. The folder must be outside any checkout, or Blood refuses it (`cache_inside_checkout`):

```sh
export BLOOD_DB="$(mktemp -d)"
```

`blood` and `bun run build:dsp` both use it. Delete it when you're done.

## Choosing the change

- Ask what the player can change while the note rings, and what physical cause changes the tone, not just the gain: breath brightens a flute as it swells, and a flutter is one breath, not repeated attacks. Where the instrument has one continuous excitation, let the gesture evolve through it.
- Base a model on the acoustics literature, not on taste. Have Sonnet agents search for primary sources and read the whole paper or PDF, then cite the measurement or figure the model rests on. Say in the Blood source which numbers are measured and which were tuned or assumed.
- Turn one measured relationship at a time into a Blood → WASM control with a `blood test`, playable from a score or a surface. Jam shares the player's gestures, never rendered sound, so a control has to be something a gesture can carry.
- Old scores sound the same unless they opt in. When a better sound replaces the old one instead, rebalance the songs, as below.

### Generated sounds

Use real recordings as targets. Asked for 110 Hz, all six ElevenLabs guitar plucks peaked near 220 Hz, and none of three low vibraphone strikes had the recorded bar’s high metallic knock. A hummed voice in a mix is a more promising use.

ElevenLabs terms checked 30 December 2026:

- [Use policy §12](https://elevenlabs.io/use-policy): listening for ideas appears fine for a noncompeting physical synth. Don’t use output to develop AI models or competing products.
- [Sound Effects, Exhibit 4 §2](https://elevenlabs.io/creative-terms): publish in a mix, never as isolated clips or samples. Commercial use needs a plan that permits it.
- [Music, §4 and Exhibit A](https://elevenlabs.io/music-terms): streaming distribution needs Creator or higher. Standard plans don’t clear music output for Studio Games.

### Papers

- For multiple copies of a paper, fetch in parallel with a short timeout (`curl -fsSL --max-time 8`). Use the first valid PDF of the right paper; cancel the other downloads and don't retry a stalled copy.
- If `pdftotext` is missing, check `~/.bun/install/cache/unpdf@3.*/dist/index.mjs` before installing anything. In Node, import `extractText` from that absolute path; `(await extractText(new Uint8Array(readFileSync(file)))).text` gives one string per PDF page, starting at index 0.

## Songs that already use it

A changed sound shifts the balance of every song that uses it, and not evenly. When the acoustic snare was replaced, quiet rim hits came up while centre backbeats went down, by up to 7 dB between them in one song.

1. Find the songs: `grep -lE '^voice +\S+ +asnare\b' music/*.song`.
2. Measure each before and after with `bun run render <name> --voices --no-wav`. A track's average hides single hits, so for drums also compare soft and loud hits.
3. Restore the old balance with that track's `vol=`: first the gap between its quiet and loud parts, then its level against the band. Leave notes, positions and other tracks alone, and leave shifts under about 2 dB.
4. Check that nothing clips. Jam plays the same sounds, so `tests/jam-sounds.test.js` counts too.

## Proving it

A person decides by ear; how to ask is in [leading.md](leading.md#asking-for-a-verdict). Give them one exposed phrase that contrasts two gestures, one offline render comparing old and new, and the seconds to listen at. The worked example is in the [compose-song skill](../.agents/skills/compose-song/SKILL.md).

- Blind A/B: import `compare` from `scripts/compare.js` in Node. `compare(freshDirectory, { solo: { old, new: take }, groove: { old, new: take, backing } })` takes arrays of 44.1 kHz channels, matched in length within each clip. It matches K-weighted power (not perceived loudness) before adding the same backing, then applies one gain across the WAVs. A starts at 0; the return value gives B's start in seconds per clip. Share the WAVs only: `order` holds the same random A/B key for all of them. An existing directory is refused.
- In `node-web-audio-api` offline tests, copy rendered samples before reading them: `buffer.getChannelData(0).slice()` or `buffer.copyFromChannel(samples, 0)`. Iterating the borrowed view can give garbage peaks or segfault.
