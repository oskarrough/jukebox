// A scrolling piano roll of the song, after the score view in Simon Willison's
// Scrimshaw Jukebox (https://tools.simonwillison.net/scrimshaw-jukebox, Apache
// License 2.0, see LICENSE here). Notes slide left past the yellow line as they
// play; each drum voice has a lane of step blocks along the bottom (the whole
// screen when there's no melody); muted voices fade out. A song with a chord
// row has its chords along the top, under the pattern names.
import { barAtTime, barTime, stepTime } from './tempo.js'

// Caran d'Ache pigments (see --c-* in app.css), spelled out because roll.js has no CSS.
// Widely separated pigments first, so small ensembles differ most clearly.
const COLORS = [
	'lab(51.0916 62.7477 41.8985)', // vermilion
	'lab(44.5032 -23.5638 -46.1849)', // cerulean blue
	'lab(72.5603 -41.5438 62.4397)', // chrome green 1
	'lab(34.7926 53.7108 -27.3196)', // violet pale
	'lab(85.3861 16.208 93.4389)', // chrome yellow
	'lab(41.2198 3.80537 23.9634)', // raw umber
	'lab(59.2648 -49.2568 3.41769)', // cobalt green
	'lab(30.2304 28.9849 -71.6502)', // cobalt blue
	'lab(84.6744 6.12866 46.9872)', // naples yellow
	'lab(70.024 -1.25023 -9.22515)', // french grey
	'lab(59.173 20.487 -39.7255)', // heliotrope
	'lab(67.5775 68.3862 -12.7348)', // pink
	'lab(30.5325 -23.1375 -0.1884)', // chrome green 3
	'lab(35.14 42.75 14.27)', // purple lake
	'lab(52.2011 -37.329 34.1102)', // sap green
	'lab(65.1177 53.6556 66.5807)', // marigold
	'lab(98.6917 0.0397944 0.116489)', // white
	'lab(51.212 67.8799 10.8645)', // opera
	'lab(43.3265 -45.1403 -17.333)', // turkey green
	'lab(65.9893 -26.7224 -32.2677)', // light blue
]

// Drums and melody share the sequence: no independently reused colours.
export function voiceColors(song) {
	return song.voices.map((_, i) => COLORS[i % COLORS.length])
}

const ranges = new WeakMap()

// The pitch range of every note in the song, with a little room either side.
function range(song) {
	if (!ranges.has(song)) {
		let lo = 127
		let hi = 0
		let maxDur = 0.2
		// how far a note held into the next pattern rings past the end of its timeline
		let over = 0
		for (const tl of [song.intro, song.loop])
			for (const e of tl.events) {
				if (e.d > maxDur) maxDur = e.d
				if (e.carried || song.voices[e.v]?.offset > 0) over = Math.max(over, e.t + e.d - tl.dur)
				if (e.m) for (const m of e.m) [lo, hi] = [Math.min(lo, m), Math.max(hi, m)]
			}
		// a melodic voice with nothing written yet still gets room for notes
		const melodic = lo <= hi || song.voices.some((v) => !v.drum)
		if (lo > hi) [lo, hi] = [48, 72]
		const drums = song.voices.flatMap((v, i) => (v.drum ? [i] : []))
		const drumLane = new Int32Array(song.voices.length).fill(-1)
		drums.forEach((v, lane) => (drumLane[v] = lane))
		const chorded = [song.intro, song.loop].some((tl) => tl.sections.some((s) => s.chords?.length))
		ranges.set(song, {
			lo: Math.floor(lo) - 2,
			hi: Math.ceil(hi) + 2,
			maxDur,
			over,
			melodic,
			drums,
			drumLane,
			chorded,
			colors: voiceColors(song),
		})
	}
	return ranges.get(song)
}

// First index in sorted `events` whose `e.t >= minT`.
function firstAt(events, minT) {
	let lo = 0
	let hi = events.length
	while (lo < hi) {
		const mid = (lo + hi) >>> 1
		if (events[mid].t < minT) lo = mid + 1
		else hi = mid
	}
	return lo
}

// Where everything goes on a `W`×`H` roll of `song` at `at` seconds from its
// start (past its length means it has looped), its pitches and lanes those
// of `frame`, so a song being edited holds still.
// The strip along the top that means time, whatever is under it: bar numbers
// and pattern names, dragged to move through the song.
const TAPE = 18
// How many seconds a roll `W` wide shows.
export const across = (W) => (W < 500 ? 4.5 : 7)

