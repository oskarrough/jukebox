# Where our sounds differ from recordings

Which physical instruments were furthest from real recordings, measured in December 2026 at commit `612f4812`. Remeasure before relying on a row whose model has changed since, and update or remove it when a fix lands.

This is a list of where to look, not a listening test. The recordings have different players, instruments, microphones and rooms, so compare how each one changes from soft to hard; don't match absolute levels or fit their noise. The causes are hypotheses.

"Edge" below is the power at 2–8 kHz relative to 20 Hz–2 kHz, in dB. "Centroid" is the average frequency weighted by power.

## In order

### Trumpet, low notes

Rebuilt in December 2026 (`dsp/trumpet.blood`) and measured again the same way; nobody has judged it by ear yet. Harmonics 1 to 16 of seven notes, F3 to D5, soft and loud, are now a mean 5.3 dB from the VSCO recordings, against 9.9 before.

- The cause was the instrument, not the lips. The old bell let out about 12 dB more at 1.4 kHz than at B♭3's fundamental where a real flare gives about 24, and there was no mouthpiece at all. Both are now worked out from the sizes of a real trumpet, and the filters that shaped the old tone are gone.
- Loud C4 at 200–350 ms: its fifth harmonic is level with the first, recorded 1 above, was 20 below. Its centroid is 1041 Hz, against 1093 recorded and 520 before. Each cycle is one narrow spike over a nearly flat floor, as recorded; it was a broad hump.
- From soft to hard the edge rises 13, 19 and 11 dB at C4, G4 and D5, against 4, 14 and 15 recorded and 5, 8 and 8 before.
- The University of Iowa's trumpet, recorded nearly without a room, peaks at 1.2–1.5 kHz from F3 to B♭4 at every dynamic, with a fundamental 10–20 dB weaker than VSCO's. We follow VSCO's; the microphone could explain the difference.
- Fitted by search: the cup, throat, lips and breath, all within what a trumpet and a player could have. The names and values are at the top of the file.
- Hard notes (above velocity 0.8) now bloom and are no longer dark up high; softer ones are unchanged to the sample. Harmonics 6 to 14 of a held note grow against the rest by 1.3–2.4 dB from 120–220 to 500–800 ms, A3 to F5 at velocity 0.93, against 0.3–2.5 in Iowa's `ff` and about 0.5 before. VSCO's scatter from −4.5 to +5. C4's centroid goes from 999 to 1122 Hz (1277 to 1401 Iowa, 1172 to 1216 VSCO, 944 to 977 before).
- The dark cause: crests outran troughs only in the tube, and the bell was left out. It is worth 0.364 m of tube, which triples A5's. A5's third harmonic is now 12 dB below the first (11 recorded, 24 before). Over the eight notes A3 to A5, harmonics 1 to 12 of a loud note are a mean 4.2 dB from VSCO's, against 4.9.
- The bloom's cause is ASSUMED: the player firms up over half a second, so less lip swings. More breath alone made a note louder rather than brighter, and more steepening alone is there from the start. Horn players do brighten a note at the same loudness by embouchure (Norman et al. 2010, [doi](https://doi.org/10.3813/AAA.918316)). We have no measurement of a trumpeter's lips during a held note.
- `:vib` and `:scoop` (December 2026, nobody has judged them by ear) are the player's lips and breath; the tube stays put. The lips' one outward motion could only bend a note about 15 cents down before it fell to the next harmonic, so a marked note adds the second, upward motion measured on players ([Newton et al.](https://doi.org/10.1121/1.2805042); [Boutin et al.](https://doi.org/10.1121/1.4908236), whose trombonists lip 10–12% below a note). Unmarked notes are the same to the bit.
- Sung, B♭3 to F5 at velocity 0.48 to 1: 5.3–5.6 Hz, ±14–32 cents and ±0.6–2.5 dB. VSCO's vibrato takes, where the player also starts straight: mostly 5–6.5 Hz, ±10–25 cents, ±1–3 dB. Iowa's player is much fainter, ±4–10 cents.
- Scooped: from 50–90 cents below, within 10 cents about 0.2 s after the attack. The slides marked in trumpet solos in the [Weimar Jazz Database](https://jazzomat.hfm-weimar.de) (ODbL) span a median 49 cents, a quarter of them over 77. We found no free recording of a scoop to compare the curve with, so its shape and time are tuned.
- Still off when bent: the vibrato never varies in speed or width as a player's does, and brightens less than VSCO's (±1–11% in centroid against up to 20). F3 and A♭3 sway in level more than the notes above.
- Still off: a hard held note grows about 2 dB in level as it blooms, against 0–2 in Iowa's and 0.4–3 in VSCO's. An ordinary note still leaves out the bell's share. With `bright=0.4` the hardest notes run 15 to 50 cents sharp; no song goes below 0.6. Real notes above F♯4 use the tube's fifth, sixth and eighth harmonics; ours stay on the fourth, because one mass per lip pair won't hold the others.

### Guitar

Improved since and measured again the same way, so it no longer leads the list. The new sound is approved by ear. A hard note now changes colour and keeps its rasp, but still by less than a recorded picked steel string.

- From soft to hard, the edge of the attack rises a median 15 dB on ours (17 at velocity 1.15), against 27 recorded and 2 before. At 200–350 ms a hard note's edge is −35 to −17 dB, against −34 to −7 recorded and −103 to −57 before.
- What the papers settled: a harder pick doesn't brighten a note much by itself. Zollner and Zwicker (_Physics of the Electric Guitar_, 1.5.3) found light and medium strokes differ only in level. Past about 2 N, on one open E4, the string beats against the frets, and mostly the middle and top grow.
- Measured, and used: that fret contact, and the clearance at the last fret (2.1–2.3 mm); string losses for nylon and new steel (Woodhouse et al. 2012, Table I, fitted by hand to measured decays). The treble used to fade in about 0.3 s; at 4 kHz it now takes about 1 s for a finger and up to 2 for a pick.
- Assumed: a soft pull slips off the finger more slowly than a hard one. This gives most of the attack's change up to velocity 0.93, and we found no measurement of force against release spectrum to back it.
- Tuned: the slip time, how much quicker a pick is, how hard a note must be to reach the frets (a plain note mostly stays clear, `!` doesn't), and how completely a fret reflects.
- Still off: a whisper is brighter than the recorded one on the low strings. With `bright` at 1.7 the string almost never reaches the frets, though real picks do so often. Only two frets are modelled, as points without metal noise. Old wound strings, which lose their treble much sooner, aren't modelled, and stiffness wasn't checked against the measured strings.

The flamenco strokes (`:picado`, `:thumb`, `:down`, `:up`, `golpe`) were checked against one solo, and nobody has compared them by ear.

- Against El Amir's alegrías in [ToqueFlamenco](https://zenodo.org/records/804050) (CC BY 4.0), a produced recording: strokes come about 80 ms apart there and fall a median 7.4 dB before the next; `faltan-palmas` has 86–90 ms and 6.5–9.2 dB. The edge of its attacks is −22 dB (−30 to −12 for the middle 80%), ours −18.
- Measured, and used: the body, since the first modes of a 1964 Conde are within 4 Hz of ours (Mores 2021, Table I); 5 to 12.5 ms between the strings of a strum (Freire et al. 2018), of which fingers take the quick end.
- Assumed or tuned: where each finger plays, its angle, how fast a nail lets go, how quickly a fingertip stops a string, and most of the golpe above 408 Hz, which is a plain spruce panel with textbook stiffness, without struts.
- Ligados (`~` after a stroke) keep the waves on the string and move its end. The finger pushes or plucks it by moving that end, so nothing is added on top. From measurements: the string's height over the frets, and half a millisecond to slip off (a plucking finger's). Assumed: the finger's speed, 1.5 m/s, and that it draws the string aside for 12 ms. Tuned: how far, 2.2 mm. Slurred 90 ms after a stroke, a note is a median 4 dB below it going up and 2 going down, mostly between 7 dB below and level. No recording of ligados on nylon strings could be fetched to compare with: the one made for it, numediart's GuitarDB (234 of each), is behind a broken certificate.
- Still off: on the usual guitar a hard stroke's rasp on the frets ends at its first ligado; the finger's knock on the neck isn't there; every rasgueado finger is the same nail, so the little finger differs only by its mark; a nail crossing a wound string is a short burst of noise, not a modelled scrape.

`action=low` sets the guitar up for flamenco. Nobody has judged it by ear yet, and the guitar without it is unchanged to the sample.

- The string hits any of the 19 frets, on the waves themselves (Evangelista and Eckerholm 2010, [doi](https://doi.org/10.1109/TASL.2009.2038822)). Issanchou et al. measured this on an electric bass (2018, [doi](https://doi.org/10.1016/j.apacoust.2017.07.021)): 12 frets hit at once, then fewer and fewer, all 20 when plucked harder. How springy each hit is hardly matters in their simulation, nor in ours.
- From makers' figures, not papers: 2.3–2.8 mm over the 12th fret, against 3–4 on a classical guitar. The other heights follow from a straight string over a slightly hollow neck.
- Tuned to El Amir's solo: how far a stroke pulls the string, and how fast the treble dies (0.2 s at 4 kHz, where new nylon has 1.07). The edge of an attack is now −29, −18 and −10 dB (10, 50 and 90%), against −29, −20 and −11 there and −21, −16 and −12 before. Between 2 and 8 kHz a note falls a median 5.5 dB in its first 40 ms, against 5.4 there and 2.9 before. It's one produced recording, on strings and a guitar we don't know.
- From soft to hard, a picado's edge rises by about 15 dB on most strings, against about 9 on the usual guitar. A hard note is about 3 dB softer.
- A golpe shakes the strings that are ringing, about 35 dB under the wood. From string impedances (Woodhouse 2004, Part II, Table I) and an assumed bridge mobility of 0.02 s/kg, so that small number is a rough one. In a score, a string a finger has stopped stays silent.
- Assumed: the neck's hollow, 0.2 mm, the height at the nut, and the friction of nylon on a fret.
- Still off: neighbouring notes rattle unevenly, the fret's blow isn't heard through the neck, and the body is the same as the usual guitar's.

### Tenor sax

Improved twice in December 2026: a soft note is dark now, and a hard one gets louder and brighter. An ordinary note (velocity 0.8) is unchanged to the sample, because that tone was chosen by ear. Nobody has judged the hard note by ear yet.

- Soft, median of 13 notes from B♭2 to B♭4: the real edge at 200–350 ms goes from −24.1 dB soft (`vl2`) to −15.0 hard (`vl3`). Ours goes from −24.0 at velocity 0.25 to −11.3 at 0.8.
- The soft cause: the reed stayed shut for a third of every cycle however softly it was blown. Lowering its opening and pressure together gave only 3–5 dB. The rest needed the mouthpiece to lose its high partials under a light lip; it was nearly lossless. That loss is assumed and fitted to this one player, so a measured mouthpiece or lip would beat it.
- Hard, from velocity 0.8 to 1: the edge rises a median 2.6 dB, the centroid at 550–700 ms 17% (787 to 920 Hz) and the level 4.6 dB. The University of Iowa's alto, recorded without a room, rises 5 dB, 14% and about 4 dB from `mf` to `ff`. Ours used to rise 1 dB, 0% and 0.7 dB.
- The hard cause: only the pressure rose, on a reed already past the pressure where it gives its most, and the limiter took back the rest. Now the lip opens too, and crests outrun troughs on the way out of the horn. That steepening does nothing inside the bore's loop, because the wave comes back upside down and undoes it.
- No growl was added. The alto's `ff` has no more power between its partials than its `mf`; a real growl is the player humming into the horn.
- Still off: our ordinary note is already brighter than the recorded hard one, most of all from D4 to F♯4 (−8 to −9 dB). A wave with fronts that sharp has little left to gain, so notes from C4 up brighten by only 1–2 dB. More would mean a duller ordinary note.
- Soft D4 to F♯4 is not too dark: ours are −26 to −28 dB, the tenor's −17 to −38. The step up to an ordinary note is large (18–19 dB, against 5–13 on the tenor and 15–26 from `pp` to `mf` on the alto) because the ordinary note is so bright there.
- Soft notes from D♯5 up start as readily as D5 now. The light lip's loss rises with frequency, so up there it ate the note's own pitch: at velocity 0.25, E5 spoke 60 ms after D5 and G5 never did. The lip's corner now rises just far enough on those notes; every note that started well is unchanged to the sample. Nobody has judged it by ear yet.
- Don't lower a hard note's pressure below 0.78 of closing to brighten it: at 0.72, high notes with slow attacks slip into the octave.

### Vibraphone, low notes

Improved in December 2026; the knock is there now, still quieter than recorded when struck hard.

- The knock is the bar's third bending mode, about 10 times the pitch. It is on two instruments: VCSL's and the University of Iowa's. On Iowa's, extrapolated back to the attack and set against the fundamental's peak, it is 12, 20 and 18 dB below at F3, A3 and C4 when played mf, and between 4 below and 5 above at ff. It falls 60 dB in about 0.7–1.6 s at F3, 0.7 s at A3 and 0.35 s at C4.
- Ours was 35, 45 and 51 dB below at velocity 0.93, and is now 9, 15 and 20. At 0.25 it is still 35–39 below.
- The mallet did not stay on too long: it already leaves after 1.2–1.7 ms. Four times the stiffness raised the knock by 10–16 dB but also the second mode, which is already louder than most of the recorded notes. No paper found measures contact time for a yarn mallet on a vibraphone.
- The third mode radiated too weakly. Soares et al. (Applied Acoustics, 2022) describe the bar's fundamental as a poor radiator that needs the tube; Moore (1970) says the second mode sounds stronger than the fundamental with the tube covered. Neither gives a level, so ours is tuned to the recordings.
- Still off: struck hard, the knock is about 7–21 dB weaker than Iowa's ff. The recorded fundamental also builds more slowly: at 20 ms it is 4–9 dB below its peak, ours 2–4. Slowing ours means weakening the bar's direct sound, which would also deepen the `motor=` swing.
- G4 and up are unchanged, though the recordings keep a little knock there on hard strokes.

## Not ranked

- Clavinet (rebuilt and approved by ear December 2026), against two real D6s: the 16 different notes in [Lith's Realistic Clavinet](https://musical-artifacts.com/artifacts/2347), which repeats each at four volumes and several pitches, and the five strokes beside the [ICMC 2011 paper](https://research.spa.aalto.fi/publications/papers/icmc11-clavinet/). Difference is the mean over partials 1–16 at 50–250 ms, each at most 40 dB under the strongest.
  - Six notes were kept out of all tuning. At one ordinary strength ours is a mean 6.0 dB from them, and 4.8 at the best strength within a third either way. The two real D6s are 6.2 apart on their nearest notes, and one key struck twice on the same D6 is 2.8.
  - Middle keys, D3 to A4: ours are a mean 5.2 dB off, and a real key there is 5.4 from the next ones on its own D6.
  - The first 40 ms are about 4 dB duller than one D6 and 4 brighter than the other. Neighbouring keys differ by less than 4 dB from F1 to E6, except D♯4 to E4 at the softest strokes (4.7).
  - Still off: F♯5's second partial is 16 dB too strong at the strength its loudness suggests (25 before). D6, A1 and A♯2 are furthest from their recordings, 7 to 8 dB.
  - Not tested on a real D6: soft against hard, and the bridge pickup (`bridge` in the DSP). What touch rests on is at the top of `dsp/clavinet.blood`.
- Wah (`src/wah.js`, December 2026, nobody has judged it by ear yet), against a real Cry Baby on a known signal and three recorded players.
  - Known signal: the crosses in Figure 4 of [Holters & Zölzer](https://www.hsu-hh.de/ant/wp-content/uploads/sites/699/2017/10/Holters-Z%C3%B6lzer-2011-Physical-Modelling-of-a-Wah-wah-Effect-Pedal-as-a-Case-Study-for-Application-of-the-Nodal-DK-Method-to-Circuit.pdf) are vector drawings, so their numbers can be read out of the PDF. Their pedal peaks at 421, 584 and 2150 Hz with Q 9.2, 7.9 and 2.4. With the coil's losses fitted, our formula is within 1 dB of every point from 60 Hz to 10 kHz.
  - Playing: a tracker that finds the peak from the processed sound alone, checked on the [authors' dry and wet pair](https://www.hsu-hh.de/ant/mitarbeiter/martin-holters/wah-wah-simulation) (about 5% off). A [Clavinet E7 through a wah](https://audiocookbook.org/chopped-up-clavinet-through-wah-wah/), chopped up afterwards: moves of 1.9 octaves (median), 440 to 1546 Hz, 0.19 s up and 0.8 s down when it speaks. A guitar through a [GCB-95](<https://commons.wikimedia.org/wiki/File:Wahwah_crybaby_GCB95_-_clean_sound_(various_techniques).ogg>): 2.0 octaves in 0.08–0.12 s. The clavinet's peak stands 21 dB over the octave above it, ours 24.
  - Clipping is left out. A circuit with it, matching the paper's measured level and distortion within about 2 dB, changes our hardest note by 0.3 dB or less at the 100 mV a [D6 is rated for](https://clavinet.com/d6man.php). It would matter from about 400 mV, a boosted clavinet. No recording found shows a clavinet driving a wah that hard.
  - Still off: the wah on the E7 isn't named, and no recording of a clavinet through a Cry Baby with its dry signal was found.
- Conga: ours gains 4.9 dB of edge in the attack, then soft and hard are nearly identical by 40–140 ms. Four real pairs changed by −7 to +8 dB with no pattern, on drums tuned to 161 and 215 Hz against our 340. No reason to change its response to force yet. Open tones only; slaps weren't measured.
- Marimba responds to force much like the recordings (edge +26 against their +30 dB), though our C5 dies sooner.
- Crash and ride behave alike: a hard crash blooms, a ride ping loses its highs.
- Piano and upright have darker upper tails than the recordings, and the hats lose their highs faster. Low confidence: microphone, technique, grip and noise floor all differ.
- Snare: the recorded tail is less abrupt, but the room can't be separated from it.
- Tom: weaker stick edge than the recording. Kick: the overhead recording was unsuitable. Bass clarinet: only short, compressed notes were available.
- No comparable solo cello or Rhodes was found.

Nothing here supports one touch fix for every instrument.

## Method

44.1 kHz, dry defaults, no room, backing or limiter, through `renderPhysical` or the offline strike for ringing drums. Notes held 1.6 s. Soft and hard are velocities 0.25 and 0.93, with 1.15 as an extra check, except on conga, where it becomes a slap. Time starts at the first sample above 2.5% of the peak. Hann windows at 0–40, 40–140, 200–350, 550–700 and 850–1000 ms. The other stereo channel and a second seed were checked.

| Sound                                                       | Recordings                                                                                                                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guitar                                                      | [Meta Steel Guitar](https://github.com/facebookincubator/Meta-open-sound/tree/a35af6ccc89efbb119778d41d12db03ecafb3889/systems/instruments/meta-steel-guitar), CC0; the same string and fret, `Vel01` to `Vel03`                |
| Vibes, tenor, conga, marimba, piano, closed hat, snare, tom | [VCSL](https://github.com/sgossner/VCSL/tree/7f9e4b50cf48d03092cbcb8091c77bc67cd81409): Soft Mallets `v2`; Brett non-vibrato `vl2` to `vl3`; `HitN` `v1` to `v3`; Outrigger; Steinway B `NoSus`; Hi-Hat Cymbal; Modern 1; Tom 2 |
| Vibes, second instrument                                    | [University of Iowa](https://theremin.music.uiowa.edu/MISVibraphone.html): `sustain` at `pp`, `mf` and `ff`, `C3B3` and `C4B4`                                                                                                  |
| Trumpet, upright                                            | [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE/tree/52ceb8232052f43e60090dbdccc6eff7d0252ac2), CC0: unmuted sustains `v1` to `v3`, `susvib` for vibrato; solo contrabass pizzicato                                           |
| Trumpet, second instrument                                  | [University of Iowa](https://theremin.music.uiowa.edu/MISBbtrumpet.html): `novib` at `pp`, `mf` and `ff`, `E3B3` and `C4B4`                                                                                                     |
| Sax, second instrument                                      | [University of Iowa](https://theremin.music.uiowa.edu/MISaltosaxophone.html): alto, `NoVib` at `pp`, `mf` and `ff`, `Db3B3` and `C4B4`                                                                                          |
| Crash, ride, open hat, kick                                 | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums/tree/9f04cf9a734527edfbb0a4eee1f674e45bbf71bc), overhead microphones                                                                                      |
| Bass clarinet                                               | Freesound 714009 to 714012, CC0                                                                                                                                                                                                 |

File names in VCSL and VSCO are an octave below the pitch we call by the same name.
