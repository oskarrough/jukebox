// Rain on a tin roof, added up from single drops (dsp/roof.blood). The roof is linear, so a bough's worth of water or a
// whole shower is its drops summed: only the drops cost real time, and dsp.js renders those ahead.

const spread = (n) => {
	// mulberry32: the same rain every time
	n = (n + 0x6d2b79f5) | 0
	let t = Math.imul(n ^ (n >>> 15), 1 | n)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export function dice(seed) {
	let n = seed | 0
	return () => {
		n = (n + 0x6d2b79f5) | 0
		return spread(n)
	}
}
// Between -1 and 1, mostly near 0.
export const near = (r) => (r() + r() + r() - 1.5) / 1.5

const SHOWER = 3 // seconds before a shower comes round again
const HEAVY = 260 // drops a second at x
const LOUDEST = 250 // a full bough's raw peak; tuned
const BITE = 3.6 // how hard the loudest hits lean on the ear, like a close microphone; tuned

const drops = (n, seed, make) => {
	const r = dice(seed)
	return Array.from({ length: n }, (_, i) => make(r, i))
}
const anywhere = (r) => ({ sheet: Math.floor(r() * 3), x: 0.08 + 0.84 * r(), y: 0.05 + 0.9 * r() })
// The drops every shower and bough is made of. `s` is how long each is worth keeping.
const SMALL = drops(24, 5, (r) => ({ mm: 0.7 + 1.1 * r() ** 2, ...anywhere(r), s: 0.35 }))
const FAT = drops(12, 6, (r) => ({ mm: 2 + 2.4 * r() ** 2, ...anywhere(r), s: 0.6 }))
const BIG = drops(12, 7, (r, i) => ({
	mm: 2.6 + 2.2 * r(),
	sheet: i % 4 ? 1 : anywhere(r).sheet,
	x: 0.5 + 0.3 * near(r),
	y: 0.5 + 0.4 * near(r),
	s: 0.6,
}))

// How many ways each hit lands. A drop in time hits the same place, left and right in turn; a stray one falls anywhere.
export const TAKES = { drop: 4, stray: 8, bough: 4, hand: 8, rain: 1 }
export const HANDS = 16 // big drops in a bough

// The drops of a hit, as [drop, seconds in, how much].
function recipe({ kind, vel, take }) {
	const r = dice(100 * take + kind.length)
	const pick = (list) => list[Math.floor(r() * list.length)]
	if (kind === 'drop' || kind === 'stray') {
		const mm = 1.5 + 0.9 * vel
		const place = kind === 'stray' ? anywhere(r) : { sheet: take % 2 ? 2 : 0, x: 0.31 + 0.03 * near(r), y: 0.23 + 0.02 * near(r) }
		return [[{ mm, ...place, s: 0.6 }, 0, (kind === 'stray' ? 1.9 : 3.3) * vel]]
	}
	const list = []
	if (kind === 'rain') {
		const thick = (vel / 0.8) ** 2
		for (let t = 0; (t -= Math.log(1 - r()) / HEAVY) < SHOWER;) {
			if (r() < thick) list.push([pick(SMALL), t, 0.8 * (0.7 + 0.6 * r())])
			if (r() < thick * 0.05) list.push([pick(FAT), t, 0.7 * (0.7 + 0.6 * r())])
		}
		return list
	}
	const hands = kind === 'hand' ? 1 : HANDS
	for (let i = 0; i < hands; i++) list.push([pick(BIG), i ? 0.016 * r() ** 2 : 0, 0.75 * vel])
	for (let i = 0; i < hands * 8; i++) list.push([pick(SMALL), 0.004 - 0.05 * Math.log(1 - 0.997 * r()), 1.2 * vel])
	return list
}

export const dropKey = (sr, { mm, sheet, x, y }) => `roof:${sr}:${[mm, sheet, x, y].map((n) => n.toFixed(3)).join()}`
export const hitKey = (sr, { kind, vel, take }) => `roof:${sr}:${kind}:${vel}:${take}`

// Every drop a hit needs.
export const dropsOf = (hit) => [...new Set(hit.kind === 'rain' ? [...SMALL, ...FAT] : recipe(hit).map(([drop]) => drop))]

// What a track's event strikes. A tap with no score behind it takes its strength alone.
export function hitOf(vel, event) {
	const v = Math.round(vel * 20) / 20
	const kind = event?.rain ? 'rain' : (event?.lands?.kind ?? (vel > 0.95 ? 'bough' : 'drop'))
	return { kind, vel: v, take: (event?.lands?.take ?? 0) % TAKES[kind] }
}

function mixEar(out, x, off, at, len, n, much) {
	const first = len < n - at ? len : n - at
	for (let i = 0; i < first; i++) out[at + i] += much * x[off + i]
	for (let i = first; i < len; i++) out[i - first] += much * x[off + i]
}

function scaleEars(ears, n, rain) {
	const k = BITE / LOUDEST
	for (let c = 0; c < 2; c++) {
		const out = ears[c]
		if (rain) for (let i = 0; i < n; i++) out[i] *= k
		else for (let i = 0; i < n; i++) out[i] = Math.tanh(Math.fround(out[i] * k))
	}
}

// Both ears of a hit, from `sound(drop)`, the samples of one drop: the left ear, then the right. A shower is a
// thousand drops, so this stops for breath often enough to share a frame with the page.
export function* addUp(sr, hit, sound) {
	const rain = hit.kind === 'rain'
	const list = recipe(hit).map(([drop, at, much]) => [sound(drop), Math.round(at * sr), much])
	const n = rain ? SHOWER * sr : Math.max(...list.map(([x, at]) => at + x.length / 2))
	const ears = [new Float32Array(n), new Float32Array(n)]
	for (const [i, [x, at, much]] of list.entries()) {
		if (i % 32 === 31) yield
		const len = x.length / 2
		mixEar(ears[0], x, 0, at, len, n, much)
		mixEar(ears[1], x, len, at, len, n, much)
	}
	yield
	scaleEars(ears, n, rain)
	if (rain) far(ears, hit.vel, sr)
	return ears
}

// The rest of the shower, too far off to count: it thins less than the drops nearby do.
function far(ears, vel, sr) {
	const much = 0.085 * (vel / 0.8) ** 0.6
	const [a, b] = [3820, 360].map((hz) => 1 - Math.exp((-2 * Math.PI * hz) / sr))
	ears.forEach((out, ear) => {
		let seed = (900 + ear) | 0
		let low = 0
		let hum = 0
		for (let i = 0; i < out.length; i++) {
			seed = (seed + 0x6d2b79f5) | 0
			const n = (seed + 0x6d2b79f5) | 0
			let t = Math.imul(n ^ (n >>> 15), 1 | n)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296
			low += (r * 2 - 1 - low) * a
			hum += (low - hum) * b
			out[i] += much * (low - 0.8 * hum)
		}
	})
}