// Your take (see src/track/take.js) joined to `frame`, so the roll has room for its pitches and a lane for
// each of its drum rows.
const joined = new WeakMap()
function withTake(frame, take) {
	const made = joined.get(take)
	if (made?.of === frame) return made.frame
	const all = {
		voices: [...frame.voices, ...take.voices],
		intro: { ...frame.intro, events: [...frame.intro.events, ...take.events] },
		loop: frame.loop,
	}
	joined.set(take, { of: frame, frame: all })
	return all
}
// When a note of your take shows, in seconds from the song's start. While the song plays, where you
// played it and nowhere else: a note ahead of the playhead would be one you haven't played. Stopped,
// wherever its place in the loop is on screen.
function takeTimes(song, take, e, windows) {
	if (take.live || e.t < song.intro.dur || !song.loop.dur) return [e.t]
	const into = (e.t - song.intro.dur) % song.loop.dur
	return windows.flatMap(([tl, off]) => (tl === song.loop ? [off + into] : []))
}

function layout(song, at, W, H, frame = song) {
	const { lo, hi, maxDur, melodic, drums, drumLane, chorded, colors } = range(frame)
	const span = across(W)
	const pre = span * 0.22 // of them already played
	const pps = W / span
	const x0 = W * 0.22
	// the notes below the pattern names, and the chords if there are any
	const head = chorded ? 36 : 22
	// a lane per drum voice: the whole screen below the pattern names without
	// melody, otherwise up to two fifths of it at the bottom; on a short roll
	// they give way, down to a sliver each, so every pitch keeps its own row
	// above them
	const rows = hi - lo + 1
	const room = (H - 6 - head - 10 - 3 * rows) / (drums.length || 1)
	const laneH = !drums.length
		? 0
		: melodic
			? Math.max(5, Math.min(14, (H * 0.4) / drums.length, room))
			: Math.min(72, (H - head - 6) / drums.length)
	const drumTop = melodic ? H - 6 - drums.length * laneH : head
	// never taller than fits: the lowest note ends above the lanes
	const noteH = Math.max(0.5, (drumTop - head - 6 - (drums.length ? 4 : 0)) / rows)
	// the intro once, then as many turns of the loop as are on screen, or ring on into it
	const { over } = range(song)
	const a = at - pre
	const z = at + span - pre
	const windows = []
	if (a < song.intro.dur + over) windows.push([song.intro, 0])
	if (song.loop.dur) {
		const k0 = Math.max(0, Math.floor((a - over - song.intro.dur) / song.loop.dur))
		const early = Math.min(0, song.loop.events[0]?.t ?? 0)
		const k1 = Math.floor((z - early - song.intro.dur) / song.loop.dur)
		for (let k = k0; k <= k1 && k < k0 + 4 + Math.ceil(over / song.loop.dur); k++)
			windows.push([song.loop, song.intro.dur + k * song.loop.dur])
	}
	return {
		lo,
		hi,
		maxDur,
		melodic,
		drums,
		drumLane,
		chorded,
		colors,
		head,
		pps,
		x0,
		a,
		z,
		windows,
		laneH,
		drumTop,
		noteH,
		xOf: (t) => x0 + (t - at) * pps,
		yOf: (m) => head + (hi - m) * noteH,
		tOf: (x) => at + (x - x0) / pps,
	}
}

// What's under `x`,`y` on the roll: the moment `t` from the song's start,
// the pitch there `m` (a midi number with a fraction) or the drum `lane` (a
// voice's index), and the note there, else the pattern name, if any:
// { event, section, pitch, end }, the note's `pitch` the one under `y` and
// `end` when `x` is at its end. On the chords, `bar`: { section, b }. On the
// strip along the top, `tape`. With `take`, your take is on the roll too: over
// one of its notes, `yours` is that note as the surface made it.
export function hitRoll(canvas, song, at, x, y, frame, take) {
	const all = take ? withTake(frame ?? song, take) : frame
	const L = layout(song, at, canvas.clientWidth, canvas.clientHeight, all)
	const t = Math.max(0, L.tOf(x))
	const near = (t0, w) => x >= L.xOf(t0) - 3 && x <= L.xOf(t0) + w + 3
	const inLanes = L.drums.length && y >= L.drumTop - 2
	const tape = y < TAPE
	const place = {
		t,
		tape,
		m: L.melodic && !inLanes && !tape ? L.hi + 0.5 - (y - L.head) / L.noteH : null,
		lane: inLanes ? (L.drums[Math.min(L.drums.length - 1, Math.floor((y - L.drumTop) / L.laneH))] ?? null) : null,
	}
	// Your lanes aren't the song's to draw in.
	if (place.lane >= song.voices.length) place.lane = null
	// a thin note is still a finger wide to grab
	const slop = Math.max(2, (8 - L.noteH) / 2)
	// Whether `e`, played by `v` at `t`, is under the pointer, and its pitch there.
	const under = (e, v, t) => {
		const top = v.drum ? L.drumTop + L.drums.indexOf(e.v) * L.laneH : null
		const pitch = v.drum ? null : e.m.find((m) => y >= L.yOf(m) - slop && y <= L.yOf(m) + L.noteH + slop)
		const w = Math.max(2, e.d * L.pps - 1)
		return (v.drum ? y >= top && y <= top + L.laneH : pitch != null) && near(t, w) ? { pitch, w } : null
	}
	// Yours are drawn on top.
	if (take && !tape)
		for (const e of take.events)
			if (takeTimes(song, take, e, L.windows).some((t) => under(e, all.voices[e.v], t))) return { ...place, yours: e.source }
	let label = null
	if (L.chorded && y >= 18 && y < 34)
		for (const [tl, off] of L.windows) {
			const s = tl.sections.find((s) => t >= off + s.start && t < off + s.start + s.dur)
			if (s) return { ...place, bar: { section: s, b: barAtTime(s, t - off - s.start) } }
		}
	for (const [tl, off] of L.windows) {
		const s = tl.sections.find((s) => t >= off + s.start && t < off + s.start + s.dur)
		if (s && tape && near(off + s.start, 40)) label ??= s
		if (tape) continue
		for (const e of tl.events) {
			const v = song.voices[e.v]
			const start = Math.max(0, off + e.t)
			const hit = under(e, v, start)
			if (hit)
				return {
					...place,
					event: e,
					off,
					section: tl.sections[e.s],
					pitch: hit.pitch,
					end: !v.drum && hit.w > 14 && x > L.xOf(start) + hit.w - 6,
				}
		}
	}
	return label ? { ...place, section: label } : place
}

