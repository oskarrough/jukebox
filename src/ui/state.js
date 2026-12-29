// The jukebox page's state and what you can do with it: which song is open,
// its text as you edit it, what's muted, how the game would place it, and
// the audio playing it. Components read the signals and call the actions.
import { createEffect, createMemo, createRoot, createSignal, createStore, flush, untrack } from 'solid-js'
import { BRICKS, addBrick, brickBar, brickInto, brickVoice, growRepeats, tonic } from '../bricks.js'
import { EFFECTS, SOURCES, effectState, runChain } from '../effects.js'
import { prepareOpening } from '../opening.js'
import { inferKey, newTitle, setSongKey, starter } from '../key.js'
import { chordToMidis, compile, excerpt, noteToMidi, parse, parseKey } from '../score.js'
import { addSection as addPattern, moveSection, removeSection, repeatSection, sectionsOf } from './arrange.js'
import { fate, neighbour, reinsert } from './discard.js'
import { columnOf, marksFor } from './link.js'
import { addPad, barsIn, followers, harmonyVoice, writeChord } from './pad.js'
import { roll } from './dice.js'
import { slug } from './slug.js'
import { surfaceDraft } from './surface-draft.js'
import { voiceColors } from '../roll.js'
import { AHEAD, begin, end, feed, handoff, synthFor, tune } from '../player.js'
import { NAMES, SONGS } from '../songs.js'

// Hearing the song as written: every device bypassed.
const DRY = Object.fromEntries(EFFECTS.map((d) => [d.id, { on: false }]))

// Compiling is the slow part; the same text compiles once, and once more
// looping just its pattern `only`.
const compiled = new Map()
function compileText(t, only) {
	const id = only ? `${only}\0${t}` : t
	if (!compiled.has(id)) {
		if (compiled.size > 300) compiled.clear()
		compiled.set(id, compile(t, only))
	}
	return compiled.get(id)
}

// Drafts: what you've written here and not saved yet, kept in the browser so
// a reload doesn't lose it.
const DRAFTS = 'jukebox:drafts'
const MADE = 'jukebox:made'
export function load(key, fallback) {
	try {
		return JSON.parse(localStorage.getItem(key)) ?? fallback
	} catch {
		return fallback
	}
}
export function store(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value))
	} catch {}
}

// The score's editor, once it's on the page: { value(), replace(from, to,
// insert) as one edit ⌘Z undoes, focus(atEnd) }.
let editor = null
export const useEditor = (e) => (editor = e)

// Home has a score of its own, stored apart from the other drafts and the drawing. Its name can't be a file slug.
// Start with chords for the strings and a clock, but no voices, so there's nothing to hear but you.
const HOME = 'Untitled'
const HOME_SCORE = 'jukebox:home-score'
const START = `title Untitled
key Dm
tempo 96
reverb 0.38

pattern A
chords | Dm9 | Gm9 | C13 | Fmaj9 A7b9 |

loop A
`

