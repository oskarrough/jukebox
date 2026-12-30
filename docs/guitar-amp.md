# The electric guitars' amps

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

## The clean one

`cleanguitar` is a string up to two single coils (`dsp/cleanguitar.blood`) and a clean amp of its own (`cleanAmp` in `src/amp.js`). It shares nothing with `eguitar` that could change it. Nobody has judged it by ear yet.

- **Chain:** strings (summed) → pickups' resonance → tube stage → tone controls → output stage → speaker. `drive=` is the gain before the output stage.
- **Published:** the coils' distance from the bridge, 41 and 98 mm; how a single coil's magnet bends the signal (Novak, below); the tube; the tone circuit with its parts ([Yeh & Smith, DAFx-06](https://ccrma.stanford.edu/~dtyeh/papers/yeh06_dafx.pdf)), checked against the circuit solved node by node; the speaker, a [Jensen C12N](https://www.jensentone.com/vintage-ceramic/c12n), whose published curve ours follows within 0.5 dB rms from 60 Hz to 9.5 kHz.
- **Fitted** to 24 notes from the strings of a Stratocaster, bridge and middle pickup, no amp (EGFxSet, below): how long it rings, how fast the treble dies, where the pick is and how fast it lets go, and the pickups' resonance at 4.5 kHz. [GuitMod](https://guitmod.wordpress.com/2016/09/26/fender-squier-stratocaster-single-coil-pickups-frequency-response/) measured about 5.5 for two in parallel; a longer cable lowers it.
- **Against those notes:** the level over two seconds is within 1.2 dB on plain strings (median). On wound ones it is within 1.5 dB for a second, then 5 dB low at two. Bands from 250 Hz to 6 kHz are mostly within 4 dB in the attack.
- **Clean:** a hard note is 41 dB over the amp's distortion, a hard four-string chord 26.
- **Assumed:** 3.5 ms from string to string in a strum, how hard each is hit, and a hand that stops them in about 15 ms (`rel`).
- **`:mute` and `:half`** are fingers resting on an open string, each one a damper that turns back part of the wave: more on a thin string than a thick one, by the strings' tensions (within 4% of D'Addario's). Half pressing turns back more, so the note is heard for about 50 ms.
- **Fitted to recorded dead notes** (IDMT-SMT-Guitar, below; three guitars, no amp). A dead note starts about as loud as a ringing one and is 10 dB down in 10–20 ms. The old `:mute` started 3–5 dB low and faded too evenly. Ours now falls within about 2 dB of them (median) over 60 ms, though 7 of 18 places stray more than 5 somewhere in it.
- **Through the amp,** a four-string scratch is as loud as an unmarked chop for its first 30 ms, and 7 dB under it over 150 (K-weighted; it was 13). `:half` is 6 under.
- **The scrape** is the pick's edge catching and slipping on the string before it lets go, from turn to turn on a wound string, at random on a plain one. Every `:mute` and `:half` has 2 ms of it; `:scrape` drags for about 10 on each string. Its level and speed are tuned: no recording of a deliberate one was found.
- **Still off:** the wound strings have 8 dB too much at 1–2 kHz in the attack and 6 too much at 4–6. Plain strings lack 4 dB at 2–4 kHz. Before the amp, a scratch leans about 8 dB more to 250–800 Hz over 800–2000 than the recorded ones, most of all on the A and D strings. Chops are still only checked as single notes, `:half` against nothing recorded, and an unmarked stroke has no scrape at all, so that old scores stay as they were.

## Sources

What the model rests on, and what to reach for if it changes. The full research from before it was built is in this file's history, at `c3295c3`.

- **Speaker:** [Yeh, Bank & Karjalainen, DAFx-08](https://ccrma.stanford.edu/~dtyeh/papers/yeh08_dafx_cab.pdf), a measured 1×12 with a Vintage 30: resonance 71.2 Hz, Qts 0.64, and distortion under −37 dB from 140 Hz up, so a linear filter will do. The [Vintage 30 datasheet](https://celestion.com/productpdf.php?id=888): about +5 dB at 2.5 kHz, −10 at 5 and −25 at 10, read by eye.
- **Tube stages:** [Koren](https://www.normankoren.com/Audio/Tubemodspice_article.html), 12AX7 in Table 1; the circuit is in [Yeh's thesis](https://ccrma.stanford.edu/~dtyeh/papers/DavidYehThesissinglesided.pdf) §5.4. A pickup's 0.2 V barely bends one stage but drives a second, so two is the minimum. [Pakarinen & Yeh 2009](https://www.effectrode.com/wp-content/uploads/2018/08/a_review_of_digital_techniques_for_modeling_guitar_amplifiers.pdf): a static curve misses blocking and cathode memory, and so does ours.
- **Pickup:** [Paiva, Pakarinen & Välimäki 2012](https://aaltodoc.aalto.fi/server/api/core/bitstreams/92759095-3b64-4a0f-bf29-8a3617b9d92c/content) for position, width and resonance; [Horton & Moore 2009](https://users.manchester.edu/facstaff/gwclark/PHYS301/AJP%20Articles/AJP%20Electric%20Guitar%20pickup.pdf): vertical motion dominates. [Novak et al. 2017](https://www.mdpi.com/2076-3417/7/1/50) measured its distortion, 2nd harmonic about −21 dB for a 1 mm sine: mild next to the amp, and left out.
- **Power stage:** [Macak & Schimmel, DAFx-10](http://dafx10.iem.at/papers/MacakSchimmel_DAFx10_P12.pdf), a simulation, not a measured amp.
- **Aliasing:** [Yeh §1.5.1](https://ccrma.stanford.edu/~dtyeh/papers/DavidYehThesissinglesided.pdf) finds 8× enough even near hard clipping. [Parker et al., DAFx-16](http://dafx16.vutbr.cz/dafxpapers/20-DAFx-16_paper_41-PN.pdf) get there with less, by antiderivatives.
- **Recordings,** all CC BY 4.0: [EG-IPT](https://zenodo.org/records/15205644), a Gibson SG clean and through six microphones at once, single notes; [Guitar-TECHS](https://zenodo.org/records/14963133), clean and amp, with palm mutes and chords; [EGFxSet](https://zenodo.org/records/7044411), a Stratocaster through pedals and clean, each fret and pickup setting, no amp.
- **Dead notes:** [IDMT-SMT-Guitar](https://zenodo.org/records/7544110), three guitars straight in, `dataset2/*_DN_III_VIII_XIV`: every string at three frets, four times each. CC BY-NC-ND, so measure it and copy nothing. It also has palm mutes and reggae strumming. The files of two of the guitars' ordinary notes look alike, so compare levels on the Stratocaster (`FS`).
- **The sound it's after:** Josh Homme's isn't high gain ([Guitar World 2026](https://www.guitarworld.com/artists/guitarists/josh-homme-qotsa-tone-peavey-decade-too), [Reverb](https://reverb.com/news/tones-for-the-deaf-nailing-josh-hommes-sound)). Nothing measured was found on his amps.
