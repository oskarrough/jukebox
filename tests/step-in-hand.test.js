import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { createTrack } from '../src/track/instrument.js'
import { createStepInHand } from '../src/play/step-in-hand.js'

const audio = new OfflineAudioContext(1, 1, 44100)
const newTrack = (name) => createTrack(name, 'steps', { audio, clock: { steps: 64 }, swing: 0, playNote() {} })
// A key where every row is a semitone, so a row is easy to read from a pitch.
const degree = (row, octave) => 60 + 12 * octave + row
const song = {}

// One track on Steps with a note on step 3, the player at it in four, and the note that step sounded.
function playing() {
	const track = newTrack('Track 1')
	const cells = () => track.surfaces.steps.surface.state.s
	cells()[3] = [5, 2, 7, 9]
	const at = { track, song, beats: 4, fits: true, stands: () => false }
	const hand = createStepInHand({ degree, now: () => at })
	const octave = track.surfaces.steps.params.octave + 1
	const sounded = (row) => ({ surface: 'steps', track, step: 3, beats: 4, over: song, midi: degree(row, octave) })
	return { track, cells, at, hand, sounded, pitch: (row) => degree(row, octave) }
}

test('↑ and ↓ move the step a played note came from, one row at a time, and nothing else about it', () => {
	const { cells, hand, sounded, pitch } = playing()
	const note = sounded(5)
	expect(hand.hold(note)).toBe(true)
	expect(hand.is(note)).toBe(true)
	expect(hand.nudge(1)).toBe(pitch(6))
	expect(hand.nudge(1)).toBe(pitch(7))
	// Without taking it in hand again: what it sounds on later passes is still its own.
	expect(hand.is({ ...note, midi: pitch(7) })).toBe(true)
	expect(hand.nudge(1)).toBe(pitch(8))
	expect(hand.nudge(-1)).toBe(pitch(7))
	expect(cells()[3]).toEqual([7, 2, 7, 9])
	expect(cells().filter(Boolean).length).toBe(1)
	// What sounded is the note's own, and stays.
	expect(note.midi).toBe(pitch(5))
})

test('the step stops at the top and bottom rows', () => {
	const { cells, hand, sounded, pitch } = playing()
	hand.hold(sounded(5))
	expect(hand.nudge(40)).toBe(pitch(14))
	expect(hand.nudge(-40)).toBe(pitch(0))
	expect(cells()[3][0]).toBe(0)
})

test('a stale note is not taken in hand: the step has moved or gone since it sounded', () => {
	const { cells, hand, sounded } = playing()
	const note = sounded(5)
	cells()[3][0] = 9
	expect(hand.hold(note)).toBe(false)
	cells()[3] = 0
	expect(hand.hold(note)).toBe(false)
	expect(hand.nudge(1)).toBe(null)
	// Erased while in hand: left alone, and put down.
	cells()[3] = [5, 2, 7, 9]
	expect(hand.hold(note)).toBe(true)
	expect(hand.valid()).toBe(true)
	cells()[3] = 0
	expect(hand.valid()).toBe(false)
	expect(hand.nudge(1)).toBe(false)
	expect(hand.held).toBe(null)
	expect(cells()[3]).toBe(0)
})

test('only the track under your hands moves', () => {
	const { track, cells, at, hand, sounded } = playing()
	const other = newTrack('Track 2')
	other.surfaces.steps.surface.state.s[3] = [5, 2, 7, 9]
	const note = sounded(5)
	at.track = other
	expect(hand.hold(note)).toBe(false)
	at.track = track
	expect(hand.hold(note)).toBe(true)
	// You turn to the other track with the first one's step still in hand.
	at.track = other
	expect(hand.nudge(1)).toBe(false)
	expect(hand.held).toBe(null)
	expect(cells()[3]).toEqual([5, 2, 7, 9])
	expect(other.surfaces.steps.surface.state.s[3]).toEqual([5, 2, 7, 9])
})

test('nor a step behind a kept loop, on another meter, over another song or under another surface', () => {
	for (const change of [
		({ at, track }) => (at.stands = (t) => t === track),
		({ at }) => (at.beats = 3),
		({ at }) => (at.fits = false),
		({ track }) => (track.instrument = track.instrument.change({ surface: 'drums' })),
	]) {
		const set = playing()
		const note = set.sounded(5)
		expect(set.hand.hold(note)).toBe(true)
		change(set)
		expect(set.hand.nudge(1)).toBe(false)
		expect(set.hand.hold(note)).toBe(false)
		expect(set.cells()[3]).toEqual([5, 2, 7, 9])
	}
	const { at, hand, sounded } = playing()
	const note = sounded(5)
	at.song = {}
	expect(hand.hold(note)).toBe(false)
})
