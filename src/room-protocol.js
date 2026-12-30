// The relay's whole protocol, transport-agnostic. server.js (Node + ws) and worker.js (Durable Object) both wrap it.
// The server is the time authority: every timestamp on the wire is server ms from `now()`.

// Only clients that know a song import must clear inactive drawings may edit.
// A hibernated socket can still have an older attachment after a deploy.
export const PROTOCOL = 2
const current = (peer) => peer?.joined && peer.protocol === PROTOCOL

// One atomic edit on a switch. Ordinary strokes omit drawings, a new song sends {}.
// Both the relay's welcome and the tabs' seat history keep complete tracks. In particular,
// an edit on the same bar as a switch can replace that switch before it ever plays.
export function trackData(previous, data) {
	if (!data || typeof data !== 'object') return null
	if (!Object.hasOwn(data, 'drawings')) return previous?.drawings ? { ...data, drawings: previous.drawings } : data
	const { drawings, instrument } = data
	if (!plain(drawings) || !identifier(instrument) || Object.hasOwn(drawings, instrument)) return null
	const entries = Object.entries(drawings)
	if (entries.length > 16) return null
	for (const [name, drawing] of entries) {
		if (!identifier(name) || !plain(drawing) || Object.keys(drawing).length !== 2) return null
		if (!plain(drawing.state) || !plain(drawing.params) || !safe(drawing, 0)) return null
		if (Object.values(drawing.params).some((v) => typeof v === 'object')) return null
	}
	// At most 384 KiB of inactive drawings in the four tracks together, including on welcome.
	if (new TextEncoder().encode(JSON.stringify(drawings)).length > 96 * 1024) return null
	return data
}
const plain = (o) => o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype
const identifier = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(s) && s !== 'constructor'
function safe(value, depth) {
	if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return true
	if (typeof value === 'string') return value.length <= 4096
	if (depth >= 6) return false
	if (Array.isArray(value)) return value.length <= 4096 && value.every((v) => safe(v, depth + 1))
	return plain(value) && Object.entries(value).every(([k, v]) => identifier(k.toLowerCase()) && safe(v, depth + 1))
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const barMs = (l) => (l.beatsPerBar * 60000) / l.bpm
// How far ahead of now a tab has already scheduled its notes: the engine's lookahead, in ms.
export const SCHEDULED = 200
// How long a change may take to reach a tab `latency` ms away (one way), with room for a slow packet and
// a clock that's a little off.
export const reach = (latency = 0, jitter = 0) => Math.max(80, latency * 1.5 + jitter + 40)
// The furthest a peer can claim to be, one way, in ms: past that it hears a change late, not everyone later.
const FAR = 300

// A loop change lands on the next bar, and the loop keeps counting: bar 3 of the old loop is bar 3 of the new one
export function nextLoopAt(cur, patch, t) {
	const b = barMs(cur),
		at = cur.origin + Math.ceil((t - cur.origin) / b) * b
	const bar = (((Math.round((at - cur.origin) / b) % cur.bars) + cur.bars) % cur.bars) % patch.bars
	return { at, loop: { ...patch, origin: at - bar * barMs(patch) } }
}
// key and chords: kept if new ones don't look right. Chords are degrees 0..6, one per bar, at most 16.
function harmony(m, cur) {
	const h = {}
	const root = /^([A-G]|C#|Eb|F#|Ab|Bb)$/.test(m.root) ? m.root : cur.root
	const scale = typeof m.scale === 'string' && /^[a-z ]{1,20}$/.test(m.scale) ? m.scale : cur.scale
	const chords =
		Array.isArray(m.chords) && m.chords.length ? m.chords.slice(0, 16).map((d) => clamp(Math.floor(Number(d)) || 0, 0, 6)) : cur.chords
	if (root) h.root = root
	if (scale) h.scale = scale
	if (chords) h.chords = chords
	return h
}

/**
 * @param {object} io  {now, send(peerId, msg), peers() -> [peerId, info], setPeer(peerId, info), persist?(state)}
 * @param {object} [state]  previously persisted {loop, seats, seq}
 */
export function createRoom(io, state = {}) {
	const s = {
		loop: state.loop || { bpm: 96, beatsPerBar: 4, bars: 4, origin: io.now() },
		seats: state.seats || fromLanes(state.lanes),
		seq: state.seq || 0,
	}
	const peerList = () =>
		[...io.peers()]
			.filter(([, p]) => current(p))
			.map(([id, p]) => ({ id, name: p.name, seat: p.seat, color: p.color, joinedAt: p.joinedAt }))
	const broadcast = (msg, except) => {
		for (const [id, p] of io.peers()) if (id !== except && current(p)) io.send(id, msg)
	}
	// one way to the peer furthest away, in ms, as each last measured it; one that hasn't said counts as near
	const furthest = () => Math.max(0, ...[...io.peers()].map(([, p]) => (current(p) && p.rtt ? p.rtt / 2 : 0)))
	const save = () => io.persist?.({ loop: s.loop, seats: s.seats, seq: s.seq })

	function message(id, m, info) {
		if (!m || typeof m !== 'object') return
		if (m.t === 'hello' ? m.protocol !== PROTOCOL : !current(info)) return io.send(id, { t: 'reload' })
		if (m.t === 'ping') {
			// a peer says how long its round trips take, so a loop change can be set to land after it gets there
			const rtt = Number.isFinite(m.rtt) ? clamp(Math.round(m.rtt), 0, FAR * 2) : null
			if (rtt !== null && info?.joined && Math.abs(rtt - (info.rtt ?? -9)) >= 5) io.setPeer(id, { ...info, rtt })
			return io.send(id, { t: 'pong', c0: m.c0, s: io.now() })
		}

		if (m.t === 'hello') {
			io.setPeer(id, {
				joined: true,
				protocol: PROTOCOL,
				name: String(m.name || '').slice(0, 32),
				seat: m.seat ?? null,
				color: m.color ?? null,
				joinedAt: io.now(),
			})
			io.send(id, {
				t: 'welcome',
				protocol: PROTOCOL,
				id,
				now: io.now(),
				loop: s.loop,
				seats: s.seats,
				peers: peerList(),
			})
			return broadcast({ t: 'peers', peers: peerList() })
		}

		if (m.t === 'presence') {
			const p = { ...info }
			if ('seat' in m) p.seat = m.seat
			if ('name' in m) p.name = String(m.name).slice(0, 32)
			if ('color' in m) p.color = m.color
			io.setPeer(id, p)
			broadcast({ t: 'peers', peers: peerList() })
		} else if (m.t === 'edit') {
			const at = Math.max(Number(m.at) || 0, io.now())
			const seat = String(m.seat)
			if (!identifier(seat) || (m.data?.drawings !== undefined && !/^seat[1-4]$/.test(seat))) return
			// Nobody can change or clear a seat someone else is sitting in. A free seat anyone can take over.
			if (/^seat[1-4]$/.test(seat) && [...io.peers()].some(([pid, p]) => pid !== id && current(p) && p.seat === seat)) return
			const data = trackData(s.seats[seat]?.data, m.data)
			if (!data) return
			const rev = (s.seats[seat]?.rev || 0) + 1
			s.seats[seat] = { owner: id, data, at, rev }
			broadcast({
				t: 'edit',
				from: id,
				seat,
				data: m.data,
				at,
				rev,
				seq: ++s.seq,
				nonce: m.nonce,
				proposed: m.proposed,
			})
			save()
		} else if (m.t === 'cursor') {
			broadcast({ t: 'cursor', from: id, x: m.x, y: m.y, down: !!m.down, seat: m.seat, name: m.name }, id)
		} else if (m.t === 'loop') {
			const next = nextLoopAt(
				s.loop,
				{
					bpm: clamp(Number(m.bpm) || s.loop.bpm, 30, 300),
					beatsPerBar: clamp(Number(m.beatsPerBar) || s.loop.beatsPerBar, 1, 16),
					bars: clamp(Number(m.bars) || s.loop.bars, 1, 64),
					...harmony(m, s.loop),
					robots: typeof m.robots === 'boolean' ? m.robots : !!s.loop.robots,
				},
				// The first bar no tab has started scheduling by the time this reaches it, the furthest one
				// included. Sooner, and that tab's first notes of the bar are already on their way, in the old loop.
				io.now() + SCHEDULED + reach(furthest()),
			)
			const at = next.at
			s.loop = next.loop
			broadcast({ t: 'loop', loop: s.loop, at })
			save()
		}
	}

	const left = () => broadcast({ t: 'peers', peers: peerList() })

	return { message, left, state: s }
}

let n = 0
export const peerId = () => (n++).toString(36) + Math.random().toString(36).slice(2, 7)

// rooms persisted before "lane" became "seat" stored {lanes: {lane1: …}}
function fromLanes(lanes) {
	return Object.fromEntries(Object.entries(lanes || {}).map(([k, v]) => [k.replace(/^lane/, 'seat'), v]))
}
