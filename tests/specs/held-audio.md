# Held audio

These are observable requirements on the Jukebox synth and the sounds it produces for Jam’s Bloom, Sweep and Drift. The surface requirements concern the actual drawings driving the actual synth, not just events sent to a host. Only their rendered-audio cases are in scope; standalone editing and transport behavior are covered separately.

## Fidelity

- Jukebox’s **raw measurement output** in mono at 44,100 Hz: room and voice sends at zero, no compressor or limiter. The measurement weighting remains audible: a 60 Hz high-pass followed by a +4 dB high shelf at 1,500 Hz (both Q 0.7). Unweighted session output is **not** equivalent. Use the score’s default voice settings, including the instrument’s own attack (0.28 s for choir and voices). Identical performances have identical random variation (neutral midpoint). Sound must be finite throughout, without rendering errors or diagnostics. Time in seconds from the start; windows include their start and exclude their end. Stop, clear and replacement during playback occur while sound is in progress, not before it starts.
- Level means RMS amplitude. Sample agreement means the absolute error at **every** sample is strictly below the tolerance, not just an average. Brightness means RMS sample-to-sample change relative to RMS level in the same window, both normalized by the entire window length. Pitch strength is tonal amplitude around the named MIDI pitch, the strongest amplitude in 5-cent steps within ±10 cents (±15 for Drift). Frequencies describe entire windows, with no taper that would change the contribution of the attack or endpoints. Oscillator counts are total allocations, even if an oscillator is short-lived. Surface parameters are defaults except where specified. A step lasts 0.125 s, with step zero at time zero.

## One note moves, its neighbour doesn't

For **each** of strings, sine, square, saw, triangle, pad, organ, pipe, choir and voices: two simultaneous indefinite holds in the same session start at 0.1. The low note is MIDI 50, tone 0.2; its neighbour is MIDI 62, tone 0.5. At 1.5 the low note glides to 57 with glide 0.25; at 1.8 its tone rises to 0.9.

- No reattack: the moving and stationary parts individually require equal oscillator counts; together exactly twice that count. The pair agrees with the sum of those two individual performances to 1e-5 throughout 0–4, including onset and movement.
- For the moving note alone, at 0.7–1.4 pitch 50 is more than five times as strong as 57. At 3–3.9 the reverse holds. Later brightness divided by earlier brightness strictly exceeds the following:

| Sound                     | Ratio |
| ------------------------- | ----: |
| sine                      |  1.45 |
| triangle                  |   1.6 |
| organ, pipe               |   2.5 |
| choir, voices             |   1.1 |
| strings, square, saw, pad |     4 |

- No hole during the slide: the quietest consecutive 50 ms interval on the 0.7–3.9 grid is louder than 80% of the quietest corresponding interval of the low note held unchanged. Natural beating is allowed.

## Release, Stop and sustain

Unless noted, these are strings using the low and neighbouring holds above.

- Earliest release wins. A plain low note ending at 1.5 is louder than 0.01 at 1–1.5. Queue a change to MIDI 70, tone 1, level 1 at 1.6, then level 1 at 2.5; request ends in order 2, 1.5, 3; finally ask for level 1 and MIDI 40 at 1.7. All these pending and subsequent changes leave sound identical to the plain release within 1e-6 from 0 to 2.2 (not beyond: the filter tail can differ). Level at 2.3–4 is below 1/10,000 of the plain sounding level.
- Session Stop at 1.5 silences the low hold despite a scheduled level of 1 at 2.5, an end at 3 and a second hold of MIDI 60 waiting to start at 2. After Stop even a change on the original handle to level 1 and MIDI 60 at 2 cannot revive it; another request to hold MIDI 60 at 2 returns exactly null. Level at 1–1.5 exceeds 0.01; at 2.3–4 it is below 1/10,000 of that.
- An end at 0.5 before a MIDI 60 start at 1 gives exactly zero level throughout 0–4. In contrast, the neighbouring note held in a separate session of the **same synth** survives stopping the low note’s session at 1.5: at 3–3.9 pitch 62 is more than 50 times as strong as 50.
- Indefinite really means indefinite: for a low note without an end, level at 56–60 divided by level at 2–6 differs from 1 by less than 0.05. Piano, cello, flute and kick each decline the low hold with exactly null.
- For **each** of pad, organ, pipe, choir and voices, MIDI 57 from 0.1 to 2 at each tone 0, 0.25, 0.5, 0.75 and 1: brightness at 1–2 increases by strictly more than 2% at **every** adjacent step, and for **each** tone the level at 3.95–4 is below 1/1,000 of that at 1–2.