export const jb = createRoot(() => {
	// What's in music/, as last saved; the page's edits are drafts on top.
	const [files, setFiles] = createSignal({ ...SONGS })
	const fileNames = createMemo(() => Object.keys(files()))
	const drafts = load(DRAFTS, {})
	const [name, setName] = createSignal(NAMES[0])
	const faceplate = createMemo(() => name() === HOME)
	const home = load(HOME_SCORE, START)
	const [texts, setTexts] = createStore({ ...SONGS, ...drafts, [HOME]: typeof home === 'string' ? home : START })
	// Songs made here, which live only on this page until saved. A draft that
	// is a song in music/ already was saved just as the page reloaded.
	const saved = new Set(Object.values(SONGS).map((t) => t.trim()))
	const [made, setMade] = createSignal(load(MADE, []).filter((n) => n in drafts && !(n in SONGS) && !saved.has(drafts[n].trim())))
	const names = createMemo(() => fileNames().concat(made()))
	const text = () => texts[name()] ?? ''
	// Whether a song has changes that aren't in music/ yet.
	const unsaved = (n) => texts[n] !== (n === HOME ? START : files()[n])
	// After the edit has settled, so it stores the new text.
	const keepDrafts = () => setTimeout(storeDrafts)
	function storeDrafts() {
		const out = {}
		for (const n of untrack(names)) if (texts[n] !== untrack(files)[n]) out[n] = texts[n]
		store(DRAFTS, out)
		store(MADE, untrack(made))
	}
	const setText = (t) => {
		setTexts((s) => void (s[name()] = t))
		if (faceplate()) {
			store(HOME_SCORE, t)
			// Once you've started a new score at Home, Undo mustn't replace it with the old one.
			if (t !== START && untrack(gone)?.what === 'reset') setGone(null)
		} else keepDrafts()
	}

	// Where the caret is in the score (from caretAt), and the pattern the song
	// loops, if it loops one: the one the caret was in when you asked.
	// CodeMirror reports the caret again after a score edit. Don’t redraw the strip and roll twice if it hasn’t moved.
	const [caret, setCaret] = createSignal(null, {
		equals: (a, b) => a?.ln === b?.ln && a?.k === b?.k && a?.voice === b?.voice && a?.pattern === b?.pattern,
	})
	const [only, setOnly] = createSignal(null)
	const looping = () => !!only()

	// The score as it stands, errors and all, and each song as it last played.
	const parsed = createMemo(() => compileText(text()))
	const lastGood = new Map()
	function songOf(n, only) {
		const s = compileText(texts[n] ?? '', only)
		// A song with nothing in it yet is still the song: an empty roll, its own title and key.
		if (s.errors.length && !s.empty) return lastGood.get(n) ?? null
		if (!only) lastGood.set(n, s)
		return s
	}
	const song = createMemo(() => songOf(name(), only()))
	// The whole song, even while one pattern loops, and its sections in play order.
	const whole = createMemo(() => songOf(name()))
	const sections = createMemo(() => sectionsOf(text(), whole()))
	// The arrangement a section being dragged would make, while it's held: the
	// score with it, which the score and the tape show instead; and its song.
	const [arranged, setArranged] = createSignal(null)
	// Whether it's a chord being dragged, which a playing song plays too.
	const [heldChord, setHeldChord] = createSignal(false)
	const previewSong = createMemo(() => {
		const t = arranged()
		const s = t && compileText(t, only())
		return s && !s.errors.length ? s : null
	})
	// The bars on the roll the caret is in.
	const marks = createMemo(() => marksFor(song(), caret()))
	// List Home where it can be opened, without turning it into a /song/ link or a second stored draft.
	// Use the title on the page even when playback has to fall back to the last good score.
	const songs = createMemo(() => {
		const listed = import.meta.env.DEV ? [HOME, ...names()] : names()
		return listed.map((n) => ({ name: n, home: n === HOME, made: made().includes(n), song: compileText(texts[n] ?? '') }))
	})
	const colors = createMemo(() => (song() ? voiceColors(song()) : []))
	// The voice the piano and the tape's brush play into: the one you chose,
	// else the song's first melodic voice.
	const [chosenVoice, chooseVoice] = createSignal(null)
	const activeVoice = createMemo(() => {
		const voices = song()?.voices ?? []
		return (voices.find((v) => v.name === chosenVoice() && !v.drum) ?? voices.find((v) => !v.drum))?.name ?? null
	})
	const key = createMemo(() => {
		const s = song()
		return (s && (s.key || inferKey(s))) || parseKey('C')
	})

	// Each song has one home. Browser drafts come before files in music/.
	const folders = createMemo(() => {
		const groups = Map.groupBy(songs(), (s) => (s.home || s.made ? null : (s.song?.tags[0] ?? '')))
		return Array.from(groups, ([tag, entries]) => ({ tag, entries })).sort((a, b) => Number(b.tag === null) - Number(a.tag === null))
	})

	// Voices switched off, per song, by name.
	const [muted, setMuted] = createStore({})
	const isMuted = (v) => !!muted[name()]?.[v]
	const mutedSet = () => new Set(Object.keys(muted[name()] ?? {}).filter((v) => muted[name()][v]))
	// Click switches a voice off and on; with ⌥ it plays alone, or everything
	// plays again if it already was.
	function toggleVoice(v, alone) {
		const n = name()
		const others = (song()?.voices ?? []).map((w) => w.name).filter((w) => w !== v)
		setMuted((s) => {
			const m = (s[n] ??= {})
			if (!alone) m[v] = !m[v]
			else {
				const solo = !m[v] && others.every((w) => m[w])
				for (const w of Object.keys(m)) m[w] = false
				if (!solo) for (const w of others) m[w] = true
			}
		})
	}

	// How the game would place it; off, the song plays as written.
	const [inGame, setInGame] = createSignal(false)
	const [fx, setFx] = createStore(effectState())
	const own = () => fx.source.kind === 'own'
	const srcKind = () => (!inGame() ? 'radio' : own() ? 'car' : fx.source.kind)
	function pickSource(id) {
		const lit = inGame() && fx.source.kind === id
		setInGame(!lit)
		setFx((s) => void (s.source.kind = id))
	}

	const [wide, setWide] = createSignal(true)
	const [songsOpen, setSongsOpen] = createSignal(() => !faceplate() && wide())
	// What's under the roll: the surface you play on, or the score you write.
	const [view, setView] = createSignal('score')
	// The one way in that's open beside the score, OP-1 style: the piano,
	// the chord pad or the loop bricks; or none.
	const [tool, setTool] = createSignal(null)
	const toggleTool = (t) => setTool((on) => (on === t ? null : t))
	const bricksOpen = () => tool() === 'bricks'
	const toggleBricks = () => toggleTool('bricks')
	// The voice a brick just added, to make it pop once.
	const [fresh, setFresh] = createSignal(null)
	const [dragging, setDragging] = createSignal(false)

	// Playing. The audio runs on its own clock; `pos` follows it for the page.
	let context = null
	let synth = null
	let meter = null
	// Your own listening volume, after the meter: turning it down doesn't dim the level display.
	let speaker = null
	let volume = 1
	// 0..1 from the dial, squared so its travel sounds even; 1 is the mix as it is.
	function setVolume(v) {
		volume = v * v
		speaker?.gain.setTargetAtTime(volume, context.currentTime, 0.02)
	}
	let playing = null
	// The one audio clock and synth everything on the page plays through, made
	// when first asked for; `meter` hears all of it, for a level display.
	function audio() {
		context ??= new AudioContext()
		if (!synth) {
			meter = context.createAnalyser()
			speaker = new GainNode(context, { gain: volume })
			meter.connect(speaker).connect(context.destination)
			synth = synthFor(context, meter)
		}
		return { context, synth, meter }
	}
	// What's playing, for anything that plays along: { song, start, session,
	// level, wet }, with `start` on the audio clock; null when stopped. A seek
	// or an edit makes a new one, so compare it to notice.
	const transport = () => playing
	// The song's own voices, heard or held back while you play over them.
	const [backing, setBacking] = createSignal(true)
	// A fader moved while playing along: how loud a voice plays here, over
	// what the score says, and never written into it. By song, then voice.
	const [faders, setFaders] = createStore({})
	const levelOf = (v) => faders[name()]?.[v] ?? null
	const setLevel = (v, level) => setFaders((s) => void ((s[name()] ??= {})[v] = level))
	// When the song started on the audio clock, kept across edits so a change
	// replays from where you are.
	let since = 0
	// Where the next Play starts, in seconds into the song.
	let from = 0
	const [live, setLive] = createSignal(false)
	const length = (s) => (s ? s.intro.dur + s.loop.dur : 0)
	const [clock, setClock] = createSignal(0)
	// A stopped playhead can outlast the song after a shortening edit.
	const pos = createMemo(() => (live() ? clock() : Math.min(clock(), length(song()))))
	// How loud each voice looks right now, by index, for the meters.
	const [levels, setLevels] = createSignal([])

	// Seconds since the start, folded into the song: past the intro, round the loop.
	function folded(s, at) {
		at = Math.max(0, at)
		if (at < s.intro.dur || !s.loop.dur) return Math.min(at, length(s))
		return s.intro.dur + ((at - s.intro.dur) % s.loop.dur)
	}
	// Seconds into the song, unfolded, for the piano roll.
	const elapsed = () => (playing ? context.currentTime - playing.start : from)
	const nowPlaying = () => playing?.song ?? song()

	function hush() {
		const off = untrack(mutedSet)
		const all = !untrack(backing)
		for (const c of playing.session.ch)
			c.input.gain.setTargetAtTime(
				all || off.has(c.v.name) ? 0 : (untrack(() => levelOf(c.v.name)) ?? c.v.vol) * c.def.level,
				context.currentTime,
				0.02,
			)
	}

	// A Jam room the score sits in, on the dev server and only when the address asks (src/ui/room.js).
	let room = null
	let roomAsked = null
	function start(s) {
		// In a room the pattern plays on the room's bar lines, wherever Play or a seek would have put it.
		// An edit keeps the place it has there; the slip is taken up between notes (keepTime).
		const at = room?.anchor(context)
		const off = adrift()
		if (at != null && !(off !== null && Math.abs(off) < 0.005)) since = -at
		// An edit, on the same clock and the same source: the new score takes over without a seam.
		// Anything else (Play, a seek, another song, another source) starts afresh.
		const kind = untrack(srcKind)
		if (playing && playing.src.kind === kind && Math.abs(-since - playing.start) < 1e-4)
			playing = handoff(
				playing,
				synth,
				context,
				s,
				untrack(() => runChain(inGame() ? fx : DRY)),
			)
		else {
			if (playing) end(playing, context)
			playing = begin(synth, context, { kind, since }, s)
		}
		hush()
	}

	// Surface normally runs on its own timer, but the first tick must reach Web Audio
	// before asynchronous backing warmup can block the main thread.
	let firstTick
	function onPlay(schedule) {
		firstTick = schedule
		return () => {
			if (firstTick === schedule) firstTick = null
		}
	}

	// The worker prepares only a missing first chord. The synth stays live for the
	// player's hands, and no song clock runs while we wait for the worker.
	let opening = null
	function cancelOpening() {
		if (!opening) return
		opening.cancel()
		if (opening.waiting) setLive(false)
		opening = null
	}
	createEffect(text, cancelOpening, { defer: true })

	const atStart = () => !playing && !room && backing() && from === 0

	async function play(explicit = true) {
		const s = song()
		if (!s || parsed().errors.length) return
		audio()
		context.resume()
		const beginning = explicit && atStart()
		let ready = true
		if (beginning) {
			opening ??= prepareOpening(synth.S, s)
			if (opening) {
				const request = opening
				request.waiting = true
				setLive(true)
				ready = await request.ready
				if (opening !== request) return
				opening = null
			}
			playing = begin(synth, context, { kind: srcKind() }, s)
			since = -playing.start
			hush()
		} else {
			cancelOpening()
			since = from - (context.currentTime + 0.05)
			start(s)
		}
		const now = context.currentTime
		firstTick?.()
		if (beginning && ready) {
			tune(playing, runChain(inGame() ? fx : DRY), 0, now)
			feed(playing, playing.start, now)
		}
		setLive(true)
	}

	function stop() {
		from = folded(playing.song, context.currentTime - playing.start)
		end(playing, context, 0.005)
		synth.cut()
		playing = null
		setLive(false)
		setClock(from)
	}

	const toggle = () => (playing ? stop() : opening?.waiting ? cancelOpening() : play())

	// Set the clock before a song change so the new song starts in place.
	function cue(at) {
		cancelOpening()
		from = at
		setClock(at)
		if (playing) since = at - (context.currentTime + 0.05)
	}

	// Jumps to `at` seconds into the song, playing or not; past its end is
	// another turn of the loop.
	function seek(at) {
		const s = untrack(nowPlaying)
		cue(s ? folded(s, at) : at)
		if (playing) start(playing.song)
	}

	// Dragging time: what plays holds still while you move through it, and
	// plays on from there when you let go.
	let held = false
	function scrub(at) {
		if (playing) {
			stop()
			held = true
		}
		seek(at)
	}
	function letGo() {
		const s = untrack(song)
		if (held && !playing && s) {
			since = from - (context.currentTime + 0.05)
			start(s)
			setLive(true)
		}
		held = false
	}

	function tick() {
		if (!playing) return
		const now = context.currentTime
		if (playing.src.kind !== srcKind()) start(playing.song)
		keepTime()
		tune(playing, runChain(inGame() ? fx : DRY), 0, now)
		feed(playing, now + AHEAD, now)
		setClock(folded(playing.song, Math.max(0, now - playing.start)))
	}

	// An edit or another song swaps in what plays; muting turns voices down.
	createEffect(
		() => (heldChord() && previewSong()) || song(),
		(s) => {
			if (!s) {
				if (playing) stop()
				return
			}
			if (playing && s !== playing.song) start(s)
		},
	)
	createEffect(
		() => mutedSet().size + name() + backing() + JSON.stringify(faders[name()] ?? 0),
		() => {
			if (playing) hush()
		},
	)

	// In a room, the looped pattern's chord row is offered as the room's harmony.
	createEffect(
		() => [song(), only()],
		([s, pattern]) => room?.offer(pattern ? s : null),
	)
	// How far what's playing has slipped from the room's bar lines, in seconds: the audio clock and the
	// room's don't run at quite the same rate. Null out of a room, or when the score doesn't fit it.
	function adrift() {
		const at = playing && room?.anchor(context)
		const round = playing?.song.loop.dur
		if (at == null || !round) return null
		const off = (at - playing.start) % round
		return off > round / 2 ? off - round : off < -round / 2 ? off + round : off
	}
	// A few milliseconds are taken up between notes; more than that is another place in the bar.
	function keepTime() {
		const off = adrift()
		if (off === null || Math.abs(off) < 0.005) return
		if (Math.abs(off) > 0.02) return start(playing.song)
		playing.start += off
		since = -playing.start
	}
	async function sit(name) {
		const { joinRoom } = await import('./room.js')
		room = await joinRoom(name, {
			resync: keepTime,
		})
		if (!room) return
		window.jukeboxRoom = room
		room.offer(untrack(only) ? untrack(song) : null)
	}

	// Outside the music (e.g. on the title) there’s no bar or pattern to highlight.
	// Playing stays where it is: only Play, a section or the tape moves it.
	const follow = (at) => setCaret(at.pattern || at.voice ? at : null)
	// Where the score's caret should go next: { ln, col }.
	const [wanted, setWanted] = createSignal(null)
	const reveal = (ln, col = 0) => setWanted({ ln, col })
	// Puts the caret on the note `e` of `section`, from the roll.
	function showNote(e, section) {
		const v = nowPlaying().voices[e.v]
		const w = section.where?.[v.name]?.[e.b]
		if (!w) return
		const line = text().split('\n')[w.ln - 1] ?? ''
		reveal(w.ln, columnOf(line, w.k, e.st, v.drum))
	}
	// Plays `token` on voice `name` to hear an edit: a note, a chord, or a drum
	// step (o, x, X). The voices come from `score`, the text as it is now, so a
	// voice heard before the song compiles. Through the song if it's playing.
	let preview = null
	function audition(score, name, token) {
		const voices = parse(score).song.voices
		const i = voices.findIndex((v) => v.name === name)
		if (i < 0) return
		const v = voices[i]
		let ev = { v: i, vel: { o: 0.42, x: 0.8, X: 1.05 }[token] ?? 0.9, d: 0.35 }
		if (!v.drum) {
			const body = token.replace(/^~/, '').replace(/[!?-]+$/, '')
			const m = body.startsWith('[') ? chordToMidis(body.slice(1, -1), v.center) : body.split('+').map(noteToMidi)
			if (!m?.length || m.some((n) => n == null)) return
			ev.m = m.map((n) => n + v.trans)
		}
		audio()
		context.resume()
		const at = context.currentTime + 0.01
		const live = playing?.song.voices[i]
		if (live?.name === name && live.inst === v.inst) return playing.session.play(ev, at)
		const id = JSON.stringify(voices)
		if (preview?.id !== id) {
			if (preview) end(preview, context)
			const quiet = { events: [], sections: [], dur: 0 }
			preview = begin(synth, context, { kind: 'radio', since: 0 }, { voices, intro: quiet, loop: quiet })
			preview.id = id
			const { level, wet, cutoff } = runChain(DRY)
			preview.level.gain.value = level
			preview.wet.gain.value = wet
			preview.tone.frequency.value = cutoff
		}
		preview.session.play(ev, at)
	}

	// A short phrase on some voices, to hear an instrument, a brick or a style
	// before choosing it: quieter over the song if it's playing. A new one cuts
	// the last.
	let sampling = null
	function sample(voices, events, reverb = nowPlaying()?.reverb) {
		audio()
		context.resume()
		stopSample()
		const notes = { events, sections: [], dur: 0 }
		const quiet = { events: [], sections: [], dur: 0 }
		sampling = begin(synth, context, { kind: 'radio', since: 0 }, { voices, intro: notes, loop: quiet, reverb })
		const { level, wet, cutoff } = runChain(DRY)
		const down = playing ? 0.4 : 0.6
		sampling.level.gain.value = level * down
		sampling.wet.gain.value = wet * down
		sampling.tone.frequency.value = cutoff
		const at = context.currentTime + 0.02
		for (const e of events) sampling.session.play({ ...e, v: e.v ?? 0 }, at + e.t)
	}
	function stopSample() {
		if (sampling) end(sampling, context, 0.02)
		sampling = null
	}

	// Plays the join at `seam` seconds into the song as score `t` has it: its
	// last beat before running into its first beat after. Not over the song.
	function taste(t, seam) {
		if (playing) return
		const s = compileText(t)
		if (s.errors.length) return
		const beat = 60 / (s.tempo ?? 120)
		const [a, b] = [seam - beat, seam + beat]
		const off = untrack(mutedSet)
		const all = [...s.intro.events.map((e) => [e, e.t]), ...s.loop.events.map((e) => [e, e.t + s.intro.dur])]
		const events = excerpt(
			all.filter(([e]) => !off.has(s.voices[e.v].name)),
			a,
			b,
		)
		sample(s.voices, events, s.reverb)
	}

	// Plays loop brick `id` once, in the song's key and tempo.
	function hearBrick(id) {
		const brick = BRICKS.find((b) => b.id === id)
		const s = song()
		if (!brick) return
		const [tempo, beats, steps] = [s?.tempo ?? 120, s?.beats ?? 4, s?.steps ?? 4]
		// A melodic brick on the chord sounding now, or the key's own.
		const row = brick.part ? `chords | ${untrack(chordNow) ?? tonic(key())} |\n` : ''
		const one = compileText(
			`tempo ${tempo}\nbeats ${beats}\nsteps ${steps}\n${brickVoice(brick)}\npattern A\n${row}${brick.voice} | ${brickBar(brick, beats * steps)} |\nloop A`,
		)
		if (one.voices[0]) sample([one.voices[0]], one.loop.events)
	}

	// The score as it stands in the editor, a keystroke ahead of `text`.
	const score = () => editor?.value() ?? text()
	// Writes `next` over the score the way typing would, as one edit, so ⌘Z
	// undoes it.
	function rewrite(next) {
		const t = score()
		if (next === t) return
		if (editor) {
			let a = 0
			while (a < t.length && t[a] === next[a]) a++
			let z = 0
			while (z < t.length - a && z < next.length - a && t[t.length - 1 - z] === next[next.length - 1 - z]) z++
			editor.replace(a, t.length - z, next.slice(a, next.length - z))
		}
		setText(next)
	}
	// What you typed: a pattern it made longer takes its bricks along, as an
	// edit of its own.
	function typed(t) {
		const was = text()
		setText(t)
		if (compileText(t).errors.length) return
		const grown = growRepeats(t, was)
		if (grown !== t) rewrite(grown)
	}

	// Writes a change drawn on the roll into the score as one edit, and puts
	// the caret on line `ln` at `col`, where it landed.
	function draw(next, ln, col) {
		rewrite(next)
		flush()
		reveal(ln, col)
	}

	// Rolls the die on `voice` in pattern `pattern`: its bars there written
	// again, a take of their own, as one edit; playing, it plays on.
	function rollVoice(pattern, voice) {
		const out = roll(score(), pattern, voice, (Math.random() * 2 ** 32) >>> 0)
		if (out) draw(out.text, out.ln, out.col)
	}

	// Plays the song from section `s` (from sections), from the bar `into`
	// seconds after its start, its pattern where the caret is; looping, it
	// loops that one instead.
	function playSection(s, into = 0) {
		reveal(s.ln)
		const w = untrack(whole)
		// a hair past the start, so rounding can't land in the section before
		const at = s.start + into + 0.001
		const here = sectionAt(w, at)
		const bar = here ? here.bar * here.sec.barDur : 0
		if (!untrack(only)) seek(here ? (at < w.intro.dur ? 0 : w.intro.dur) + here.sec.start + bar : s.start)
		else if (untrack(only) !== s.name) loop(s.name)
		else seek(bar)
		if (!playing) play()
	}
	// Moves section `from` to the gap before `to`, or copies it there.
	const moveTo = (from, to, copy) => rewrite(moveSection(score(), from, to, copy))
	const remove = (i) => rewrite(removeSection(score(), i))
	const repeat = (i, times) => rewrite(repeatSection(score(), i, times))
	// A new pattern from the one you're in (or hearing), at the end of the loop,
	// and there you are.
	function addSection() {
		const all = untrack(sections).all
		const at = untrack(caret)?.pattern
		const here = all.find((s) => s.name === at) ?? all.find((s) => untrack(pos) < s.start + s.dur) ?? all.at(-1)
		if (!here) return
		const { text: next, name: added } = addPattern(score(), here.name)
		if (!added) return
		rewrite(next)
		flush()
		const s = untrack(sections).all.findLast((s) => s.name === added)
		if (s) reveal(s.ln)
	}

	// The chord pad: open or not, what its modifier makes of a chord, and a bar
	// picked for its next tap ({ pattern, bar }), on the tape or by the last tap.
	const padOpen = () => tool() === 'pad'
	const [mod, setMod] = createSignal(null)
	const [picked, setPicked] = createSignal(null)
	const togglePad = () => toggleTool('pad')
	function pickBar(pattern, bar) {
		setPicked({ pattern, bar })
		setTool('pad')
	}
	// The voice that plays the chord row, if any.
	const harmony = createMemo(() => harmonyVoice(text()))
	// Where `pos` is in what's playing: its section, the bar and the step in the pattern.
	function sectionAt(s, at) {
		if (!s) return null
		const tl = at < s.intro.dur ? s.intro : s.loop
		const t = at < s.intro.dur ? at : at - s.intro.dur
		const sec = tl.sections.find((x) => t >= x.start && t < x.start + x.dur)
		if (!sec) return null
		const step = Math.floor(((t - sec.start) / sec.barDur) * sec.beats * sec.steps)
		return { sec, bar: Math.floor((t - sec.start) / sec.barDur), step }
	}
	// The chord sounding now.
	const chordNow = createMemo(() => {
		const here = sectionAt(nowPlaying(), pos())
		return here?.sec.chords?.find((c) => here.step >= c.step && here.step < c.step + c.len)?.sym ?? null
	})
	// Where the next chord tapped goes: { pattern, bar }. A bar picked first;
	// playing, the bar playing; stopped, the bar after the pattern's last
	// chord, round to its first when the row is as long as its voices.
	const patternNames = createMemo(() => parse(text()).song.patternOrder)
	const target = createMemo(() => {
		const names = patternNames()
		if (!names.length) return { pattern: null, bar: 0 }
		const here = live() ? sectionAt(nowPlaying(), pos()) : null
		const pattern =
			here?.sec.name ?? [caret()?.pattern, sectionAt(nowPlaying(), pos())?.sec.name].find((n) => names.includes(n)) ?? names[0]
		// A bar the last tap left, while you keep tapping: two bars' wait and
		// it goes back to the bar playing.
		const pick = picked()
		const stale = here && pick?.at != null && performance.now() - pick.at > 2000 * here.sec.barDur
		if (pick?.pattern === pattern && !stale) return pick
		if (here) return { pattern, bar: here.bar }
		const { row, voices } = barsIn(compileText(text(), pattern).loop.sections[0])
		return { pattern, bar: voices && row >= voices ? 0 : row }
	})
	// Plays chord `sym` on the voice that plays the chord row, or a pad.
	const PAD = parse(brickVoice(BRICKS.find((b) => b.id === 'pad'))).song.voices[0]
	function hearChord(sym) {
		const s = song()
		const voice = s?.voices.find((v) => v.name === untrack(harmony)) ?? PAD
		const m = chordToMidis(sym, voice.center)
		if (!m) return
		const beat = 60 / (s?.tempo ?? 100)
		sample([voice], [{ t: 0, d: 4 * beat * voice.gate, vel: 0.8, m: m.map((n) => n + voice.trans) }])
	}
	// Writes chord `sym` where the next chord goes, as one edit, and the
	// pattern's bricks grow with it. The tap after goes in the bar after it.
	function tapChord(sym) {
		const at = untrack(target)
		const was = score()
		const out = writeChord(was, at.pattern, at.bar, sym)
		if (!out) return
		draw(growRepeats(out.text, was), out.ln, out.col)
		const pattern = at.pattern ?? parse(out.text).song.patternOrder[0]
		setPicked({ pattern, bar: at.bar + 1, at: playing ? performance.now() : null })
	}
	// A chord being dragged up or down its ladder: the score `t` with it,
	// which the score and the tape show and a playing song plays, and every
	// voice that follows the chord row strums it at bar `bar` of `pattern`;
	// null when it's let go.
	function holdChord(t, at) {
		setArranged(t)
		setHeldChord(t != null)
		if (at) strum(t ?? text(), at)
	}
	function strum(t, { pattern, bar }) {
		const s = compileText(t)
		if (s.errors.length) return
		const tl = [s.intro, s.loop].find((tl) => tl.sections.some((x) => x.name === pattern))
		const sec = tl?.sections.find((x) => x.name === pattern)
		if (!sec) return
		const from = (tl === s.loop ? s.intro.dur : 0) + sec.start + bar * sec.barDur
		const beat = 60 / sec.tempo
		const play = followers(t)
		const off = untrack(mutedSet)
		const events = [...s.intro.events.map((e) => [e, e.t]), ...s.loop.events.map((e) => [e, e.t + s.intro.dur])]
			.filter(([e, at]) => at >= from && at < from + beat && play.has(s.voices[e.v].name) && !off.has(s.voices[e.v].name))
			.map(([e, at]) => ({ ...e, t: at - from, d: Math.min(e.d, 2 * beat) }))
		if (events.length) return sample(s.voices, events, s.reverb)
		const step = bar * sec.beats * sec.steps
		const sym = sec.chords?.find((c) => step >= c.step && step < c.step + c.len)?.sym
		if (sym) hearChord(sym)
	}
	// A pad that plays the chord row, in every pattern.
	function addChordVoice() {
		const { text: next, voice } = addPad(score())
		rewrite(next)
		setFresh(voice)
		setTimeout(() => setFresh(null), 600)
	}

	// The piano: the computer keyboard plays notes into the score.
	const piano = () => tool() === 'piano'
	function togglePiano() {
		toggleTool('piano')
		editor?.focus()
	}

	// Looping one pattern starts it from the top; back to the song, playing
	// goes on from where that pattern first comes.
	function toggleLoop() {
		loop(untrack(only) ? null : (untrack(caret)?.pattern ?? sectionAt(untrack(nowPlaying), untrack(pos))?.sec.name))
	}

	function loop(pattern = null) {
		const was = untrack(only)
		if (pattern === was) return
		const first = pattern ? 0 : marksFor(untrack(whole), { pattern: was, k: -1 }).first
		cue(first ?? 0)
		setOnly(pattern)
		flush()
	}

	// CodeMirror can still be waiting for a pause in typing when you leave Home.
	function keepHome() {
		if (faceplate() && !arranged() && score() !== text()) setText(score())
	}

	// A visit to Home unmounts the named-song surface. Read it on the way back,
	// after the outgoing surface has finished putting its drawings away.
	let away = null
	function switchSong(n) {
		if (n === HOME) {
			if (booted()) away = name()
			setRecovery(null)
		} else if (faceplate()) setRecovery(away ? surfaceDraft(away) : null)
		setName(n)
	}

	function select(n) {
		if (n !== name()) {
			keepHome()
			setOnly(null)
			if (n === HOME) setTool(null)
			switchSong(n)
		}
		chooseVoice(null)
		setPicked(null)
		cue(0)
		setCaret(null)
	}

	function pick(n) {
		select(n)
		flush()
	}

	// A new song, blank, with the bricks open to start it; or holding what `written` answers for a title: the
	// first free one after `base`. Returns its name.
	function create({ base, written } = {}) {
		let n = 'new'
		for (let i = 2; names().includes(n); i++) n = `new-${i}`
		const taken = songs().map((s) => s.song.title)
		const title = newTitle(taken, base)
		const first = written ? written(title) : starter('C', { title })
		if (playing) stop()
		setMade((m) => [...m, n])
		setTexts((s) => void (s[n] = first))
		keepDrafts()
		setView('score')
		if (!written) setTool('bricks')
		pick(n)
		requestAnimationFrame(() => editor?.focus(true))
		return n
	}

	// Drops a loop brick into the song: a new voice playing it in every
	// pattern, or only in `pattern`.
	function drop(id, pattern) {
		const brick = BRICKS.find((b) => b.id === id)
		if (!brick) return
		stopSample()
		const { text: next, voice } = pattern ? brickInto(score(), brick, pattern) : addBrick(score(), brick)
		rewrite(next)
		setFresh(voice)
		setTimeout(() => setFresh(null), 600)
	}

	// Gives the song a new title, as one edit in the score.
	function rename(title) {
		title = title.trim().replace(/\s+/g, ' ')
		const t = score()
		if (!title || title === parse(t).song.title) return
		rewrite(/^title\b.*$/im.test(t) ? t.replace(/^title\b.*$/im, `title    ${title}`) : `title    ${title}\n${t}`)
	}

	function changeKey(root, mode) {
		const next = parseKey(root + (mode === 'min' ? 'm' : ''))
		if (next) setText(setSongKey(text(), next))
	}

	function download(name, body) {
		const a = document.createElement('a')
		a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain' }))
		a.download = `${name}.song`
		a.click()
		setTimeout(() => URL.revokeObjectURL(a.href), 1000)
	}

	// Saves the song into music/ while composing (the dev server), or downloads
	// it on the built site. A song made here gets its file name from its title.
	const canSave = import.meta.env.DEV
	async function save() {
		const from = name()
		const body = score()
		const fresh = faceplate() || made().includes(from)
		let to = from
		if (fresh) {
			const base = slug(compileText(body).title)
			to = base
			for (let i = 2; to !== from && names().includes(to); i++) to = `${base}-${i}`
		}
		if (!canSave) return download(to, body)
		const res = await fetch(`/__save?name=${to}`, { method: 'POST', body }).catch(() => null)
		if (!res?.ok) return download(to, body)
		const kept = body.endsWith('\n') ? body : `${body}\n`
		setFiles((f) => ({ ...f, [to]: kept }))
		setTexts((s) => void (s[to] = kept))
		if (fresh && from !== HOME) setMade((m) => m.filter((n) => n !== from))
		if (fresh && name() === from) {
			keepHome()
			switchSong(to)
		}
		flush()
		keepDrafts()
	}

	// What the × on song `n` does, if anything (see discard.js).
	// Home always stays, so its × only resets the score, title included. The drawings and clips aren't part of it.
	const fateOf = (n) =>
		n === HOME ? (unsaved(n) ? 'reset' : null) : fate({ made: made().includes(n), unsaved: unsaved(n), canDelete: canSave })
	// The song just sent away, kept a few seconds to bring back.
	const [gone, setGone] = createSignal(null)
	let goneTimer
	function putHome(t) {
		// The pattern you loop may not be in the other score.
		if (untrack(faceplate)) loop()
		setTexts((s) => void (s[HOME] = t))
		store(HOME_SCORE, t)
	}
	// Sends song `n` away: a new song is forgotten, a saved one's edits are
	// dropped, then its file is removed. The song open goes to the next one,
	// stopped. Home starts over where it is. Returns the song to leave the focus on.
	function discard(n) {
		const what = untrack(() => fateOf(n))
		if (!what) return null
		const open = n === untrack(name)
		const next = neighbour(
			untrack(folders).flatMap((folder) => folder.entries.map((s) => s.name)),
			n,
		)
		const g = {
			what,
			name: n,
			text: what === 'reset' && open ? score() : texts[n],
			order: untrack(fileNames),
			at: untrack(made).indexOf(n),
		}
		if (what === 'reset') putHome(START)
		else if (what === 'revert') setTexts((s) => void (s[n] = files()[n]))
		else {
			if (open && playing) stop()
			if (what === 'forget') setMade((m) => m.filter((x) => x !== n))
			else {
				setFiles((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== n)))
				fetch(`/__delete?name=${n}`, { method: 'POST' }).catch(() => null)
			}
			setTexts((s) => void delete s[n])
			lastGood.delete(n)
			if (open && next) {
				g.next = next
				pick(next)
			}
		}
		keepDrafts()
		clearTimeout(goneTimer)
		setGone(g)
		goneTimer = setTimeout(() => setGone(null), 6000)
		return what === 'revert' || what === 'reset' ? n : next
	}
	// Brings back what discard sent away, as it was; the song that opened in
	// its place gives way if nothing else was chosen since.
	function undo() {
		const g = untrack(gone)
		if (!g) return
		clearTimeout(goneTimer)
		setGone(null)
		if (g.what === 'reset') return putHome(g.text)
		if (g.what === 'forget') setMade((m) => m.toSpliced(g.at, 0, g.name))
		if (g.what === 'delete') {
			setFiles((f) => reinsert(f, g.name, g.text, g.order))
			fetch(`/__save?name=${g.name}`, { method: 'POST', body: g.text }).catch(() => null)
		}
		setTexts((s) => void (s[g.name] = g.text))
		if (g.next && untrack(name) === g.next) {
			if (playing) stop()
			pick(g.name)
		}
		keepDrafts()
	}

	// A song saved into music/, or changed there by anything else, comes back
	// from Vite as a new songs.js; take its files without reloading the page.
	// A song with no edits here plays the new text; one with edits keeps them.
	if (import.meta.hot)
		import.meta.hot.accept('../songs.js', (mod) => {
			if (!mod) return
			const was = untrack(files)
			setFiles({ ...mod.SONGS })
			setTexts((s) => {
				for (const [n, t] of Object.entries(mod.SONGS)) if (s[n] === undefined || s[n] === was[n]) s[n] = t
			})
			flush()
			keepDrafts()
		})

	// Whether the session has read its address yet; until then it has none to give.
	const [booted, setBooted] = createSignal(false)
	const [recovery, setRecovery] = createSignal(null)
	const [visit, setVisit] = createSignal(0)

	// The inspector's page beside the surface, as the address spells it: 'notes', or null for the one it
	// opens on. The address sets it, and the inspector does when you turn its page.
	const [panel, setPanel] = createSignal(null)
	// Whether the song format guide is open over the page: the address can open it, and says when it is.
	const [guide, setGuide] = createSignal(false)
	// Home keeps the address it opened on, even when you change its title or view.
	const link = createMemo(() =>
		booted() && !faceplate()
			? {
					song: name(),
					visit: visit(),
					view: view(),
					panel: panel(),
					guide: guide(),
					room: roomAsked,
					game: inGame(),
					kind: fx.source.kind,
					d: fx.distance.d,
					car: fx.inferno.inCar,
				}
			: null,
	)

	// Shows what an address asks for (ui/address.js reads it): the song, the view, and where the game
	// places it. The session carries on: whatever is playing keeps playing, on the new song if there
	// is one. Change the song and its address together so neither can link to the previous song.
	function open(asked) {
		const wanted = asked.faceplate ? HOME : names().includes(asked.song) ? asked.song : null
		if (wanted && wanted !== name()) select(wanted)
		setFx((s) => {
			if (SOURCES.some((src) => src.id === asked.kind)) s.source.kind = asked.kind
			if (asked.d !== null) s.distance.d = asked.d
			s.inferno.inCar = asked.car
		})
		setInGame(asked.game)
		setView(asked.view)
		setPanel(asked.panel)
		setGuide(asked.guide)
		return wanted
	}

	// Another address in the same session, from Back or a link: no reload, and the music doesn't stop.
	function go(asked) {
		cancelOpening()
		// Read the outgoing editor after the router has settled, before replacing the song.
		queueMicrotask(() => open(asked))
	}

	// Starts the session at the address the page opened on: plays what it asks for, and keeps
	// the audio fed. Returns the cleanup.
	function boot(asked) {
		const wanted = open(asked)
		const narrow = window.matchMedia('(max-width: 720px)')
		const fit = () => setWide(!narrow.matches)
		fit()
		narrow.addEventListener('change', fit)
		window.addEventListener('pagehide', cancelOpening)
		window.addEventListener('pagehide', keepHome)
		// A reload can reopen the player's drawings even on Score. Wait for Play in that case.
		const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload'
		if (reload && wanted === HOME) away = surfaceDraft()?.song
		else if (reload && wanted) setRecovery(surfaceDraft(wanted))
		// Once the song has settled, a song link can play if the browser allows it.
		if (wanted && !reload && !import.meta.env.DEV && asked.linked)
			queueMicrotask(() => {
				context ??= new AudioContext()
				if (context.state === 'running') play(false)
			})
		if (import.meta.env.DEV && asked.room) sit((roomAsked = asked.room))
		setBooted(true)
		const timer = setInterval(tick, 50)
		return () => {
			clearInterval(timer)
			window.removeEventListener('pagehide', cancelOpening)
			window.removeEventListener('pagehide', keepHome)
			cancelOpening()
			room?.close()
			narrow.removeEventListener('change', fit)
			if (playing) stop()
		}
	}

	return {
		name,
		text,
		setText: typed,
		parsed,
		song,
		whole,
		sections,
		only,
		playSection,
		moveTo,
		remove,
		repeat,
		addSection,
		preview: arranged,
		setPreview: setArranged,
		previewSong,
		taste,
		folders,
		colors,
		activeVoice,
		chooseVoice,
		score,
		key,
		isMuted,
		mutedSet,
		toggleVoice,
		caret,
		follow,
		marks,
		wanted,
		reveal,
		showNote,
		looping,
		toggleLoop,
		audition,
		draw,
		rollVoice,
		hearBrick,
		stopSample,
		piano,
		togglePiano,
		padOpen,
		togglePad,
		mod,
		setMod,
		target,
		pickBar,
		harmony,
		chordNow,
		hearChord,
		holdChord,
		tapChord,
		addChordVoice,
		inGame,
		fx,
		setFx,
		own,
		pickSource,
		songsOpen,
		setSongsOpen,
		view,
		setView,
		recovery,
		audio,
		setVolume,
		transport,
		onPlay,
		backing,
		setBacking,
		levelOf,
		setLevel,
		texts: () => Object.fromEntries((faceplate() ? [...names(), HOME] : names()).map((n) => [n, texts[n]])),
		loop,
		bricksOpen,
		toggleBricks,
		fresh,
		dragging,
		setDragging,
		live,
		pos,
		levels,
		setLevels,
		length,
		elapsed,
		nowPlaying,
		play,
		toggle,
		seek,
		scrub,
		letGo,
		// User selection (not boot, Back, or draft recovery). The inspector may
		// leave the song stopped for a while before Play.
		pick(n) {
			if (name() !== n) setVisit((v) => v + 1)
			pick(n)
			const s = song()
			if (s && synth && atStart()) opening = prepareOpening(synth.S, s)
		},
		create,
		drop,
		rename,
		changeKey,
		save,
		canSave,
		unsaved,
		fateOf,
		discard,
		undo,
		gone,
		boot,
		go,
		link,
		panel,
		setPanel,
		guide,
		setGuide,
		faceplate,
	}
})
