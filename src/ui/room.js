// An experiment, on the dev server only: the score sits in a Jam room without a seat. The room's clock is
// the only one, so the looped pattern plays on the room's bar lines; the score's chord row is the room's
// harmony, landing on the next bar the way a chord rolled on Jam's eye does. Nothing else travels: no
// text, no notes, no sound. Each tab still plays only what it has, so this shares no backing.
//
// It joins only a room named test-…, over Jam's own tab-to-tab transport (a BroadcastChannel), and only
// says what Jam's loop can hold exactly: four bars of 4/4, one triad of the key per bar. Anything else is
// held: the room keeps the last harmony it was given.
//
// A test can have it sit in the room over a relay instead, to play with a Jam page as two machines would:
// the dev server it starts is given VITE_JAM_TEST_RELAY, a relay on that same machine. No address in a
// link can do that, and no dev server started the ordinary way has it set.
import { ROOTS, triadOf } from '../../jam/src/instruments/lib/kit.js'

export const ROOM_NAME = /^test-[a-z0-9-]{1,40}$/
// A relay the room may be reached over: one on this machine, by name or by number, and nothing else.
const LOOPBACK = /^ws:\/\/(localhost|127\.0\.0\.1):\d{2,5}\/?$/
// What VITE_JAM_TEST_RELAY asks for: { url } of a relay on this machine, { tabs: true } when it isn't
// set, or { refused } with what it said.
export function relayOf(asked) {
	if (asked == null || asked === '') return { tabs: true }
	return LOOPBACK.test(asked) ? { url: asked } : { refused: String(asked) }
}
const BARS = 4
const BEATS = 4
// Jam's two moods a score's key can name; their seven triads are the major and natural minor key's own.
const SCALE = { major: 'major pent', minor: 'minor pent' }
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
// A triad as its three pitch classes, counted from its root.
const TRIAD = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6] }
const mod12 = (n) => ((n % 12) + 12) % 12
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The loop's harmony a looped pattern is, exactly: { ok: true, tempo, root, scale, chords } with one
// degree (0 to 6) per bar, or { ok: false, why }. `song` is the pattern compiled alone.
export function harmonyOf(song) {
	const no = (why) => ({ ok: false, why })
	const secs = song?.loop?.sections ?? []
	if (!song || song.errors?.length) return no('the score has a mistake')
	if (song.intro.dur || secs.length !== 1) return no('one looped pattern, played once')
	const [sec] = secs
	if (sec.trans) return no('a transposed pattern')
	if (sec.bars !== BARS || sec.beats !== BEATS) return no('four bars of four beats')
	if (!song.key) return no('a key written in the head')
	const root = Object.keys(ROOTS).find((k) => ROOTS[k] % 12 === song.key.pc)
	const scale = SCALE[song.key.minor ? 'minor' : 'major']
	const barSteps = sec.beats * sec.steps
	const chords = []
	for (let bar = 0; bar < BARS; bar++) {
		const at = bar * barSteps
		const here = (sec.chords ?? []).filter((c) => c.step < at + barSteps && c.step + c.len > at)
		if (here.length !== 1) return no(here.length ? `two chords in bar ${bar + 1}` : `no chord in bar ${bar + 1}`)
		const sym = here[0].sym
		const m = /^([A-G])(#|b)?(m|dim)?$/.exec(sym)
		if (!m) return no(`${sym} is more than a triad`)
		const pc = PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)
		const want = TRIAD[m[3] ?? ''].map((i) => mod12(pc + i))
		// The degree whose triad in Jam is these same three notes, root first.
		const deg = [0, 1, 2, 3, 4, 5, 6].find((d) => same(triadOf({ root, scale }, d).map(mod12), want))
		if (deg === undefined) return no(`${sym} is not a triad of ${song.key.name}`)
		chords.push(deg)
	}
	return { ok: true, tempo: sec.tempo, root, scale, chords }
}

// Whether a room's loop is one the score can sit on: its bars and tempo, which stay the room's.
export const fits = (loop, h) => !!loop && loop.bars === BARS && loop.beatsPerBar === BEATS && loop.bpm === h.tempo

