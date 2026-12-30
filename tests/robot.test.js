// A robot's part, worked out from the motif and the turn. Silent: offline contexts that only write notes down.
import { expect, test } from 'bun:test'
import { OfflineAudioContext } from 'node-web-audio-api'
import { kit } from '../src/surfaces/lib/kit.js'
import { drawingTime, stepDrawing } from '../src/play/backings.js'
import { createTrack } from '../src/track/instrument.js'
import { applySeatSnapshot, seatSnapshot } from '../src/track/recovery.js'
import { emptySeat, playRobot, readMotif, robotNotes, robotSeat } from '../src/play/robot.js'

function room(beats = 4) {
	const audio = new OfflineAudioContext(1, 1, 44100)
	Object.assign(kit(audio).key, { root: 'A', scale: 'minor pent' })
	const clock = { ...drawingTime({ tempo: 120, beats, barDur: beats / 2 }), startTime: 0, playing: false, now: () => 0, pos: () => 0 }
	const strings = () => ({ chord: 'Am', midi: [45, 52, 57, 60, 64, 69], left: 64 })
	const chord = () => ({ chord: 'Am', tones: [57, 60, 64, 67, 71] })
	const played = []
	const track = (surface) => createTrack('Track', surface, { audio, clock, strings, chord, playNote: (n) => played.push(n) })
	const listen = (t) => {
		played.length = 0
		for (let tick = 0; tick < clock.ticks; tick++) stepDrawing(clock, tick, t.active)
		return played.map(({ time, midi, row }) => [Math.round((clock.tickAt(time) * clock.gridSteps) / clock.ticks), midi ?? row])
	}
	return { audio, clock, strings, chord, track, listen }
}
const riff = (notes, steps = 64) => ({ riff: Array.from({ length: steps }, (_, i) => notes[i] ?? '.').join(''), ink: '0'.repeat(steps) })
const line = { 0: 0, 6: 2, 12: 4, 16: 3, 28: 1, 32: 2, 44: 4, 56: 0 }

test('a robot plays your motif as it is, in another octave, then comes back to it every fourth turn', () => {
	const r = room()
	const you = r.track('bass')
	you.active.surface.setState(riff(line))
	const motif = readMotif(you, r)
	expect(motif.notes.map(([s]) => s)).toEqual(Object.keys(line).map(Number))
	const robot = r.track('steps')
	expect(applySeatSnapshot(robot, structuredClone(robotSeat(motif, 5, r)))).toBe(true)
	const yours = r.listen(you)
	const turns = Array.from({ length: 9 }, (_, i) => {
		playRobot(robot, 5 + i, 64)
		return r.listen(robot)
	})
	for (const i of [0, 4, 8]) {
		expect(turns[i].map(([s]) => s)).toEqual(yours.map(([s]) => s))
		const apart = new Set(turns[i].map(([, m], k) => m - yours[k][1]))
		expect(apart.size).toBe(1)
		expect([...apart][0] % 12).toBe(0)
		expect([...apart][0]).toBeGreaterThanOrEqual(12)
	}
	for (const i of [1, 2, 3, 5, 6, 7]) expect(turns[i]).not.toEqual(turns[0])
	// It never plays more than you did, and half of a turn is yours alone twice in eight.
	for (const turn of turns) expect(turn.length).toBeLessThanOrEqual(yours.length)
	expect(turns[6].every(([s]) => s < 32)).toBe(true)
	expect(turns[3].every(([s]) => s >= 32)).toBe(true)
	expect(turns[3].at(-1)[1]).toBe(turns[0][0][1])
	// Every browser works out the same part.
	expect(robotNotes(robot.robot, 7)).toEqual(robotNotes(structuredClone(robot.robot), 7))
})

test('a short motif leaves every other time round to you, swing and fog aside', () => {
	const r = room()
	const you = r.track('steps')
	const s = Array(16).fill(0)
	s[0] = [5, 1, 7, 9]
	s[7] = [7, 1, 7, 1]
	you.active.surface.setState({ v: 2, len: 16, s })
	you.active.params.swing = 0.5
	const motif = readMotif(you, r)
	expect(motif.notes.map(([step]) => step)).toEqual([0, 7, 16, 23, 32, 39, 48, 55])
	expect(robotNotes({ from: 0, motif }, 0).map(([step]) => step)).toEqual([0, 7, 32, 39])
	// Reading it left your drawing alone.
	expect(you.active.surface.state.s[7][3]).toBe(1)
})

test('a robot can pick up every surface but Scribble', () => {
	const r = room()
	for (const id of Object.keys(r.track('steps').surfaces)) {
		const you = r.track(id)
		expect(readMotif(you, r)).toBe(null)
		you.active.example()
		const motif = readMotif(you, r)
		if (id === 'scribble') {
			expect(motif).toBe(null)
			continue
		}
		expect(motif.notes.length).toBeGreaterThan(0)
		const seat = robotSeat(motif, 0, r)
		const robot = r.track('steps')
		for (let turn = 0; turn < 8; turn++) {
			expect(applySeatSnapshot(robot, structuredClone(seat))).toBe(true)
			playRobot(robot, turn, 64)
			expect(r.listen(robot).length).toBeGreaterThan(0)
			// What it leaves behind has to survive the trip to the room and back.
			expect(applySeatSnapshot(r.track('steps'), structuredClone(seatSnapshot(robot)))).toBe(true)
		}
	}
})

test('in three a robot plays too, and leaves an empty seat when sent away', () => {
	const r = room(3)
	const you = r.track('bass')
	you.active.surface.setState(riff({ 0: 0, 5: 3, 14: 5, 40: 2 }, 48))
	const seat = robotSeat(readMotif(you, r), 0, r)
	const robot = r.track('steps')
	expect(applySeatSnapshot(robot, structuredClone(seat))).toBe(true)
	expect(r.listen(robot).map(([s]) => s)).toEqual([0, 5, 14, 40])
	expect(applySeatSnapshot(robot, structuredClone(emptySeat(robot, r)))).toBe(true)
	expect(robot.robot).toBe(null)
	expect(r.listen(robot)).toEqual([])
})

test('a broken robot from the room leaves an ordinary drawing', () => {
	const r = room()
	const you = r.track('bass')
	you.active.surface.setState(riff(line))
	const seat = robotSeat(readMotif(you, r), 0, r)
	const robot = r.track('steps')
	for (const bad of [{ from: 0 }, { from: 0, motif: { drums: false, steps: 64, notes: [[70, 0, 1]] } }, 'robot']) {
		expect(applySeatSnapshot(robot, { ...structuredClone(seat), robot: bad })).toBe(true)
		expect(robot.robot).toBe(null)
	}
})
