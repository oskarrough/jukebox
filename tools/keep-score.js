// A kept loop (tools/keep.js) as a .song of its own: its tracks, and one pattern to edit. The kept loop stays
// the take. The score has fewer lengths and loudnesses, so what comes back lists every note it changes.
import { isHat, isPhysical, isRingingDrum } from '../src/dsp.js'
import { compile, HAT_MARKS, hitVelocity, OPTIONS, parse, RIDE_MARKS } from '../src/score.js'
import { drumText, nameOf } from '../src/ui/draw.js'
import { barText } from '../src/ui/record.js'

// Rounding: in seconds, or as a share of a step or a loudness.
const HAIR = 1e-5

// How loud each way of writing a note is. More marks come closer, but nobody could read them.
const HATS = Object.fromEntries(Object.entries(HAT_MARKS).map(([mark, how]) => [how, mark]))
const MARKS = { '': 0.8, '!': 1, '?': 0.48, '!!': 1.25, '!?': 0.6, '??': 0.288 }
// All three strokes can take the same marks. x!!! reaches the score's ceiling.
const HITS = ['x', 'o', 'X'].flatMap((base) => Object.keys(MARKS).map((mark) => base + mark)).concat('x!!!')
// strikeConga changes the hand above 0.95. Round within the stroke, not across it.
const strengths = HITS.map((hit) => [hit, hitVelocity(hit)])
const DRUM = Object.fromEntries(strengths)
const OPEN = Object.fromEntries(strengths.filter(([, vel]) => vel <= 0.95))
const SLAP = Object.fromEntries(strengths.filter(([, vel]) => vel > 0.95))
const nearest = (table, vel) => Object.keys(table).reduce((a, b) => (Math.abs(table[b] - vel) < Math.abs(table[a] - vel) ? b : a))

const no = (why) => ({ text: null, why, changes: [] })