// What the score would say to the room now, or null to stay quiet. `was` is the harmony the score last
// had while joined: an edit that leaves it as it was says nothing, so it never takes back a chord
// someone rolled on the eye since.
export function patchFor(h, was, loop) {
	if (!h.ok || !fits(loop, h)) return null
	const next = { root: h.root, scale: h.scale, chords: h.chords }
	if (was && same(next, { root: was.root, scale: was.scale, chords: was.chords })) return null
	return next
}

// Sits in room `name`. `resync()` is called when the bar lines moved under a playing score.
// Returns null for a name that isn't a test room.
export async function joinRoom(name, { resync }) {
	if (!ROOM_NAME.test(name)) {
		console.warn(`room: "${name}" is not a test room (test-…); not joining`)
		return null
	}
	const relay = relayOf(import.meta.env?.VITE_JAM_TEST_RELAY)
	if (relay.refused) {
		console.warn(`room: "${relay.refused}" is not a relay on this machine; not joining`)
		return null
	}
	const seat = { room: name, name: '', seat: 'out' }
	const transport = relay.url
		? (await import('../../jam/sync/sync.js')).createTransport({ url: relay.url, ...seat })
		: (await import('../../jam/src/transport/local.js')).createLocalTransport(seat)
	const { clock } = transport
	let welcomed = false
	let was = null
	let last = { ok: false, why: 'nothing offered yet' }
	let sent = 0
	let current = null

	// The score as it stands (the looped pattern, compiled alone; null when the whole song plays).
	function offer(song) {
		current = song
		last = song ? harmonyOf(song) : { ok: false, why: 'loop one pattern' }
		if (!welcomed || !last.ok) return
		if (!was) {
			// The first good harmony since joining. Alone in a room nobody has played in, the score sets it
			// up, tempo and all; with anyone here it listens until its own chords change.
			was = last
			if (transport.peers.length > 1) return
			transport.setLoop({ bpm: last.tempo, beatsPerBar: BEATS, bars: BARS, root: last.root, scale: last.scale, chords: last.chords })
			sent++
			return
		}
		// An edit made while the score doesn't fit the room waits, and goes with the next edit once it does.
		if (!fits(clock.latestLoop(), last)) return
		const patch = patchFor(last, was, clock.latestLoop())
		was = last
		if (!patch) return
		// The loop that's coming, whole: a patch lands on the playing loop, so one field alone would drop
		// a tempo someone changed this bar.
		const { origin: _, ...coming } = clock.latestLoop()
		transport.setLoop({ ...coming, ...patch })
		sent++
	}

	// How far `context`'s clock is ahead of the page's, in seconds, as lately measured. The audio clock
	// moves a block at a time, so one reading is off by up to a block; the middle of the last two seconds
	// isn't, and still follows the two clocks drifting apart.
	const lead = []
	function leadOf(context) {
		const now = context.currentTime - performance.now() / 1000
		const middle = () => lead.toSorted((a, b) => a - b)[lead.length >> 1]
		// suspended and resumed, or another context: start over
		if (lead.length && Math.abs(now - middle()) > 0.1) lead.length = 0
		lead.push(now)
		if (lead.length > 40) lead.shift()
		return middle()
	}

	// When the pattern's first bar would have begun on `context`'s clock, were it always playing on the
	// room's bar lines; null while the score doesn't fit the room, and then it plays on its own.
	function anchor(context) {
		const loop = clock.loopAt()
		if (!welcomed || !last.ok || !fits(loop, last)) return null
		return leadOf(context) + clock.toLocal(loop.origin) / 1000
	}

	transport.on('welcome', () => {
		welcomed = true
		offer(current)
		resync()
	})
	transport.on('loop', () => resync())
	console.info(
		`room ${name}: an experiment. The clock and the chord row are shared ${relay.url ? `over the test relay at ${relay.url}` : 'between tabs of this browser'}; sound is not.`,
	)

	return {
		name,
		transport,
		offer,
		anchor,
		status: () => ({
			welcomed,
			peers: transport.peers.length,
			sent,
			harmony: last,
			loop: clock.loopAt(),
			synced: welcomed && last.ok && fits(clock.loopAt(), last),
			relay: relay.url ?? null,
		}),
		close: () => transport.close(),
	}
}
