// A robot plays the motif you hand it on an instrument of its own, changes it a little each time round and
// comes back to it. Nothing here is random and nothing is sent while it plays: a seat keeps the motif and the
// turn it started on, and every browser in the room works out the same part from the clock.
//
// robot = { from, motif: { drums, steps, notes: [[step, pitch, velocity], …] } }
//   steps  the sixteenths in four bars; pitch is a scale degree, or a row on Drums (0 is the bottom)
import { kit } from '../surfaces/lib/kit.js'
import { stepDrawing } from './backings.js'
import { createTrack, sounds } from '../track/instrument.js'
import { applySeatSnapshot, seatSnapshot } from '../track/recovery.js'

const OCTAVE = 5 // both scales a drawing uses have five notes
const MOST = 32 // notes in four bars, as many as Bell has marbles
const MOST_HITS = 96
// Of its sound's usual level, so it sits under you. Its hand drums are softer than a kit to begin with.
const LEVEL = 0.5
const HIT_LEVEL = 0.8
const HIGHER = 2
const mod = (a, n) => ((a % n) + n) % n
const inOrder = (notes) => notes.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])

// How strongly a step sits in its bar: the bar line, a beat, an eighth, a sixteenth.
const weight = (step, bar) => (step % bar === 0 ? 3 : step % 4 === 0 ? 2 : step % 2 === 0 ? 1 : 0)
function strongest(notes, bar, most) {
	const keep = new Set(notes.toSorted((a, b) => weight(b[0], bar) - weight(a[0], bar) || a[0] - b[0]).slice(0, most))
	return notes.filter((n) => keep.has(n))
}

// How many bars go by before it comes round again: 1, 2 or 4. A beat with a fill at the end still repeats.
function repeats({ notes, steps }) {
	const at = new Set(notes.map(([s, p]) => `${s} ${p}`))
	const again = (bars) => notes.filter(([s, p]) => at.has(`${(s + (bars * steps) / 4) % steps} ${p}`)).length
	return [1, 2].find((bars) => again(bars) >= 0.75 * notes.length) ?? 4
}

const changes = {
	// A motif shorter than four bars leaves every other time round to you.
	theme(motif) {
		const bars = repeats(motif)
		const bar = motif.steps / 4
		return motif.notes.filter(([s]) => Math.floor(s / bar / bars) % 2 === 0)
	},
	thinner(motif) {
		const notes = changes.theme(motif)
		return strongest(notes, motif.steps / 4, Math.ceil(notes.length / 2))
	},
	// A drum has nothing higher to go to, so it moves in time instead.
	higher: (motif) => (motif.drums ? changes.later(motif) : changes.theme(motif).map(([s, p, v]) => [s, p + HIGHER, v])),
	later(motif) {
		const by = motif.steps === 48 ? 4 : motif.steps / 8
		return changes.theme(motif).map(([s, p, v]) => [(s + by) % motif.steps, p, v])
	},
	opening: ({ notes, steps }) => notes.filter(([s]) => s < steps / 2),
	// Leaves you the first half, then plays the opening back and ends on the note it began with.
	answer(motif) {
		const call = changes.opening(motif)
		return call.map(([s, p, v], i) => [s + motif.steps / 2, i === call.length - 1 && !motif.drums ? call[0][1] : p, v])
	},
}
const FORM = ['theme', 'thinner', 'higher', 'answer', 'theme', 'later', 'opening', 'answer']

// What it plays on a turn of four bars. Asked part way through a turn, it plays the motif until the next one.
export function robotNotes({ from, motif }, turn) {
	const n = turn - from
	const notes = changes[n === -1 ? 'theme' : FORM[mod(n, FORM.length)]](motif)
	return inOrder(notes.length ? notes : changes.theme(motif))
}

// Listens to one turn of a track's drawing, whichever surface it's on. Null if there's nothing to pick up.
export function readMotif(track, { audio, clock, strings, chord }) {
	const { surface } = track.instrument
	if (surface === 'scribble') return null // grains of one sound, not notes
	const played = []
	const still = { ...clock, startTime: 0, playing: false, now: () => 0, pos: () => 0 }
	const ear = createTrack('Robot', surface, { audio, clock: still, strings, chord, playNote: (note) => played.push(note) })
	if (!applySeatSnapshot(ear, structuredClone(seatSnapshot(track)))) return null
	// Fog leaves notes out by chance. The robot learns them all.
	if (surface === 'steps') for (const cell of ear.active.surface.state.s) if (cell) cell[3] = 9
	for (let tick = 0; tick < still.ticks; tick++) stepDrawing(still, tick, ear.active, track.bars ?? 4)

	const steps = still.gridSteps
	const drums = played.some((note) => note.row !== undefined) || ear.instrument.sound().drum
	const { degree } = kit(audio)
	const heard = new Map()
	for (const note of played) {
		// A flute hands over a whole breath at once.
		for (const { at = 0, midi } of note.notes ?? [note]) {
			// Swing pushes a note at most half a step late. It still belongs to the step it left.
			const step = Math.floor((still.tickAt(note.time + at) * steps) / still.ticks + 0.45) % steps
			const pitch = drums ? (note.row ?? 1) : nearest(midi, degree)
			const velocity = Math.min(1, +(note.velocity ?? 0.6).toFixed(2))
			// Of a chord it picks up the top note, so it plays a line and not a second accompaniment.
			const key = drums ? `${step} ${pitch}` : step
			if (!heard.has(key) || heard.get(key)[1] < pitch) heard.set(key, [step, pitch, velocity])
		}
	}
	if (!heard.size) return null
	return { drums, steps, notes: strongest(inOrder([...heard.values()]), steps / 4, drums ? MOST_HITS : MOST) }
}

