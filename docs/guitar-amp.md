# The electric guitar's amp

`eguitar` is a string up to its pickup (`dsp/eguitar.blood`) and one amp for the whole track (`src/amp.js`, native Web Audio nodes). A person approved both by ear in December 2026: change a number only when asked, and compare with this version.

## What was built, and what the measurements changed

- **Chain:** strings (summed) → pickup → tube stage → high-pass at 120 Hz → gain → tube stage → soft symmetric output stage → speaker. The tube curve is the published one below; the speaker roughly follows its published response; every other number is tuned.
- **One amp per track,** switched on by its first note. In Jam it's one per seat, so notes played together still meet in it. Strings aren't turned down for being in a chord, as other sounds are: the amp has to feel the whole strum.
- **No sag.** A drooping supply before the output stage moved levels by about 0.1 dB, so it was cut.
- **Two pickup coils,** 18 mm apart. One coil was 7 to 14 dB too bright above 2.5 kHz in the attack, against recorded neck-humbucker notes (EG-IPT below).
- **The palm** is three dashpots near the bridge, fitted to 24 recorded mutes (Guitar-TECHS below): ours falls 7 dB in 100 ms and 12 in 200, theirs 4 to 6 and 8 to 13.
- **Touch,** from a soft muted chord to a hard one: the string gets 8 dB louder, the amp's output 1 dB, with 11 dB more grit just after the attack.
- **Oversampling at 4×** keeps the worst alias of a loud 1319 Hz tone under −100 dB; without it, −49. Chrome and `node-web-audio-api` agree to −90 dB, but Chrome's output comes 192 samples later.
- **CPU:** about 1.5 % of one desktop core per amp in Chrome.
- **Still off:** 5 to 10 dB more at 800–2500 Hz than a recorded clean tube amp through similar speakers, and nothing recorded of a pushed one to compare with. Each stroke starts a fresh string.

## Feedback

`<` on an `eguitar` note leans it into the amp (`dsp/howl.blood`). All strings of the chord, a copy of this amp, the air and the guitar's body run in one loop, sample by sample at 88.2 kHz. Nothing picks the note: the partial that gets back more than it loses, in phase, grows until the amp has no more to give. The copy only drives the air. The amp you hear is the one above, and a note without `<` or `>` never enters the loop.

- **The big assumption: it is as loud as a 100 W stack.** At 15 W and `drive=1` a C power chord didn't howl even at 20 cm, only faded more slowly. So the air gets 100 W into four 12-inch speakers, 126 dB at 1 m (`HOWL_STACK`), while the tone stays the small amp's.
- **Published:** admittance at the nut 0.013 s/kg at 190 and 430 Hz, while the bridge's grows from next to nothing to 0.0033 at 700 Hz ([Fleischer 2001](https://www.unibw.de/lrt4/veroeffentlichungen/2001_2_schwingungen_egitarren.pdf)); a guitar of 3.3 kg ([Fleischer 2006](https://www.unibw.de/lrt4/veroeffentlichungen/2006_1_egitarre.pdf)); 100 dB for 1 W at 1 m (Vintage 30).
- **Derived:** the force of a sound wave on the body and the neck, and metres a second for one unit of the string wave. Sound moves the strings through the guitar, hardly at all directly.
- **Assumed:** a neck Q of 25, half the neck's area counting, the nut's mobility at every fret, the speaker's polarity, no room. What the neck takes back from the string is left out, because the approved string must not change.
- **Which note, C power chord struck `!!`:** 1 m favours G3 but still fades, 0.75 m G4, 0.65 m a flat B♭4 (the seventh partial of C2), 0.5 m B4.
- **CPU:** about 3.3 % of a desktop core for three strings and 6 % for six, plus the amp you hear. A score renders the chord ahead of time. The model takes a new distance in every block, so it can run live, but no surface plays it yet.

The rest is the research from before it was built, kept for its sources. Where it disagrees with the list above, the list is right.

## Before building (the original plan)