// { text, why, changes }. `text` is null, with `why`, if a note can't be written in its place, at its pitch or
// with its sound. Else each change is { event, inst, what, heard, written }: `event` is the kept one, and
// `what` its 'length' in seconds, its 'loudness' or its 'breath'. No changes means it plays back the same.
export function toScore(kept, { title = 'Kept take', pattern = 'take' } = {}) {
	const { loop, key, reverb } = kept
	const [{ tempo, beats, steps: grid }] = loop.sections
	if (loop.sections.some((s) => s.bend || s.tempo !== tempo || s.beats !== beats || s.steps !== grid))
		return no('the tempo or meter changes')
	// Give a sweep on the last step room for its dash without extending the pattern or moving its attack.
	const last = loop.dur - 60 / tempo / grid
	const split = grid <= 6 && loop.events.some((e) => e.sweep && Math.abs(e.t - last) < HAIR)
	const steps = split ? 2 * grid : grid
	const bar = beats * steps
	const stepDur = 60 / tempo / steps
	const total = Math.round(loop.dur / stepDur)
	if (Math.abs(total * stepDur - loop.dur) > HAIR || total % bar) return no('it isn’t whole bars')

	// The score's swing puts every odd step late by the same share of a step, and nothing else off the grid.
	let swing = null
	const places = []
	for (const { t } of loop.events) {
		const step = Math.floor(t / stepDur + HAIR)
		const late = Math.max(0, t / stepDur - step)
		if (step % 2) {
			swing ??= late
			if (Math.abs(late - swing) > HAIR) return no('the swing changes')
		} else if (late > HAIR) return no('a note is off the grid')
		places.push(step)
	}
	swing = Number((swing ?? 0).toFixed(6))
	if (swing && steps % 2) return no('a note is off the grid')
	const at = (step) => (step + (step % 2 ? swing : 0)) * stepDur

	const tracks = []
	for (const [v, voice] of kept.voices.entries()) {
		const events = loop.events.flatMap((event, i) => (event.v === v ? [{ event, step: places[i] }] : []))
		// tools/strum-sound.js plays these; the score's guitar is another sound.
		if (events.some(({ event }) => event.string != null)) return no('Strum’s guitar strings aren’t a sound in the score')
		// Brush taps ring out on their own. A sweep needs a hold, even if its gate cuts it to one step.
		const held = voice.drum ? events.filter(({ event }) => event.sweep) : events
		const gate = held.length ? Number(gateOf(held).toFixed(6)) : 1
		// A track plays one note at a time: one struck while another rings goes to a second track.
		const lanes = []
		for (const { event, step } of events) {
			if (event.sweep && step + 2 > total) return no('a brush sweep needs a hold after the last step')
			const len = voice.drum && !event.sweep ? 1 : lengthOf(event, step, gate)
			// The rest of a breath stays on the track that began it, each note slurred to the one before.
			const slurred = event.slur?.i > 0
			let lane = lanes.find((l) => (slurred ? l.events.at(-1) === event.slur.run[event.slur.i - 1] : l.end <= step))
			if (!lane) lanes.push((lane = { events: [], cells: Array(total).fill('.') }))
			lane.end = step + len
			lane.events.push(event)
			if (voice.inst === 'conga') lane.cells[step] = nearest(event.vel > 0.95 ? SLAP : OPEN, event.vel)
			else if (voice.drum) lane.cells[step] = HATS[event.hat] ?? nearest(event.ride === 'bell' ? RIDE_MARKS : DRUM, event.vel)
			else {
				const name = event.m.length === 1 && nameOf('', event.m[0], key)
				if (!name) return no('a pitch has no name in the score')
				lane.cells[step] = (slurred ? '~' : '') + name + nearest(MARKS, event.vel) + (event.breath?.[0].shape ?? '')
			}
			if (len > 1) lane.cells.fill('-', step + 1, step + len)
		}
		// A second lane would start a new head or cymbal instead of striking the one still ringing.
		if (lanes.length > 1 && isRingingDrum(voice.inst))
			return no(`two hits play the same ${isHat(voice.inst) ? 'hi-hat' : voice.inst} on one step`)
		for (const lane of lanes) tracks.push({ ...lane, voice: { ...voice, gate } })
	}
	// How much of its written steps a track's notes sound for: whatever fits them best together.
	function gateOf(events) {
		const gates = events.map(
			({ event, step }) => event.d / (at(step + Math.max(event.sweep ? 2 : 1, Math.ceil(event.d / stepDur - swing - HAIR))) - at(step)),
		)
		const miss = (gate) =>
			events.reduce((sum, { event, step }) => sum + Math.abs(heldFor(step, lengthOf(event, step, gate), gate) - event.d), 0)
		return [1, ...gates.filter((g) => g >= 0.05 && g < 1)].reduce((a, b) => (miss(b) < miss(a) - HAIR ? b : a))
	}
	function heldFor(step, len, gate) {
		return (at(step + len) - at(step)) * gate
	}
	function lengthOf({ d, sweep }, step, gate) {
		let len = sweep ? 2 : 1
		const off = (n) => Math.abs(heldFor(step, n, gate) - d)
		while (step + len < total && off(len + 1) < off(len)) len++
		return len
	}

	const taken = new Set()
	const lines = []
	const width = Math.max(...tracks.map(({ voice }) => voice.name.length)) + 2
	for (const track of tracks) {
		const { voice, cells } = track
		track.name = voice.name
		for (let n = 2; taken.has(track.name); n++) track.name = voice.name + n
		taken.add(track.name)
		const bars = Array.from({ length: total / bar }, (_, b) => {
			const own = cells.slice(b * bar, (b + 1) * bar)
			if (own.every((c) => c === '.')) return ' _ '
			return voice.drum ? drumText(own, steps) : barText(own, steps)
		})
		const plain = parse(`voice ${track.name} ${voice.inst}`).song.voices[0]
		const options = OPTIONS.filter((o) => o in plain && voice[o] !== plain[o]).map((o) => ` ${o}=${voice[o]}`)
		track.voice = { ...plain, ...Object.fromEntries(OPTIONS.map((o) => [o, voice[o]])) }
		lines.push([`voice ${track.name} ${voice.inst}${options.join('')}`, `${track.name.padEnd(width)}|${bars.join('|')}|`])
	}
	const text = [
		`title ${title}`,
		...(key ? [`key ${key.name}`] : []),
		`reverb ${reverb}`,
		'',
		...lines.map(([voice]) => voice),
		'',
		// Its own time and feel, so the pattern means the same in another song.
		`pattern ${pattern} tempo=${tempo} beats=${beats} steps=${steps} swing=${swing}`,
		...lines.map(([, music]) => music),
		'',
		`loop ${pattern}`,
		'',
	].join('\n')
	return compare(text, tracks, loop.dur)
}

