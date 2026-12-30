A live loop machine for a few friends and some strange instruments.

Try it on https://jam.0sk.ar

Jam is the multiplayer part of the [jukebox](../README.md): the same playing surfaces and many of the same sounds, on one loop you all share. It's a site of its own for now and can't open the jukebox's songs.

---

Everyone sits at one dial. A seat is a ring, a ring is an instrument. You draw and the drawing plays. The hand sweeps round them all on one shared clock. Robots are off unless you want help.

Four seats, room for anyone. Everyone else is a dot round the rim. While someone waits, a seat nobody has drawn on for two loops burns down like a candle and hands over to the first in line.

It is meant to be **malleable**. Press `d` and the machine opens up: tempo, meter, key and chords, which instrument sits in which ring and every one of its knobs. All of it changes live, mid-jam, for everyone. Controls aren't a developer backstage; they're part of the instrument.

And the instruments are **creative**, in the sense that each one is a different idea of what drawing a sound could mean. There are 15 across four groups (beat, low, chords, tune), with more to come.

## Words

- **seat**: a place at the machine.
- **ring**: what's drawn on the dial for a seat. Only a picture.
- **playing surface**: how you play it.
- **sound**: what you hear. Some are the jukebox's own.
- **instrument**: a playing surface plus a sound.
- **erase** rubs out under the pen; **wipe** clears your whole ring.
- **loud** is one note's level; **level** is an instrument's volume. **range** is pitch spread, **decay** is tail length.

## Play

In `jam/`, run `pnpm dev` and open <http://localhost:8000> to play across tabs.

[Run a relay](sync/README.md) to play across machines.

## Deploy

Run `pnpm run deploy` in `jam/`. Once the repo has a `CLOUDFLARE_API_TOKEN` secret, CI does it on every push to `main` that touches `jam/` or the jukebox sounds it plays.

## Inside

The machine is in [src/](src/); the way we work on it is in [AGENTS.md](AGENTS.md).

### Write an instrument

Run `pnpm new-instrument <name>`; see the [instrument contract](src/instruments/README.md).
