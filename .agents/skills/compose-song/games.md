# Songs for the games

For music a game plays: NK GTA's radios, bars and cars, and Dodgethis (also called Ekko). Everything in [SKILL.md](SKILL.md) still holds, except that these can be longer and may use any sound in `src/instruments.js`.

## What makes a good game loop

- The hook in the first bar or two: a player walks past a radio in seconds.
- Games join songs mid-loop, since radios don't wait for you, so the loop has to stand alone. The intro is a treat for whoever hears the start.
- It has to survive a hundred repeats: vary it with `from` patterns (a fill, a break, a track dropping out), and no big ending at the seam back to the top.
- One to two minutes of loop: bars × beats × 60 / tempo seconds.
- Heard through distance and walls, a clear bass and a clear tune beat a dense middle.

Some older songs came before this advice: `a100`, `buschkrugallee`, `grenzallee`, `karl-marx-strasse`, `richardstr` and `weichselplatz` have no intro; `hasenheide`, `hermannplatz`, `konvoi`, `ringbahn`, `sonnenallee`, `sonnenallee-bei-nacht` and `weserstrasse` loop in about 30 seconds. Learn their bars, not their shape.

## Balance

- With a kick and a sub (techno, trap, amapiano, reggaeton), bass and kick take the biggest shares. In Hermannstraße um drei the bass is about half and the kick a fifth. That's the style; leave it.
- The tune still has to carry through a wall. A starting point: the hook part 4 to 6 dB under the bass in solo RMS. Earlier composers settled on that without ears, so treat it as a guess.
- A song far off −14 to −18 dBFS RMS jumps out of the radio next to the others.

To hear it the way a game places it, open the song's page with `?kind=radio&d=10`.

## Placing it in NK GTA

- No `game` line means NK GTA. `tags nkgta`: every song has a tag, to find it by in the list.
- `street Sonnenallee`: Spätis, bars, windows and cars on that street usually play it.
- `at spaeti bar doener imbiss cafe feld autoradio`: kinds of place. `autoradio` is your own car radio, `feld` an open field like Tempelhof. Words the game doesn't know yet, like `markt`, wait harmlessly.

## A song for Dodgethis

- `game dodgethis` and `tags dodgethis`.
- The game plays one song per scene and starts it from the top, so its intro is heard: `dodgethis-theme` on the splash and in the lobby, and each map's own song during a match. A new song only plays once Dodgethis names it, so say in `about` which scene or map it's for.
- It plays quietly under the sound effects, and fights duck it: in a match, sound is information. Keep the tune and groove clear and leave hits, casts and rising swooshes to the game.
- The sound, from Dodgethis's `docs/sound.md`: warm and analog with toy sparkle, after Azymuth and Yellow Magic Orchestra (Rhodes, fretless, moog, real-feeling drums, chip arpeggios, vibes). Anticipation, not tension. Never cheap-cute. Lobby about 112 BPM, match about 120, clutch about 138.
- The four in the game have an intro of 7 to 17 seconds and a loop of 70 to 85 from four to six patterns (`loop A A2 B A2 C`); the map songs bring the main theme back in their break.
- Clutch, victory and defeat have no songs yet; the game still plays its old built-in tunes there. Victory and defeat want stings under 10 seconds; nothing more is decided.