function nearest(midi, degree) {
	let best = 0
	for (let d = -30; d <= 40; d++) if (Math.abs(degree(d) - midi) < Math.abs(degree(best) - midi)) best = d
	return best
}

// Moves the whole line by octaves to where most of it fits, with room to go higher. Only what still sticks out folds.
function fit(notes, motif, top) {
	const pitches = motif.notes.map(([, p]) => p)
	const cost = (by) =>
		pitches.reduce((sum, p) => sum + (p + by < 0 || p + by > top - HIGHER ? 100 : 0) + Math.abs(p + by - (top - HIGHER) / 2), 0)
	let by = 0
	for (let k = -8; k <= 8; k++) if (cost(k * OCTAVE) < cost(by)) by = k * OCTAVE
	return notes.map(([s, p, v]) => {
		const at = p + by
		return [s, at > top ? top - mod(top - at, OCTAVE) : at < 0 ? mod(at, OCTAVE) : at, v]
	})
}

const write = {
	bass(notes, motif) {
		const cells = Array(motif.steps).fill('.')
		for (const [s, p] of fit(notes, motif, 7)) cells[s] = p
		return { riff: cells.join(''), ink: '0'.repeat(motif.steps) }
	},
	bell: (notes, motif) => ({
		marbles: fit(notes, motif, 9)
			.map(([s, p]) => `${+(s / motif.steps).toFixed(4)},${+(p / 9).toFixed(3)},0,0`)
			.join(';'),
	}),
	drums(notes, { steps }) {
		const hits = Array(steps).fill(0)
		const vel = hits.map(() => [6, 6, 6])
		for (const [s, row, v] of notes) {
			hits[s] |= 1 << row
			vel[s][row] = Math.max(1, Math.min(9, Math.round((v - 0.2) * 10)))
		}
		return { hits, vel }
	},
}

// Draws the robot's part for this turn on its track. A motif in another meter rests.
export function playRobot(track, turn, steps) {
	const { motif } = track.robot
	const notes = motif.steps === steps ? robotNotes(track.robot, turn) : []
	track.active.surface.setState(write[track.active.id](notes, { ...motif, steps }))
}

// It stays out of your register: a low instrument under a high motif, a high one over a low motif.
// Bell can't play in three.
function robotInstrument(motif, { audio, clock }, taken) {
	if (motif.drums) return { surface: 'drums', sound: null, rows: ['tumba', 'conga', 'shaker'] }
	const pitches = motif.notes.map(([, p]) => p).toSorted((a, b) => a - b)
	const low = clock.page || kit(audio).degree(pitches[pitches.length >> 1]) >= 64
	const choices = low ? ['marimba', 'rhodes', 'pizz'] : ['vibes', 'celesta', 'harp']
	return { surface: low ? 'bass' : 'bell', sound: choices.find((s) => !taken.includes(s)) ?? choices[0], octave: low ? 1 : -1 }
}

// A seat with a robot in it, as the room keeps it. `taken` are the sounds already round the table.
export function robotSeat(motif, from, { audio, clock }, taken = []) {
	const { surface, sound, rows, octave } = robotInstrument(motif, { audio, clock }, taken)
	const track = createTrack('Robot', surface, { audio, clock, playNote() {} })
	if (octave !== undefined) track.active.params.octave = octave
	track.robot = { from, motif }
	playRobot(track, from, clock.gridSteps)
	const { vol } = sounds.find((v) => v.inst === (sound ?? rows[1]))
	const seat = seatSnapshot(track)
	return { ...seat, sound, rows: rows ?? seat.rows, level: +(vol * (motif.drums ? HIT_LEVEL : LEVEL)).toFixed(2), robot: track.robot }
}

// The same seat once it has left. `robot` stays, as null: it tells the room whose edit this is.
export function emptySeat(track, { audio, clock }) {
	const blank = createTrack('Robot', track.active.id, { audio, clock, playNote() {} })
	const { vol } = track.instrument.sound()
	return { ...seatSnapshot(track), level: Math.min(1, vol), state: seatSnapshot(blank).state, robot: null }
}
