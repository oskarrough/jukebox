// The jukebox's own sounds (../src/synth.js in the repo), played into a seat.
// sound(name, trimDb) is fn(ctx, midi, time, dur, vel): one note of that sound into ctx.out.
//
// The path below climbs out of jam/ on purpose. On disk, and on the jukebox's dev server, that's the real file.
// Where jam/ is the site's root the URL can't climb further and lands on /src/synth.js, which the servers and
// the deploy fill from the jukebox (scripts/lib/files.js).

let play = null
let strike = null
// Loaded beside the page, not before it: it's half as big as Jam, and nothing sounds until a tap.
export const ready = import('../../../../src/synth.js').then((synth) => {
	play = synth.playSound
	strike = synth.strikeHat
})
ready.catch((e) => console.error('no jukebox sounds: serve jam/ with `pnpm dev`', e))

export const sound =
	(name, db = 0) =>
	({ audio, out }, midi, t, d, vel) => {
		try {
			play?.(audio, out, name, { midi, t, d, vel, db })
		} catch (e) {
			console.warn(name, e)
		}
	}

// The seat's output identifies its own pair. Send strikes, not rendered hits.
export const hat = ({ audio, out }, time, velocity, open = false, pressure = 1) =>
	strike?.(audio, out, time, velocity, open ? 'open' : 'closed', pressure)