## Bloom: a changing chord keeps its vowel

Both choir and voices, 64 steps of glow only. The chord is A minor [57,60,64,67,71] up to step 48, then F [53,57,60,64,67]. Height coordinate y stays at 0.92 through step 16, falls linearly to 0.05 at step 32 and stays there.

- Four parts begin at time 0; the seventh, ninth and shimmer join. Exactly seven held parts in total, 21 oscillators. Each part has one starting pitch and one subsequent pitch change, and no end. No gap through the change: in 56 successive 125 ms windows starting at 0.8, every level after the first exceeds half its predecessor.
- Vowel bands are centred at 730, 1090, 2440 Hz for choir; 380, 820, 2500 Hz for voices. Each spans ±15% of its centre, level in dB of aggregate spectral power (3 Hz steps from the lower band edge, including the upper edge if reached). The top band relative to the bottom band at 4.8–5.9 is more than 6 dB higher than at 1–2. At 6.8–7.9 **each** band differs by less than 2 dB from that of a fully open (y=0.05) F held since time zero.
- Separate case: A minor throughout, y=0.4 until step 40 then 0.6. Six parts, exactly one end for the sixth (the ninth), none for the others. Over 0–9 the complete sound equals the other five parts plus the ninth alone within 1e-5 per sample. The isolated ninth at 6.2–8 is below 1/1,000 of its level at 3–5.

## Sweep: the filter, not a second instrument

16-step loop, 64 automation slots; host chord [62,65,69], pump 0 unless specified. Low is (y=0.75,x=0), high is (y=0.1,x=0). Top means RMS of the high-frequency component above roughly 2 kHz (two successive one-pole high-pass stages, from time zero).

- Held strings: high has more than 20 times the top of low at 1–4. With slots 0–31 low and 32–63 high in a repeating drawing, top at 3.4–3.9 exceeds **each** of 2.4–2.9 and 4.4–4.9 by over 20 times. Every 50 ms window on the 1–4 grid exceeds level 0.001. No oscillators on creation, exactly 12 across the whole five seconds, not 12 per loop. An empty sheet for five seconds has zero oscillators and exactly zero level.
- High with pump 1: at 2.01–2.04 level is less than one third of the unpumped high in that window. At 2.4–2.48 pumped level exceeds three times the ducked level. With y=0.1, x=0.5 and 20 steps scheduled, clearing at 2.4 leaves less than 1/10,000 as much level at 3.6–5 as at 1–2.4.
- Piano as beat strikes and snare as beat hits through Sweep: for each, high has over twice the top of low at 1–4. With high and 24 steps scheduled, pause and replace the session at 2.2 (5 ms stop fade). Level at 2.6–5 is below 1/10,000 of that at 1–2.2, despite pending beats.

## Filter routing

- Strings [62,65,69], velocity 0.3, starting together at 0.1 through a shared 900 Hz low-pass: level at 1–3 is strictly between 0.8 and 1.1 times the same chord played directly with default brightness and 4 s duration through a single filter-to-channel connection. No multiplied output.
- A filter follows its session replacement. MIDI 62 held from 0.1 through a default biquad. At 1 stop the session with a 5 ms fade and replace it on the same synth. Even with the old bus reopened to unity, an attempted old-session MIDI 80 strike (velocity 1, duration 1) at 1.1 through that filter must not come through. Reuse the filter for the new session’s held MIDI 62 at 1.5. Level at 1.3–1.5 is below 1% of the level at 0.5–1; level at 3–5 is below 1.05 times that of the new note alone, unfiltered.
- Two strings tracks at once in one session, MIDI 50 through 300 Hz and MIDI 69 through 6000 Hz, starting at 0.1: combined output equals the sum of their separate performances within 1e-5 per sample throughout 0–5.

## Drift: moving one stone

16-step loop playing, 50 ms lookahead. Two stones at (x,y)=(0.2,0.8) and (0.7,0.6) drive held strings. Press the first at 0.5; drag linearly to (0.6,0.2) with 20 moves at 50 ms intervals from 1.05 through 2, lift there, pause at 3.5.

- Both notes need the same oscillator count. The moving stone ends at a higher pitch. Its original pitch is more than five times as strong as its final pitch at 0.6–0.95 and the reverse holds at 2.8–3.4. Brightness more than doubles between those windows.
- The stationary stone’s final pitch equals its initial pitch and its brightness ratio differs from 1 by less than 0.5. For each note every 50 ms window on the 1–2 grid has positive level and the level at 4.5–5 is below 1/1,000 of its level at 0.6–3.4.
