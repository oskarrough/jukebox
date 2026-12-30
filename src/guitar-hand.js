// The right hand of a flamenco guitarist: which string each note is on, and when each finger reaches it. The strings
// themselves are dsp/strings.blood. Only notes marked :picado, :thumb, :down or :up come here: guitar's, and cleanguitar's :down and :up, played with a pick.
import { dice } from './roof.js'

export const STROKES = ['picado', 'thumb', 'down', 'up']

const OPEN = [40, 45, 50, 55, 59, 64]

// Seconds between one string and the next, at a plain stroke. Measured at 5 to 12.5 ms for a pick on a nylon guitar at
// moderate tempo (Freire et al., Sound and Music Computing 2018, Table 6). Fingers flung out are assumed to be at the quick end.
export const SWEEP = { thumb: 0.009, down: 0.0055, up: 0.005 }
// A pick on an electric's light strings, and how hard it hits each of them in a strum: assumed, quicker than Freire's.
// Under :scrape it drags over every string on its way (dsp/cleanguitar.blood), so it takes as long as it drags: tuned.
const PICK = { sweep: 0.0035, scrape: 0.009, down: 0.9, up: 0.8 }
// How long a finger rests on a string before it lets go: assumed.
const TOUCH = { picado: 0.012, thumb: 0.012, down: 0.002, up: 0.002 }
// How hard each string is hit in a sweep, against a single note: tuned. The nail on its way back is lighter.
const SHARE = { thumb: 0.66, down: 0.62, up: 0.54 }

// A named chord as the left hand takes it near the nut: the bass on the lowest string that has it within four frets, then
// on every string above it the lowest note of the chord. A is x02220, E 022100. `chord` is { root, ivs, bass }.
export function grip({ root, ivs, bass }) {
	const pcs = new Set(ivs.map((iv) => (root + iv) % 12))
	const reach = (open, wanted) => {
		for (let m = open; m < open + 12; m++) if (wanted(m % 12)) return m
	}
	const low = bass ?? root
	const first = OPEN.findIndex((open) => reach(open, (pc) => pc === low) <= open + 4)
	return OPEN.slice(first).map((open, i) => reach(open, (pc) => (i ? pcs.has(pc) : pc === low)))
}

// The string for each note, from the low E at 0: one each, rising with the notes, wherever the hand has the least to
// stretch. A single note goes on the highest string that has it. Null when no hand could hold them.
export function stringsFor(notes) {
	if (notes.length === 1) {
		const s = OPEN.findLastIndex((open) => open <= notes[0])
		return s < 0 ? null : [s]
	}
	let best = null
	let least = Infinity
	const place = (k, from, taken, frets) => {
		if (k === notes.length) {
			const stopped = frets.filter(Boolean)
			const top = Math.max(0, ...stopped)
			const stretch = top - Math.min(top, ...stopped)
			// A gap in the middle has to be muted by a finger. Strings left out at either end cost nothing.
			const cost = stretch * 3 + top + 2 * (taken.at(-1) - taken[0] + 1 - taken.length)
			if (stretch <= 5 && cost < least) [best, least] = [taken, cost]
			return
		}
		for (let s = from; s < OPEN.length; s++) {
			const fret = notes[k] - OPEN[s]
			if (fret >= 0 && fret <= 19) place(k + 1, s + 1, [...taken, s], [...frets, fret])
		}
	}
	place(0, 0, [], [])
	return best
}

// Which string a ligado stays on, once `struck` (one note, or a strum) is ringing and the left hand plays `then` on it: the
// place in `struck` and the string, or null when no finger could. Under a chord it is the string nearest the first new note.
export function ligadoString(struck, then) {
	const fits = (from, s) => {
		const frets = [from, ...then].map((m) => m - OPEN[s])
		// Two fingers reach five frets. To and from the open string there is only one finger.
		return frets.every(
			(f, i) => f >= 0 && f <= 19 && (!i || (f !== frets[i - 1] && (!f || !frets[i - 1] || Math.abs(f - frets[i - 1]) <= 5))),
		)
	}
	if (struck.length === 1) {
		const s = OPEN.findLastIndex((_, s) => fits(struck[0], s))
		return s < 0 ? null : { i: 0, s }
	}
	const near = (i) => Math.abs(struck[i] - then[0])
	const strings = stringsFor(struck) ?? []
	const found = strings.map((s, i) => ({ i, s })).filter(({ i, s }) => fits(struck[i], s))
	return found.sort((a, b) => near(a.i) - near(b.i))[0] ?? null
}

// What to play for an event: a copy taken out of its ligado is that one note, cut from the string that was ringing.
export const handNotes = (ev) =>
	ev.slur ? ev.hand : ev.hand.map((n) => (n.hand.ligado ? { ...n, d: Math.min(n.d, (n.hand.skip ?? 0) + ev.d) } : n))