1. **The amp must sit on the guitar bus, after the strings are summed.** A score note is rendered on its own. Distorting each note alone gives no intermodulation between a root and fifth, which is most of what a pushed amp does to a riff. Today's `drive` sound clips each note alone, so it can't do this.
2. **Feed it the string, not the current `guitar`.** `guitar` in `dsp/strings.blood` is acoustic, with body modes at 99, 196 and 238 Hz. Take the signal before `guitar_body_tick`. The amp can only answer the picking if the string does, so the guitar's gaps in [sound-gaps.md](sound-gaps.md) come first.
3. `src/synth.js` already uses `WaveShaperNode` and `ConvolverNode`, so the first version needs no Blood: biquads + waveshapers (`oversample: '4x'`) on a bus.
4. **The sound isn't high gain.** Josh Homme's: Peavey Decade (10 W solid state), Ampeg VT-40, bass cabinets, C standard, neck pickup with Kyuss. Interviews, not research: [Guitar World 2026](https://www.guitarworld.com/artists/guitarists/josh-homme-qotsa-tone-peavey-decade-too), [Reverb](https://reverb.com/news/tones-for-the-deaf-nailing-josh-hommes-sound) ("medium gain"). Aim for overdrive, thick mids, neck pickup.

## Shortest chain

```
strings (summed) → pickup → [high-pass → clip → low-pass] ×2 → power stage → cabinet
```

The first version can drop the power stage and fold the pickup into two filters. A tone stack is not needed: use fixed EQ ([Yeh & Smith, DAFx-06](https://ccrma.stanford.edu/~dtyeh/papers/yeh06_dafx.pdf) eq. 1 has the Fender formula if knobs are wanted later).

## Links

### 1. Cabinet (build first)

Measured, [Yeh, Bank & Karjalainen, DAFx-08](https://ccrma.stanford.edu/~dtyeh/papers/yeh08_dafx_cab.pdf), one 1×12 with a Vintage 30:

- resonance f0 = 71.2 Hz, Qts = 0.64 (§5.2)
- 16th-order linear filter (8 pole pairs) "good sounding"; 50th order differs subtly (§4.1, Fig. 9)
- cone nonlinearity at 30 W, 1.5 m (Table 1): THD −9 dB at 70 Hz, −25 at 100, about −37 to −39 from 140 Hz to 4 kHz. Peak excursion 3 mm. Polynomial hand-fitted; its coefficients are not printed.

Datasheet, [Celestion Vintage 30](https://celestion.com/productpdf.php?id=888): Fs 75 Hz, 70–5000 Hz; plot (read by eye) about +5 dB at 2.5 kHz, about −10 dB at 5 kHz and −25 dB at 10 kHz relative to the mids.

Impulse-response length, [Grimm, DAGA 2026](https://pub.dega-akustik.de/DAGA_2026/files/upload/paper/154.pdf) pp. 510–511, 48 kHz: 200 taps audibly differ; from 400 a closed 4×12 is about indistinguishable, while an open 1×12 was still picked out 68.5% of the time at 400 and 58% at 600 (ABX, 20 listeners).

Low C is 65 Hz, below the speaker resonance, so what you hear of it is mostly harmonics.

By ear: high-pass near 70 Hz, a bump near 100 Hz, presence peak 2–3 kHz, steep low-pass near 5 kHz. 5–8 biquads. Skip the cone nonlinearity at first.

### 2. Gain stages (build second)

Device model: [Koren](https://www.normankoren.com/Audio/Tubemodspice_article.html) Table 1, 12AX7: MU 100, EX 1.4, KG1 1060, KP 600, KVB 300 (fitted to published tube curves).
Circuit: [Yeh thesis](https://ccrma.stanford.edu/~dtyeh/papers/DavidYehThesissinglesided.pdf) §5.4 p. 128: Rg 70 k, Rk 1.5 k, Rp 100 k, Ri 1 M, Ci 47 nF, Cf 2.5 pF, Ck 25 µF.

**Calculated** from those, assuming a 300 V supply: bias 1.46 V, plate 203 V, small-signal gain −61.

| grid input (V) | −3  | −2  | −1  | 0   | +1  | +2  | +3  |
| -------------- | --- | --- | --- | --- | --- | --- | --- |
| plate (V)      | 299 | 289 | 257 | 203 | 137 | 66  | 20  |

So the curve is asymmetric (flattens first on the cutoff side). Grid current, not in this table, starts near +1.5 V. A pickup gives about 0.2 V, which barely bends one stage but drives a second one with about 12 V: two stages is the minimum.

Between stages, by ear: high-pass 80–300 Hz _before_ clipping (tightness; the printed 47 nF/1 M corner is 3 Hz and will be flubby on a low C), low-pass 5–10 kHz after, gain per stage. A tabulated curve or a biased `tanh` will do; no circuit solver.

[Pakarinen & Yeh, CMJ 2009](https://www.effectrode.com/wp-content/uploads/2018/08/a_review_of_digital_techniques_for_modeling_guitar_amplifiers.pdf): a static shaper misses bias shift from grid current ("blocking") and cathode memory.

### 3. Pickup

- Position: comb filter; width: a low-pass ([Paiva, Pakarinen & Välimäki, JAES 2012](https://aaltodoc.aalto.fi/server/api/core/bitstreams/92759095-3b64-4a0f-bf29-8a3617b9d92c/content) pp. 768–775). On a 648 mm scale at C2: notches every ~265 Hz for a pickup 160 mm from the bridge (neck), ~1.05 kHz at 41 mm (bridge) (calculated).
- Electrical resonance: second-order low-pass; L 1–10 H, R 5–15 kΩ, C 15–200 pF, loss 0.3–3 MΩ (same, p. 774, eq. 30). Cable capacitance lowers it. By ear: 2–4 kHz, Q 1.5–3.
- Nonlinearity, measured: [Novak et al., Appl. Sci. 2017](https://www.mdpi.com/2076-3417/7/1/50) Table 1 p. 8, one Strat-type SSL-5, string 5 mm away: flux = Σ αₙxⁿ (x in mm), α = 7.50e-2, 6.75e-3, 2.11e-3, 4.75e-4, 8.31e-4; output = d/dt. Calculated for a 1 mm sine: 2nd harmonic about −21 dB, 3rd about −34 dB. Valid as measured 15–500 Hz.
- Output level: the same paper's Figs. 10–11 show about ±1.5 mm and ±200 mV on a test rig.
- [Horton & Moore, AJP 2009](https://users.manchester.edu/facstaff/gwclark/PHYS301/AJP%20Articles/AJP%20Electric%20Guitar%20pickup.pdf) Figs. 12–17: vertical motion dominates; horizontal is far weaker (plotted ×5 and ×8 to be seen) and doubles in frequency. So use the vertical polarisation mostly.
- Humbucker vs single coil differ a lot and distort more close up ([Novak, DAFx-18](https://www.dafx.de/paper-archive/2018/papers/DAFx2018_paper_39.pdf); **only a search excerpt was read**).

The pickup's nonlinearity is mild next to the amp. Position and resonance matter more.

### 4. Power stage (last)

[Macak & Schimmel, DAFx-10](http://dafx10.iem.at/papers/MacakSchimmel_DAFx10_P12.pdf) §7, Fig. 15: push-pull 6L6GC, supply 450 V through 500 Ω into 100 µF (sag time constant 50 ms, calculated), bias −50 V, grid coupling 22 nF with 220 k (about 5 ms). Figures show symmetric limiting and level sag. Transformer and speaker load are ideal there, by their own account.
Koren 6L6CG: MU 8.7, EX 1.35, KG1 1460, KP 48, KVB 12.

Small version: symmetric soft clip, then a gain that dips with a fast-attack, ~50–150 ms release envelope. All by ear. Yeh's Fig. 5 shows the speaker's impedance going from about 8 Ω to 120 Ω at 70 Hz; a tube power stage with little feedback follows it, so a low bump and a treble lift before the cabinet are justified. How much is by ear.

The evidence here is **thin**: simulations, no measurement of a real power amp against the model. A solid-state Decade has none of this.

## Touch

Inference from the models above, not measured on players.

| Gesture      | What changes                                                                                         | What the chain needs                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Pick harder  | more level and brighter string → more clipping, not much more loudness; sharper attack; sag after it | velocity must reach the amp's input unnormalised; no per-note limiter |
| Palm mute    | fewer highs and fast decay → tight thump that cleans up quickly                                      | damping on the string itself; input high-pass decides chug vs. flub   |
| Let ring     | drive falls as the string decays, so it cleans up and blooms                                         | one continuous bus, state not reset per note                          |
| Root + fifth | difference tones an octave below the root (~33 Hz for C2)                                            | high-pass ~40–60 Hz after clipping                                    |
| Fast repeats | bias and sag have not recovered                                                                      | power-stage envelope, optional                                        |

## Avoiding digital harshness

- Oversample the clippers. [Yeh §1.5.1](https://ccrma.stanford.edu/~dtyeh/papers/DavidYehThesissinglesided.pdf): 8× at 44.1 kHz is sufficient even for near-hard clipping.
- Or antiderivative anti-aliasing: [Parker et al., DAFx-16](http://dafx16.vutbr.cz/dafxpapers/20-DAFx-16_paper_41-PN.pdf) Table 1: hard clip needs 12× plain, 4× with the simplest ADAA, 3× with the better one, for similar aliasing.
- Offline check, one `tanh` stage, gain 30, 1319 Hz sine, worst alias below the fundamental: 1× −29 dB, 2× −47, 4× −80 (ADAA: −36, −62, −101). Real cascades with sharper corners will do worse. 4× is the starting point.
- Soft corners; no hard clip. Low-pass between stages. Cabinet last and steep above 5 kHz: it does most of the de-fizzing.
- Remove DC after the asymmetric stages.
- `WaveShaperNode` `'4x'` leaves the resampling filter to the browser, so offline `node-web-audio-api` may not match the browser. `drive` already uses it.

## CPU

Rough, one bus, 48 kHz. A JavaScript benchmark of pickup polynomial + 3 ADAA tanh stages + 32-tap decimator + 16 biquads, one desktop core: 2× 16 ms per audio second, 4× 36 ms (3.6 %), 8× 69 ms. Native nodes or WASM should be at or under that (assumption). Per link: pickup <0.1 %, cabinet biquads <0.5 % (a 600-tap convolver similar), the oversampled clippers nearly all of it.

## Build order

1. Bus + cabinet filter. Best evidence, linear, cheap, and no distortion can be judged without it.
2. Two clipping stages with their filters, in front of it. This is the step that makes the one muted chord sound pushed.
3. Pickup position and resonance.
4. Sag and power clip, only if 2 sounds stiff.

A first test: one palm-muted C power chord, soft then hard, then left ringing.

## Recordings: clean signal and amp, same playing

No CC0 found. All CC BY 4.0 (credit required). None were downloaded or listened to; the contents are from their own descriptions.

| Set                                                 | Pair                                        | Notes                                                                                             |
| --------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [EG-IPT](https://zenodo.org/records/15205644)       | DI + six mics, simultaneous; SM57 at 2.5 cm | Best reference. Gibson SG, EVH 5150 III 6L6, Mesa 4×12 V30, flat EQ. Single notes only; 24 GB zip |
| [Guitar-TECHS](https://zenodo.org/records/14963133) | DI + mic'd amp                              | Has palm mutes and chords. Small household amps (Orange CR, Yamaha bass). Zips 0.1–1.2 GB         |
| [EGFxSet](https://zenodo.org/records/7044411)       | clean + pedals                              | No amp or speaker                                                                                 |

Using the DI as input and the mic as target tests the amp apart from the strings.

## Where the evidence is thin

- One speaker measured, one pickup with printed coefficients, neither the ones in this style.
- Tube numbers are device fits and textbook circuits, not a measured amp.
- Nothing on Homme's amps themselves (Decade, VT-40) beyond interviews.
- The touch table is reasoning, and every filter corner between stages is tuning.