// What the score really plays, against what was kept.
function compare(text, tracks, dur) {
	const song = compile(text)
	if (song.errors.length) return no(song.errors[0].msg)
	if (Math.abs(song.loop.dur - dur) > HAIR) return no('the loop comes out another length')
	const changes = []
	for (const [v, { events, voice }] of tracks.entries()) {
		const odd = OPTIONS.find((o) => song.voices[v][o] !== voice[o])
		if (odd) return no(`${voice.inst} can’t have ${odd}=${voice[odd]}`)
		const played = song.loop.events.filter((e) => e.v === v)
		if (played.length !== events.length) return no('a note went missing')
		for (const [i, event] of events.entries()) {
			const e = played[i]
			if (Math.abs(e.t - event.t) > HAIR || String(e.m) !== String(event.m)) return no('a note moved')
			if (e.hat !== event.hat) return no('the hi-hat would play a different stroke')
			if (e.ride !== event.ride) return no('the stick would land on a different part of the ride')
			const change = (what, heard, written) => changes.push({ event, inst: voice.inst, what, heard, written })
			if (Math.abs(e.vel - event.vel) > HAIR) change('loudness', event.vel, e.vel)
			if (!!e.sweep !== !!event.sweep) return no('the brush would play a different stroke')
			if (voice.drum && !event.sweep) continue
			if (Math.abs(e.d - event.d) > HAIR) change('length', event.d, e.d)
			if (!sameBreath(e.breath, event.breath)) change('breath', event.breath, e.breath)
			// One breath is written whole and unchanged, or not at all.
			const [is, was] = [e.slur, event.slur]
			if (is?.i !== was?.i || is?.run.length !== was?.run.length || (was && changes.some((c) => c.event === event)))
				return no('it can’t hold the flute’s breath as you played it')
		}
	}
	return { text, why: null, changes: changes.sort((a, b) => a.event.t - b.event.t) }
}

const sameBreath = (a = [], b = []) =>
	a.length === b.length &&
	a.every((s, i) => Object.keys(s).every((k) => (typeof s[k] === 'number' ? Math.abs(s[k] - b[i][k]) <= HAIR : s[k] === b[i][k])))

// `changes` in a line each: how many notes, and the furthest any of them moves.
export function differences(changes) {
	const furthest = (what, by) => {
		const all = changes.filter((c) => c.what === what)
		return all.length ? [all.length, Math.max(...all.map(by))] : null
	}
	const notes = (n) => `${n} ${n === 1 ? 'note' : 'notes'}`
	// On a physical instrument velocity changes the strike or breath, not a gain in dB.
	const physical = changes.some((c) => c.what === 'loudness' && isPhysical(c.inst))
	const loudness = furthest('loudness', (c) => Math.abs(20 * Math.log10(c.written / c.heard)))
	const length = furthest('length', (c) => Math.abs(c.written - c.heard))
	const bow = changes.filter((c) => c.what === 'breath' && c.inst === 'cello').length
	const breath = changes.filter((c) => c.what === 'breath').length - bow
	return [
		physical
			? `Dynamics: ${notes(loudness[0])}, rounded to the nearest score mark`
			: loudness && `Loudness: ${notes(loudness[0])}, by up to ${loudness[1].toFixed(1)} dB`,
		length && `Length: ${notes(length[0])}, by up to ${Math.ceil(length[1] * 1000)} ms`,
		bow && `Bow: ${notes(bow)}, with different timing`,
		breath && `Breath: ${notes(breath)}, slightly longer or shorter`,
	].filter(Boolean)
}