// To a fiftieth of a second, so that repeated strums can share their renders.
const tidy = (x) => Math.round(x * 50) / 50

// Adds to every marked event of one track, in order, what its fingers do: `hand` is a list of
// { m, at, d, vel, hand }, `at` in seconds after the event and `hand` what the string needs to know. A string rings until the next finger lands on it, or until its
// written end, whichever comes first.
export function playHands(events, capo, low = false, pick = false) {
	const slurs = [] // the notes of each ligado, and the string they are on
	const last = [] // by string: the note ringing there, and the event it belongs to
	events.forEach((ev, n) => {
		if (!ev.stroke) return
		const r = dice(n * 7919 + 17)
		const notes = ev.m
		const strings = stringsFor(notes.map((m) => m - capo(ev)))
		if (!strings) return
		// A stroke with ligados after it rings to the end of the last one, all its strings.
		const slurred = ev.slur?.i === 0 ? ev.slur.run.slice(1) : []
		const open = (m) => m - capo(ev)
		const left =
			slurred.length &&
			ligadoString(
				notes.map(open),
				slurred.map((e) => open(e.m[0])),
			)
		if (left && notes.length === 1) strings[0] = left.s
		const end = left ? slurred.at(-1) : ev
		const rings = end.t + end.d - ev.t
		const single = notes.length === 1
		const gap = single ? 0 : (pick ? (ev.scrape ? PICK.scrape : PICK.sweep) : SWEEP[ev.stroke]) / (0.55 + 0.5 * ev.vel)
		const order = notes.map((m, i) => ({ m, s: strings[i] }))
		if (ev.stroke === 'up') order.reverse()
		// No hand is a machine: a few milliseconds late, a shade harder or softer. Freire's players strayed by 11 ms or more on
		// their steadiest string (Table 2). Flamenco is stricter, so this stays under 8: tuned.
		let at = 0.004 * (r() + r())
		const touch = 0.96 + 0.08 * r()
		ev.hand = order.map(({ m, s }, i) => {
			if (i) at += gap * Math.abs(s - order[i - 1].s) * (0.85 + 0.3 * r())
			const share = single ? 1 : (pick ? PICK : SHARE)[ev.stroke] * (ev.stroke === 'up' ? 1 - 0.08 * i : 1)
			const note = {
				m,
				at,
				// A length written on the stroke is kept to a hundredth.
				d: ev.gated ? Math.round(rings * 100) / 100 : tidy(Math.max(0.02, rings)),
				vel: ev.vel * share * touch,
				hand: { open: OPEN[s], stroke: ev.stroke, mute: !!ev.mute, take: n % 2 },
			}
			if (low) note.hand.low = true
			if (ev.half) note.hand.half = true
			if (ev.scrape) note.hand.scrape = true
			if (left && s === strings[left.i]) {
				note.hand.ligado = slurred.map((e) => [
					Math.round((e.t - ev.t - at + 0.004 * r()) * 500) / 500,
					e.m[0],
					Math.round(e.vel * touch * 20) / 20,
				])
				slurs.push([slurred, note])
			}
			stop(s, ev.t + at - TOUCH[ev.stroke])
			last[s] = { note, t: ev.t + at }
			return note
		})
		// A thumb that plays one string comes to rest on the next.
		if (single && ev.stroke === 'thumb') stop(strings[0] + 1, ev.t)
	})
	// Started from the middle, a ligado is heard from there: the same string, already ringing.
	for (const [notes, { m, d, vel, hand }] of slurs)
		notes.forEach((ev, i) => (ev.hand = [{ m, at: 0, d, vel, hand: { ...hand, skip: hand.ligado[i][0] } }]))
	function stop(s, t) {
		const ringing = last[s]
		if (!ringing) return
		// A stroke straight after this one lets the string ring on until it gets there; a rest in between has already stopped it.
		const left = t - ringing.t
		if (left < ringing.note.d + 0.05) ringing.note.d = tidy(Math.max(0.02, left))
		last[s] = null
	}
}

// Which strings each golpe shakes: those a stroke before it left ringing, as [note, seconds until a finger stops it].
export function shakeStrings(golpes, strokes) {
	for (const golpe of golpes) {
		const ringing = strokes.flatMap((ev) =>
			(ev.hand ?? [])
				.filter((n) => !n.hand.mute && ev.t + n.at < golpe.t - 0.01 && ev.t + n.at + n.d > golpe.t + 0.04)
				.map((n) => {
					// Under a ligado the string is as long as the left hand has it by now.
					const m = n.hand.ligado?.findLast(([at]) => ev.t + n.at + at <= golpe.t)?.[1] ?? n.m
					return [m, tidy(Math.min(1.5, ev.t + n.at + n.d - golpe.t))]
				}),
		)
		if (ringing.length) golpe.shakes = ringing
	}
}
