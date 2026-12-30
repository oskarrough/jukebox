// What a robot makes of a motif, without a browser: the motif once, then eight turns of the robot's.
//   node scripts/render-robot.js [--with-you] [surface 'state as JSON']
// Prints notes and levels turn by turn and writes music/renders/robot-<surface>.wav. --with-you keeps the motif
// going underneath, as it would in a room.
import { mkdir, writeFile } from 'node:fs/promises'
import { OfflineAudioContext } from 'node-web-audio-api'
import { fromMidi } from '../src/key.js'
import { kit } from '../src/surfaces/lib/kit.js'
import { createSynth } from '../src/synth.js'
import { loopScore } from '../src/loopjam/loopjam.js'
import { drawingTime, loadBacking, stepDrawing, WHOLE } from '../src/play/backings.js'
import { bloomChord, createTrack } from '../src/track/instrument.js'
import { applySeatSnapshot } from '../src/track/recovery.js'
import { playRobot, readMotif, robotSeat } from '../src/play/robot.js'
import { strumStrings } from '../src/strum/strum.js'
import { measure, wav } from './render.js'

const RATE = 44100
const TURNS = 8
const args = process.argv.slice(2)
const withYou = args[0] === '--with-you' && !!args.shift()
const riff = '4...5.7.....5...4.....2.........4...5.7.....5...2...4...0.......'
const [surface = 'bass', state = JSON.stringify({ riff, ink: '0'.repeat(64) })] = args

const on = loadBacking(loopScore(), WHOLE)
const grid = drawingTime(on.sections[0], on)
const dur = grid.tickTime(grid.ticks)
const audio = new OfflineAudioContext(2, Math.ceil((dur * (TURNS + 1) + 2) * RATE), RATE)
Object.assign(kit(audio).key, { root: 'A', scale: 'minor pent' })
const clock = { ...grid, startTime: 0, playing: false, now: () => 0, pos: () => 0 }
const strings = strumStrings(on.sections, on.loopAt)
const context = { audio, clock, strings, chord: (step) => bloomChord(strings(step), on.song.key) }

const played = []
const track = (id) => createTrack('Track', id, { ...context, playNote: (n) => played.push(n.track.note(n, on.song.key, 0)) })
const you = track(surface)
you.active.surface.setState(JSON.parse(state))
if (surface === 'bass') you.active.params.octave = 1
const motif = readMotif(you, context)
if (!motif) throw new Error('No notes in that drawing')
const robot = track(surface)
if (!applySeatSnapshot(robot, structuredClone(robotSeat(motif, 1, context, [you.instrument.sound().inst])))) throw new Error('No robot')

for (let turn = 0; turn <= TURNS; turn++) {
	if (turn) playRobot(robot, turn, clock.gridSteps)
	for (let i = 0; i < grid.ticks; i++) {
		if (!turn || withYou) stepDrawing(clock, turn * grid.ticks + i, you.active)
		if (turn) stepDrawing(clock, turn * grid.ticks + i, robot.active)
	}
}

const synth = createSynth(audio, audio.destination, { strict: true })
synth.out.gain.value = 0.6
for (const part of [you, robot]) {
	const session = synth.session({ ...on.song, voices: part.voices })
	for (const { input, def, v } of session.ch) input.gain.value = part.level * def.level * part.instrument.gain(v)
	for (const n of played) if (n.track === part) session.play(n.event, n.time)
}
const buffer = await audio.startRendering()
const channels = [0, 1].map((c) => buffer.getChannelData(c))
const db = (x) => (x ? (20 * Math.log10(x)).toFixed(1) : '-inf')
console.log(
	`You: ${surface}, ${you.instrument.sound().inst}. Robot: ${robot.active.id}, ${robot.instrument.sound().inst}, level ${robot.level}.`,
)
for (let turn = 0; turn <= TURNS; turn++) {
	const { peak, rms, clipped } = measure(channels, turn * dur * RATE, (turn + 1) * dur * RATE)
	const notes = played.filter((n) => n.track === (turn ? robot : you) && Math.floor(n.time / dur + 1e-6) === turn)
	const line = notes.map(
		(n) => `${Math.round(((n.time % dur) / dur) * clock.gridSteps) % clock.gridSteps}:${n.event.m ? fromMidi(n.event.m[0]) : n.inst}`,
	)
	console.log(
		`${(turn * dur).toFixed(0).padStart(3)} s  ${turn ? `turn ${turn}` : 'motif '}  peak ${db(peak)}  rms ${db(rms)}${clipped ? '  CLIPS' : ''}  ${line.join(' ')}`,
	)
}
await mkdir('music/renders', { recursive: true })
const file = `music/renders/robot-${surface}${withYou ? '-with-you' : ''}.wav`
await writeFile(file, wav(channels))
console.log(file)