// Draws `song` at `at` seconds from its start onto `canvas`, with the voices
// named in `muted` faded and the bars in `marks` (from marksFor) lit, and the
// outline of a note about to be written, `ghost` ({ t, d, v, m }; no `m` on a
// drum), if any. With `frame`, its pitches and lanes. With `next`
// ({ pattern, bar }), that bar of the chords is outlined: where the next
// chord goes. With `take`, your take over it, in lanes after the song's.
// Returns which voices are sounding at `at`, by index.
export function drawRoll(canvas, song, at, muted, marks, ghost, frame, next, take, size) {
	if (take) frame = withTake(frame ?? song, take)
	const dpr = window.devicePixelRatio || 1
	const W = size?.w || canvas.clientWidth
	const H = size?.h || canvas.clientHeight
	if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
		canvas.width = Math.round(W * dpr)
		canvas.height = Math.round(H * dpr)
	}
	const g = canvas.getContext('2d')
	g.setTransform(dpr, 0, 0, dpr, 0, 0)
	g.fillStyle = '#0b0b0b'
	g.fillRect(0, 0, W, H)
	const { lo, hi, maxDur, melodic, drums, drumLane, chorded, colors, pps, x0, a, z, windows, laneH, drumTop, noteH, yOf } = layout(
		song,
		at,
		W,
		H,
		frame,
	)

	g.fillStyle = '#1d1d1d'
	g.fillRect(0, 0, W, TAPE)
	// a faint line at every C
	g.fillStyle = '#262626'
	if (melodic) for (let m = Math.ceil(lo / 12) * 12; m <= hi; m += 12) g.fillRect(0, Math.round(yOf(m)), W, 1)
	// a lane for every drum voice
	g.fillStyle = '#141414'
	for (let i = 0; i < drums.length; i++) g.fillRect(0, Math.round(drumTop + i * laneH), W, Math.round(laneH) - 1)

	g.font = '11px ui-monospace, monospace'
	const sounding = new Set()
	for (const [tl, off] of windows) {
		for (const s of tl.sections)
			for (let b = 0; b < s.bars; b++) {
				const bt = off + s.start + barTime(s, b)
				const width = barTime(s, b + 1) - barTime(s, b)
				if (bt + width < a || bt > z) continue
				const x = Math.round(x0 + (bt - at) * pps)
				// the bar the caret is in
				if (marks && (marks.whole.has(s.name) || marks.bars.has(`${s.name}:${b}`))) {
					g.fillStyle = '#ffffff14'
					g.fillRect(x, 0, Math.round(width * pps), H)
				}
				g.fillStyle = b === 0 ? '#555' : '#2c2c2c'
				g.fillRect(x, 0, 1, H)
				if (b === 0) {
					g.fillStyle = '#999'
					g.fillText(s.name + (s.trans ? (s.trans > 0 ? '+' : '') + s.trans : ''), x + 4, 13)
				} else {
					g.fillStyle = '#666'
					g.fillText(b + 1, x + 4, 13)
				}
				if (chorded && next?.pattern === s.name && next.bar === b) {
					g.strokeStyle = '#ffd96b99'
					g.setLineDash([3, 3])
					g.strokeRect(x + 1.5, 19.5, Math.round(width * pps) - 3, 14)
					g.setLineDash([])
				}
			}
		// the chords, each from where it starts, the one sounding bright
		if (chorded)
			for (const s of tl.sections) {
				for (const c of s.chords ?? []) {
					const t = off + s.start + stepTime(s, c.step)
					const end = off + s.start + stepTime(s, c.step + c.len)
					const w = (end - t) * pps
					if (t > z || end < a) continue
					const x = Math.round(x0 + (t - at) * pps)
					const on = at >= t && at < end
					g.fillStyle = on ? '#ffffff30' : '#ffffff12'
					g.fillRect(x + 1, 20, Math.max(1, w - 2), 13)
					g.save()
					g.beginPath()
					g.rect(x + 1, 18, Math.max(1, w - 4), 16)
					g.clip()
					g.fillStyle = on ? '#fff' : '#ccc'
					g.fillText(c.sym, x + 5, 30)
					g.restore()
				}
			}
		const evs = tl.events
		const start = firstAt(evs, a - off - maxDur)
		for (let i = start; i < evs.length; i++) {
			const e = evs[i]
			const t = Math.max(0, off + e.t)
			if (t > z) break
			note(e, song.voices[e.v], t)
		}
	}
	if (take) for (const e of take.events) for (const t of takeTimes(song, take, e, windows)) note(e, frame.voices[e.v], t)
	// One note or hit `e`, played by `v` at `t`.
	function note(e, v, t) {
		if (t > z || t + (e.d || 0.05) < a) return
		const dim = muted.has(v.name)
		const x = x0 + (t - at) * pps
		const on = at >= t && at < t + (v.drum ? Math.max(e.d, 0.12) : e.d || 0.08)
		if (on && !dim) sounding.add(e.v)
		g.fillStyle = colors[e.v]
		if (v.drum) {
			// a block per hit like the step pads: a ghost note is faint, an accent has an edge
			const pad = laneH > 10 ? 2 : 1
			const bx = Math.round(x)
			const by = Math.round(drumTop + drumLane[e.v] * laneH) + pad
			const bw = Math.max(2, Math.round(e.d * pps - 1))
			const bh = Math.max(1, Math.round(laneH) - 1 - 2 * pad)
			g.globalAlpha = (dim ? 0.2 : on ? 1 : t > at ? 0.85 : 0.4) * (e.vel < 0.6 ? 0.5 : 1)
			g.fillRect(bx, by, bw, bh)
			if (e.vel >= 1 && bw > 6 && bh > 6) {
				g.strokeStyle = '#0008'
				g.lineWidth = 2
				g.strokeRect(bx + 1, by + 1, bw - 2, bh - 2)
			}
			return
		}
		const w = Math.round(Math.max(2, e.d * pps - 1))
		const h = Math.max(2, Math.round(noteH) - (noteH > 4 ? 1 : 0))
		g.globalAlpha = dim ? 0.15 : on ? 1 : t > at ? 0.78 : 0.38
		for (const m of e.m) g.fillRect(Math.round(x), Math.round(yOf(m)), w, h)
		if (on && !dim) {
			g.fillStyle = '#fff'
			g.globalAlpha = 0.55
			for (const m of e.m) g.fillRect(Math.round(x), Math.round(yOf(m)), 2, h)
		}
	}
	// The step in hand (src/track/take.js): an outline round what it sounded. Where it is now is the sheet's
	// and the inspector's to say.
	if (take?.picked)
		for (const e of take.events) {
			if (!take.picked.is(e.source)) continue
			for (const t of takeTimes(song, take, e, windows)) {
				if (t > z || t + (e.d || 0.05) < a) continue
				const x = Math.round(x0 + (t - at) * pps)
				const w = Math.round(Math.max(2, e.d * pps - 1))
				const h = Math.max(2, Math.round(noteH) - (noteH > 4 ? 1 : 0))
				g.globalAlpha = 1
				g.lineWidth = 1.5
				g.strokeStyle = '#fff'
				for (const m of e.m) g.strokeRect(x - 1.5, Math.round(yOf(m)) - 1.5, w + 3, h + 3)
			}
		}
	if (ghost) {
		const lane = drums.indexOf(ghost.v)
		const x = Math.round(x0 + (ghost.t - at) * pps) + 0.5
		const y = ghost.m == null ? Math.round(drumTop + lane * laneH) + 1.5 : Math.round(yOf(ghost.m)) + 0.5
		const h = ghost.m == null ? Math.round(laneH) - 4 : Math.max(2, Math.round(noteH) - 1)
		g.globalAlpha = 0.9
		g.strokeStyle = colors[ghost.v]
		g.lineWidth = 1
		g.strokeRect(x, y, Math.max(2, Math.round(ghost.d * pps) - 2), h)
	}
	g.globalAlpha = 1
	g.fillStyle = '#ffd96b'
	g.fillRect(Math.round(x0), 0, 2, H)
	g.fillRect(Math.round(x0) - 4, 0, 10, 4)
	return sounding
}
