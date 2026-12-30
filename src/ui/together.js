// Shared loopjam over Jam's own sync protocol (jam/sync/sync.js, jam/src/transport/local.js).
// Four open seats (seat1..seat4) round the table: anyone can sit at a free ring, draw with their own
// surface and sound, move to another free ring, or leave with their drawing still playing.
import { chordOf, triadOf } from '../../jam/src/instruments/lib/kit.js'
import { loadBacking, whyNotLoaded } from '../../tools/backings.js'
import { fromMidi } from '../key.js'

export const LOOPJAM_NAME = /^[a-z0-9][a-z0-9-]{2,31}$/
export const SEATS = ['seat1', 'seat2', 'seat3', 'seat4']

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const PALETTE = ['#e0607e', '#f2a541', '#5fb49c', '#6c8ead', '#b07cc6', '#e9d758', '#ef8354', '#7fc8f8']
const DEFAULT_LOOP = { bpm: 96, beatsPerBar: 4, bars: 4 }
const WS_URL = /^wss?:\/\/[^/\s?#]+(\/[^\s?#]*)?$/
const LOOPBACK = /^ws:\/\/(localhost|127\.0\.0\.1):\d{2,5}\/?$/

export function newLoopjamId() {
	const bytes = new Uint8Array(8)
	crypto.getRandomValues(bytes)
	return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}

const hue = (id) => PALETTE[[...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length]

// Resolves which relay URL to use from env overrides, or null to probe the current origin.
export function relayUrlOf({ prod, devTest, dev = false } = {}) {
	if (dev && devTest) return LOOPBACK.test(devTest) ? devTest : null
	if (prod) return WS_URL.test(prod) ? prod : null
	return null
}

function chordSymbol(root, scale, deg) {
	const [r, third, fifth] = triadOf({ root, scale }, deg)
	const flat = /b/.test(root) || root === 'F' || (scale?.includes('minor') && ['D', 'G', 'C'].includes(root))
	const name = fromMidi(r, flat).replace(/-?\d+$/, '')
	const i1 = (third - r + 12) % 12
	const i2 = (fifth - r + 12) % 12
	const suffix = i1 === 3 && i2 === 6 ? 'dim' : i1 === 3 ? 'm' : ''
	return name + suffix
}

// A silent chord loop derived from the room's shared loop: tunes Strum and Bloom and sets
// key, tempo and meter with zero backing voices. Always matches what Jam's eye (harmony.js) shows.
export function loopScore(loop = DEFAULT_LOOP) {
	const bpm = Math.round(loop?.bpm || DEFAULT_LOOP.bpm)
	const beats = loop?.beatsPerBar === 3 ? 3 : 4
	const bars = Math.max(1, Math.round(loop?.bars || loop?.chords?.length || DEFAULT_LOOP.bars))
	const root = loop?.root || 'A'
	const scale = loop?.scale || 'minor pent'
	const minor = scale === 'minor pent' || scale === 'dorian'
	const key = `${root}${minor ? 'm' : ''}`
	const chords = Array.from({ length: bars }, (_, b) =>
		chordSymbol(root, scale, chordOf({ root, scale, chords: loop?.chords }, b).deg),
	).join(' | ')
	const meter = beats === 4 ? '' : `beats ${beats}\n`
	return `title Loopjam
key ${key}
tempo ${bpm}
${meter}reverb 0.38

pattern A
chords | ${chords} |

loop A
`
}

// Rewrites the tempo of a shared song-part backing score so everyone hears the shared room BPM.
export function applyTempo(text, pattern, bpm) {
	if (!text || !Number.isFinite(bpm)) return text
	const next = Math.round(bpm)
	let out = text.replace(/^tempo\s+\d+(?:\.\d+)?/m, `tempo ${next}`)
	if (!/^tempo\s+/m.test(out)) out = `tempo ${next}\n${out}`
	if (pattern) {
		const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
		out = out.replace(new RegExp(`^(pattern\\s+${escaped}\\b[^\\n]*?)\\btempo=\\d+(?:\\.\\d+)?`, 'm'), `$1tempo=${next}`)
	}
	return out
}

// Probes the current origin for a roughjam relay (/sync/relay returning x-roughjam-relay: 1),
// so jukebox.0sk.ar and local previews connect to their own WebSocket relay on /sync/ws.
async function probeOriginRelay() {
	if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return null
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), 800)
	try {
		const res = await fetch('/sync/relay', { method: 'HEAD', cache: 'no-store', signal: controller.signal })
		if (res.headers.get('x-roughjam-relay') !== '1') return null
		return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/sync/ws`
	} catch {
		return null
	} finally {
		clearTimeout(timer)
	}
}

// Checks whether a song's pattern can be shared as a loopjam backing, and returns either
// { ok: true, backing: { text, pattern, title }, loop: { bpm, beatsPerBar, bars } }
// or { ok: false, why } in plain words.
export function shareablePart(text, pattern) {
	if (!pattern) return { ok: false, why: 'This song has no pattern to loop yet.' }
	if (typeof text !== 'string' || text.length > 60_000) return { ok: false, why: 'This score is too large to share.' }
	const loaded = loadBacking(text, pattern)
	const why = whyNotLoaded(loaded, pattern)
	if (why) {
		if (why === 'has mistakes') return { ok: false, why: 'Fix the score mistakes before sharing this part.' }
		if (why === 'no key set') return { ok: false, why: 'Add a key to the song before sharing this part.' }
		if (why === 'nothing written') return { ok: false, why: 'This part has nothing written in it yet.' }
		if (why.endsWith('beats a bar')) return { ok: false, why: `Loopjams only support 3 or 4 beats a bar (this part has ${why}).` }
		if (why.endsWith('steps a beat')) return { ok: false, why: `Loopjams need 4 steps a beat (this part has ${why}).` }
		if (why.endsWith('bars')) return { ok: false, why: `This part is ${why} long; loopjams need a multiple of 4 bars.` }
		return { ok: false, why: `Can’t jam on this part yet: ${why}.` }
	}
	const [sec] = loaded.sections
	if (!sec) return { ok: false, why: 'This part has nothing written in it yet.' }
	if (sec.bend) return { ok: false, why: 'Choose a part with a steady tempo to play together.' }
	if (sec.tempo < 30 || sec.tempo > 300) return { ok: false, why: `Loopjams support 30 to 300 BPM (this part is ${sec.tempo}).` }
	if (sec.bars > 64) return { ok: false, why: `Loopjams support up to 64 bars (this part has ${sec.bars}).` }
	return {
		ok: true,
		backing: { text, pattern, title: loaded.song.title || pattern },
		loop: { bpm: sec.tempo, beatsPerBar: sec.beats, bars: sec.bars },
	}
}

// Joins a loopjam room. Returns a controller for the table, clock anchor, seats, cursors and cleanup.
export async function joinLoopjam(roomId, { name = '', initial, resync, onLoop, onBacking, onPeers } = {}) {
	if (!LOOPJAM_NAME.test(roomId)) return null
	const url =
		relayUrlOf({
			prod: import.meta.env?.VITE_JUKEBOX_RELAY,
			devTest: import.meta.env?.VITE_JAM_TEST_RELAY,
			dev: import.meta.env?.DEV,
		}) ?? (await probeOriginRelay())
	const room = `jb:${roomId}`
	let myName = String(name || '')
		.trim()
		.slice(0, 24)
	const transport = url
		? (await import('../../jam/sync/sync.js')).createTransport({ url, room, name: myName, seat: 'out' })
		: (await import('../../jam/src/transport/local.js')).createLocalTransport({ room, name: myName, seat: 'out' })

	const { clock } = transport
	let welcomed = false
	let connected = false
	let mySeat = -1
	let dirtySnapshot = null
	let closed = false
	let seeded = false
	const latestSeats = new Map()
	const subs = new Set()

	const notify = (kind, payload) => {
		for (const sub of subs) sub[kind]?.(payload)
	}

	const seatIndex = (id) => SEATS.indexOf(id)
	const otherAt = (i) => {
		const id = SEATS[i]
		return transport.peers.find((p) => p.seat === id && p.id !== transport.id) ?? null
	}
	const holderAt = (i) => {
		const id = SEATS[i]
		return transport.peers.find((p) => p.seat === id) ?? null
	}
	const firstFree = () => SEATS.findIndex((_, i) => !otherAt(i))

	function sit(i) {
		if (closed || i < 0 || i >= SEATS.length) return false
		if (otherAt(i)) return false
		if (mySeat === i) return true
		mySeat = i
		dirtySnapshot = null
		transport.setMe({ seat: SEATS[i] })
		notify('onSeat', i)
		return true
	}

	function stand() {
		if (closed || mySeat < 0) return
		mySeat = -1
		dirtySnapshot = null
		transport.setMe({ seat: 'out' })
		notify('onSeat', -1)
	}

	// Median filter between AudioContext.currentTime and performance.now(), as in src/ui/room.js.
	const lead = []
	function leadOf(context) {
		const now = context.currentTime - performance.now() / 1000
		const middle = () => lead.toSorted((a, b) => a - b)[lead.length >> 1]
		if (lead.length && Math.abs(now - middle()) > 0.1) lead.length = 0
		lead.push(now)
		if (lead.length > 40) lead.shift()
		return middle()
	}

	function anchor(context) {
		const loop = clock.loopAt()
		if (!welcomed || !loop) return null
		let origin = leadOf(context) + clock.toLocal(loop.origin) / 1000
		const round = (loop.bars * loop.beatsPerBar * 60) / loop.bpm
		// Keep elapsed >= 0 even if the room's origin is momentarily ahead of the local audio clock.
		if (round > 0 && origin > context.currentTime) origin -= Math.ceil((origin - context.currentTime) / round) * round
		return origin
	}

	function publish(i, data, opts) {
		if (closed || i !== mySeat) return
		if (!connected) {
			dirtySnapshot = { seat: i, data }
			return
		}
		dirtySnapshot = null
		transport.edit(SEATS[i], data, opts)
	}

	function setName(next) {
		myName = String(next || '')
			.trim()
			.slice(0, 24)
		if (closed) return myName
		transport.setMe({ name: myName })
		notify('onPeers', transport.peers)
		return myName
	}

	function cursor(i, x, y, down) {
		if (closed || i !== mySeat) return
		transport.cursor(x, y, down, SEATS[i], myName)
	}

	function occupant(i) {
		const p = holderAt(i)
		if (!p) return { name: '', label: 'sit', me: false }
		const me = p.id === transport.id
		const label = p.name || (me ? 'you' : `player ${i + 1}`)
		return { name: label, label, me }
	}

	function audience() {
		const all = transport.peers
		if (all.length < 2) return []
		return all.map((p) => ({
			id: p.id,
			name: p.name || (p.id === transport.id ? 'you' : 'friend'),
			color: hue(p.id),
			seat: seatIndex(p.seat),
			near: -1,
			place: -1,
			me: p.id === transport.id,
		}))
	}

	transport.on('status', (s) => {
		connected = !!s.connected
		notify('onStatus', { connected })
	})

	transport.on('welcome', ({ loop, seats }) => {
		welcomed = true
		connected = true
		const existingBacking = seats?.backing?.data
		if (existingBacking?.text && existingBacking?.pattern) {
			seeded = true
			onBacking?.(existingBacking)
		} else if (initial?.backing && !seeded) {
			seeded = true
			if (initial.loop) transport.setLoop(initial.loop)
			transport.edit('backing', initial.backing, { now: true })
			onBacking?.(initial.backing)
		}
		onLoop?.(initial?.loop && !existingBacking ? { ...loop, ...initial.loop } : loop)
		// Apply existing seat snapshots from the room, except a seat we kept editing while briefly offline.
		for (const [id, entry] of Object.entries(seats || {})) {
			const i = seatIndex(id)
			if (i < 0 || !entry?.data) continue
			if (dirtySnapshot && dirtySnapshot.seat === i && !otherAt(i)) continue
			latestSeats.set(i, entry.data)
			notify('onApply', { seat: i, data: entry.data, immediate: true })
		}
		// Sit down at our previous seat if still free, else take the first free ring.
		if (mySeat >= 0 && !otherAt(mySeat)) {
			transport.setMe({ seat: SEATS[mySeat] })
			if (dirtySnapshot && dirtySnapshot.seat === mySeat) {
				const pending = dirtySnapshot
				dirtySnapshot = null
				transport.edit(SEATS[pending.seat], pending.data)
			}
		} else {
			const free = firstFree()
			mySeat = free
			dirtySnapshot = null
			transport.setMe({ seat: free >= 0 ? SEATS[free] : 'out' })
			notify('onSeat', mySeat)
		}
		onPeers?.(transport.peers)
		notify('onPeers', transport.peers)
		resync?.()
	})

	transport.on('peers', (peers) => {
		// If someone else's seat collided with ours on a race, the earlier arrival keeps it.
		if (mySeat >= 0) {
			const me = peers.find((p) => p.id === transport.id)
			const rival = peers.find((p) => p.seat === SEATS[mySeat] && p.id !== transport.id)
			if (rival && me && (rival.joinedAt < me.joinedAt || (rival.joinedAt === me.joinedAt && rival.id < me.id))) {
				const free = firstFree()
				mySeat = free
				transport.setMe({ seat: free >= 0 ? SEATS[free] : 'out' })
				notify('onSeat', mySeat)
			}
		}
		onPeers?.(peers)
		notify('onPeers', peers)
	})

	transport.on('apply', ({ seat, data, local }) => {
		if (seat === 'backing' && data?.text && data?.pattern) {
			seeded = true
			onBacking?.(data)
			return
		}
		const i = seatIndex(seat)
		if (i < 0 || !data) return
		latestSeats.set(i, data)
		if (local) return
		notify('onApply', { seat: i, data, immediate: false })
	})

	transport.on('cursor', (c) => {
		const i = seatIndex(c.seat)
		if (i < 0) return
		notify('onCursor', { ...c, seat: i })
	})

	transport.on('loop', () => {
		onLoop?.(clock.latestLoop())
		resync?.()
	})

	function setTempo(bpm) {
		if (closed) return
		const next = Math.max(50, Math.min(180, Math.round(bpm)))
		transport.setLoop({ bpm: next })
		return next
	}

	return {
		id: roomId,
		relay: url,
		transport,
		sit,
		stand,
		setName,
		setTempo,
		mySeat: () => mySeat,
		otherAt,
		occupant,
		audience,
		anchor,
		publish,
		cursor,
		peers: () => transport.peers,
		connected: () => connected,
		subscribe(handlers) {
			subs.add(handlers)
			// Catch a late subscriber up on what's already in the room.
			if (welcomed) {
				for (let i = 0; i < SEATS.length; i++) {
					const data = latestSeats.get(i) ?? transport.seatAt(SEATS[i])
					if (data) handlers.onApply?.({ seat: i, data, immediate: true })
				}
				handlers.onSeat?.(mySeat)
				handlers.onPeers?.(transport.peers)
			}
			return () => subs.delete(handlers)
		},
		status: () => ({
			id: roomId,
			welcomed,
			connected,
			seat: mySeat,
			peers: transport.peers.length,
			relay: url,
			loop: clock.loopAt(),
		}),
		close() {
			closed = true
			subs.clear()
			transport.close()
		},
	}
}
