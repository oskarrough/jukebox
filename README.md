# Jukebox

A program for making music and sounds in the browser. Oskar makes the music for his games with it, and a song can be as short as a sound effect.

Play it by drawing on a surface, such as six guitar strings or a grid of steps, or by writing a score as plain text. Both work on the same song and clock, and you can switch between them while it plays.

Its best instruments are simulated from physics: a string, a reed or a drumhead, and what your hand or breath does to it. The rest are synths. There are no recordings in it.

To play with other people, open [Jam](jam/README.md), the multiplayer part: the same surfaces and many of the same sounds, on one loop you all share. It's a site of its own for now and can't open the jukebox's songs.

## Try it

- Draw: open [jukebox.0sk.ar](https://jukebox.0sk.ar), swipe across the strings and press Play. For a head start, press Tools, then Try an example.
- Write: open [Midnight Octet](https://jukebox.0sk.ar/song/midnight-octet), press Play and change a note in the score.
- Play together: open [jam.0sk.ar](https://jam.0sk.ar) with a friend.

To run it yourself, with [Bun](https://bun.sh):

```sh
bun install
bun run dev                          # http://localhost:5173, with Jam at /jam
bun test                             # every song and the playback rules
bun run check                        # lint, formatting and song names
bun run render drip --seconds 10     # a song or sound as a WAV, in music/renders/ (needs Node 22+)
```

## Where things are

- [music/](music/): the songs, one text file each. How to write one is in the [compose-song skill](.agents/skills/compose-song/SKILL.md), and everything a score can say in the [format reference](.agents/skills/compose-song/reference.md).
- [docs/music.md](docs/music.md): what the words mean, how each surface plays, and what's unfinished.
- [docs/loopjam.md](docs/loopjam.md): how scores, loopjams, tracks and the table fit together, and what's still planned.
- [docs/sounds.md](docs/sounds.md): adding or improving a sound.
- [docs/use-in-a-game.md](docs/use-in-a-game.md): playing the songs in your own game.
- [docs/code.md](docs/code.md): where the code lives, browser tests, and opening the dev server on your phone.
- [docs/leading.md](docs/leading.md): leading others who make music here.
- [AGENTS.md](AGENTS.md): working on this repo, for agents and people, landing and deploying included.

## Licence and credits

The score format, synth and piano roll started from Simon Willison's [Scrimshaw Jukebox](https://tools.simonwillison.net/scrimshaw-jukebox), under the Apache License 2.0; the changes since are Oskar's. [LICENSE](LICENSE) is that licence, and it covers the jukebox, not `jam/`. The jukebox began inside [NK GTA](https://github.com/oskarrough/nkgta), and many of its songs were written for that game or for Ekko. Some say in their `about` line which music they're after.
