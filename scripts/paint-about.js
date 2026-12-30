// node scripts/paint-about.js: paints the pictures on /about into src/ui/about/, with the brush, ramps and dither of
// the landscape in Jam's dial (jam/src/backdrop.js). Show each at its own size, or a whole multiple: any other size
// makes uneven pixels, and the small ones turn to mud.
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
const { GROUNDS } = await import('../jam/src/palette.js')
// Paint with Jam's actual raster, shade ramps, stipple, dithered splats and landscape. No canvas needed.
const raw = readFileSync(new URL('../jam/src/backdrop.js', import.meta.url), 'utf8').replace(
	'cv.width = W * DPR',
	'return r; cv.width = W * DPR',
)
const { raster, rng, col, mix, noise2, BAYER, paintLandscape } = await import(
	'data:text/javascript,' + encodeURIComponent(raw + '\nexport {raster,rng,col,mix,noise2,BAYER}')
)
const dir = new URL('../src/ui/about/', import.meta.url).pathname
function png(name, w, h, p) {
	const size = (n) => {
		let b = Buffer.alloc(4)
		b.writeUInt32BE(n)
		return b
	}
	function chunk(t, d) {
		const a = Buffer.concat([Buffer.from(t), d])
		return Buffer.concat([size(d.length), a, size(crc32(a))])
	}
	let data = Buffer.alloc((w * 4 + 1) * h)
	for (let y = 0; y < h; y++) data.set(p.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
	writeFileSync(
		name + '.png',
		Buffer.concat([
			Buffer.from('89504e470d0a1a0a', 'hex'),
			chunk('IHDR', Buffer.concat([size(w), size(h), Buffer.from([8, 6, 0, 0, 0])])),
			chunk('IDAT', deflateSync(data, { level: 9 })),
			chunk('IEND', Buffer.alloc(0)),
		]),
	)
}
const G = GROUNDS.vallotton,
	F = GROUNDS.flamingo,
	N = GROUNDS.nortel
const [ink, plum, night, violet, lilac, pink, gold, sun, paper, coral, flame, leaf, blue, teal] = [
	G.trees,
	G.near,
	G.far,
	...G.sky,
	G.field,
	G.sun,
	F.paper,
	F.far,
	F.sun,
	G.grass,
	N.sky[2],
	N.far,
].map(col)
const aqua = mix(col(N.sun), [0, 1, 1], 0.72),
	darkAqua = mix(teal, blue, 0.45),
	silver = mix(lilac, paper, 0.63),
	hot = mix(flame, coral, 0.25),
	yellow = col(F.sky[2])
const { PI, sin, cos, sqrt, hypot, floor, max, min, abs, atan2, exp } = Math,
	tau = 2 * PI,
	clamp = (x) => max(0, min(1, x))
let r,
	R,
	A = 0,
	X = 0,
	Y = 0
function begin(w, h, seed = 217) {
	r = raster(w, h)
	R = rng(seed)
}
function tilt(ox, oy, a, fn) {
	X = ox
	Y = oy
	A = a
	fn()
	A = X = Y = 0
}
function dot(x, y, c, a = 1, s = 0.6, b = 0, t = s, add = false, levels = 3) {
	r.stroke(X + x * cos(A) - y * sin(A), Y + x * sin(A) + y * cos(A), A + b, s, t, c, a, add, levels)
}
function streak(x, y, u, v, c, width = 1, opacity = 1, grain = 0.4) {
	let l = hypot(u - x, v - y)
	for (let i = 0; i < l + 1; i += 1 + R() * 0.7) {
		let f = clamp(i / l)
		dot(
			x + (u - x) * f + grain * (R() - 0.5),
			y + (v - y) * f + grain * (R() - 0.5),
			c,
			opacity * (0.74 + 0.26 * R()),
			1.12,
			atan2(v - y, u - x),
			width * 0.51,
			false,
			3,
		)
	}
}
function rim(x, y, w, h, c, b = 1, a = 1, from = 0, to = tau) {
	for (let q = from; q < to; q += (0.55 + R() * 0.65) / max(w, h))
		dot(x + w * cos(q) + (R() - 0.5) * 0.8, y + h * sin(q) + (R() - 0.5) * 0.8, c, a, 0.86, atan2(h * cos(q), -w * sin(q)), b * 0.51)
}
function star(x, y, k = 1) {
	dot(x, y, sun, 0.18, 2.4 * k)
	for (let i = 0; i < 2; i++) dot(x, y, paper, 1, 2.8 * k, (i * PI) / 2, 0.5, true, 2)
	dot(x, y, sun, 1, k * 0.9)
}
function glow(x, y, c, s, alpha = 0.4) {
	dot(x, y, c, alpha, s, 0, s, true, 4)
}
function spray(x, y, s, c, a = 0.7, n = s * 4) {
	for (let i = 0; i < n; i++) {
		let p = R() * tau,
			q = s * (0.25 + R() ** 0.75)
		dot(x + cos(p) * q, y + sin(p) * q, R() < 0.15 ? sun : c, a * R(), 0.5 + R() * 0.5, p, 0.47, false, 2)
	}
}
function shadow(x, y, w) {
	dot(x, y, plum, 0.33, w * 0.57, 0, 1.3)
	for (let i = 0; i < w * 2; i++) dot(x + w * (R() * 2 - 1), y + R() * 3 - 1, plum, 0.2, 1.2 * R() + 0.4, 0, 0.4)
}
const dist = (x, y, w, h, curve) => {
	const a = abs(x) - w + curve,
		b = abs(y) - h + curve
	return hypot(max(0, a), max(0, b)) + min(0, max(a, b)) - curve
}
// Soft-worn edges, heavy indigo shadows. Change angle of the strokes from one material to another.
function body(fn, palette, tonal, etch = 1, rag = 0.46, line = 1.65) {
	let cc = cos(A),
		ss = sin(A),
		w = r.w,
		h = r.h
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			let u = (x - X) * cc + (y - Y) * ss,
				v = (y - Y) * cc - (x - X) * ss
			let d = fn(u, v)
			if (d > 2.8) continue
			d += (noise2(x * 0.33, y * 0.37) - 0.5) * rag + (R() - 0.5) * rag
			if (d > 0) {
				if (d < 1.6 && R() < 0.28 * rag) r.stroke(x, y, 0.95, 0.8, 0.42, ink, 0.5 * (1 - d / 2), false, 2)
				continue
			}
			let t = tonal(u, v, d) + (0.14 * (noise2(x * 0.13, y * 0.1) - 0.5) + 0.12 * (R() - 0.5)) * etch
			let f = clamp(t) * (palette.length - 1),
				i = min(palette.length - 2, floor(f)),
				bias = BAYER[(x & 3) + 4 * (y & 3)]
			let c = palette[i + (f - i > bias ? 1 : 0)]
			if (d > -line) c = ink
			else if (etch && R() < 0.035 * etch) c = R() < 0.72 ? mix(c, ink, 0.4) : mix(c, paper, 0.63)
			let j = (y * w + x) * 4
			r.d.set([c[0], c[1], c[2], 1], j)
		}
}
const brass = [plum, mix(flame, plum, 0.53), flame, gold, yellow, sun, paper],
	mauve = [ink, plum, night, violet, lilac, pink, sun],
	tin = [ink, night, violet, lilac, silver, paper],
	sea = [plum, blue, darkAqua, teal, aqua, mix(aqua, paper, 0.72), paper],
	rose = [ink, plum, mix(hot, plum, 0.4), hot, coral, paper]
function box(x, y, w, h, b, p, light, grain = 1, line = 1.5) {
	body(
		(u, v) => dist(u - x, v - y, w, h, b),
		p,
		(u, v, d) => light((u - x) / w, (v - y) / h, d),
		grain,
		0.5,
		line,
	)
}
function ball(x, y, w, h, p, a = 0.68, b = 0.38, line = 1.55) {
	body(
		(u, v) => (hypot((u - x) / w, (v - y) / h) - 1) * min(w, h),
		p,
		(u, v) => a - b * ((u - x) / w + (v - y) / h) - 0.27 * ((u - x) ** 2 / w ** 2 + (v - y) ** 2 / h ** 2),
		1,
		0.4,
		line,
	)
}
function finish(name) {
	let { w, h, d } = r,
		px = new Uint8ClampedArray(w * h * 4)
	for (let j = 0; j < w * h * 4; j += 4) {
		let a = d[j + 3]
		if (!a) continue
		for (let i = 0; i < 3; i++) px[j + i] = (d[j + i] * 255) / a
		px[j + 3] = 255 * a
	}
	png(dir + name, w, h, px)
}
function eye(x, y, s) {
	glow(x, y, pink, s * 0.56, 0.22)
	for (let j = 0; j < 620; j++) {
		let a = tau * R(),
			w = (R() * 2 - 1) * cos(a / 2 + 0.5),
			u = cos(a) * (1 + 0.24 * w),
			v = sin(a) * 0.5 * (1 + 0.47 * w),
			t = sin(a + 0.9) * 0.5 + 0.5
		let color = R() < 0.14 ? lilac : mix(coral, paper, t * 0.81 + R() * 0.19)
		dot(
			x + s * u,
			y + s * (v - u * 0.35),
			color,
			0.52 + R() * 0.38,
			s * (0.04 + R() * 0.12),
			atan2(cos(a) * 0.54 + 0.33 * sin(a), -sin(a)),
			s * (0.026 + R() * 0.04),
			R() < 0.09,
		)
	}
	for (let j = 0; j < 70; j++) {
		let a = tau * R(),
			k = R() * s * 0.47
		dot(x + k * cos(a), y + k * sin(a), R() < 0.45 ? gold : sun, R() * 0.82, 0.78, a, 0.6)
	}
	glow(x, y, yellow, s * 0.3, 1)
	ball(x, y, s * 0.29, s * 0.3, [flame, yellow, sun, paper], 0.78, 0.22, 0)
	dot(x + 0.5, y, ink, 1, s * 0.14)
	dot(x + 0.5, y, ink, 1, s * 0.121)
	dot(x + 0.4, y, ink, 1, s * 0.09)
	dot(x - 1, y - 1, paper, 0.83, 0.5)
}
// The logo is shown small, so it has its own coarse drawing: one cell here is two pixels on the page, like the
// landscape in the dial. Three bands of light, the eye, and a grille.
begin(42, 46)
shadow(21, 44, 17)
{
	const arch = (x, y) => hypot(x - 20.5, min(y - 20, 0))
	const band = (r0, p, t) => body((x, y) => max(arch(x, y) - r0, y - 40), p, t, 0.5, 0.2, 0)
	body(
		(x, y) => max(arch(x, y) - 19.5, y - 41),
		mauve,
		() => 0.1,
		0.4,
		0.25,
		1.3,
	)
	band(18, rose, (x, y) => 0.86 - 0.012 * y - 0.012 * x)
	band(14.4, mauve, () => 0.06)
	band(13.2, brass, (x, y) => 0.86 - 0.011 * y - 0.006 * x)
	band(10.4, mauve, (x, y) => 0.1 + 0.006 * y)
	for (let i = 0; i < 7; i++) {
		const q = PI + ((i + 0.5) / 7) * PI
		dot(20.5 + cos(q) * 16.2, 20 + sin(q) * 16.2, paper, 1, 0.85)
	}
	for (const x of [4.6, 36.4]) {
		streak(x, 25, x, 38, paper, 1, 0.75, 0.1)
	}
	// the eye: a tilted almond of light with a hot iris
	tilt(20.5, 17.5, -0.3, () => {
		body(
			(x, y) => (hypot(x / 8.8, y / 5.2) - 1) * 5.2,
			[pink, coral, paper, paper],
			(x, y) => 0.62 - 0.05 * y + 0.03 * x,
			0.6,
			0.35,
			0,
		)
		streak(-8, 1.6, 0, 4.6, violet, 1, 0.6, 0.2)
		streak(8, -1.6, 0, -4.6, paper, 1, 0.8, 0.2)
		body(
			(x, y) => hypot(x, y) - 3.7,
			[flame, gold, yellow],
			(x, y) => 0.7 - 0.1 * y,
			0.2,
			0.1,
			0,
		)
		body(
			(x, y) => hypot(x, y) - 1.7,
			[ink, ink],
			() => 0,
			0,
			0.05,
			0,
		)
	})
	dot(19.4, 16.2, paper, 1, 0.5)
	box(20.5, 25.5, 19, 2.3, 0.8, brass, (x, y) => 0.72 - y * 0.2, 0.3, 1)
	for (let y = 30; y <= 37; y += 3.4)
		for (let x = 12; x <= 29; x += 0.6) dot(x, y + 1.2 * cos((x - 20.5) * 0.37), mix(pink, sun, (x - 12) / 17), 0.95, 0.62)
	box(20.5, 41.5, 20, 2, 0.8, mauve, (x, y) => 0.56 - y * 0.2, 0.4, 1)
	streak(3, 41, 38, 41, sun, 0.9, 0.8, 0.1)
}
finish('jukebox')
// Mallets and staggered bars
begin(72, 70)
shadow(34, 63, 29)
tilt(36, 38, -0.16, () => {
	for (const y of [-7, 6]) {
		streak(-31, y + 3, 31, y + 3, ink, 5)
		streak(-31, y + 2, 31, y + 2, gold, 1.6)
	}
	for (let i = 0; i < 6; i++) {
		let x = -25 + 10 * i,
			h = 21 - i * 1.65
		box(x + 0.4, 3.2, 5, h, 2, mauve, (u, v) => 0.29 - 0.22 * u, 1, 1.25)
		box(x, 0, 5, h, 2, sea, (u, v) => 0.62 - 0.3 * u - 0.26 * v + 0.1 * cos(v * 5 + i), 0.84, 1.1)
		for (let q = 0; q < 7; q++)
			dot(x + R() * 5 - 2.5, (R() * 2 - 1) * h * 0.88, mix(ink, paper, R() > 0.4 ? 1 : 0), R() * 0.55, 2.3, -1.34, 0.46)
		for (const y of [-7, 6]) {
			dot(x, y, ink, 1, 1.17)
			dot(x, y, ink, 1, 1)
			dot(x - 0.5, y - 0.4, sun, 0.7, 0.5)
		}
		streak(x - 2, -h + 2, x + 2, -h + 2, paper, 1.4, 0.86)
	}
})
for (let [x, y, u, v] of [
	[28, 23, 8, 7],
	[47, 20, 60, 3],
]) {
	streak(x, y, u, v, ink, 4.1)
	streak(x, y, u, v, gold, 1.8)
	streak(x - 1, y - 1, u - 1, v - 1, sun, 0.89)
	ball(x, y, 7.6, 7.5, rose, 0.62, 0.34)
	dot(x - 2, y - 2, paper, 0.85, 2, -0.63, 0.65)
	spray(x, y, 7, hot, 0.6, 25)
}
star(11, 28, 0.8)
star(56, 44, 0.7)
finish('vibes')
// Acoustic guitar: top plate on a darker rim, sound hole, frets, brass tuners
begin(72, 70)
shadow(25, 65, 21)
tilt(34, 35, -0.78, () => {
	const curve = (x, y) => {
		const a = hypot(x + 18, y) - 16.9,
			b = hypot(x - 3, y) - 12.8
		return min(a, b) - max(0, 10 - abs(a - b)) ** 2 / 40
	}
	body(
		(x, y) => curve(x, y - 3.1),
		rose,
		(x, y) => 0.31 + 0.12 * sin(x * 0.32) - 0.012 * y,
		1,
		0.55,
		2,
	)
	body(curve, brass, (x, y, d) => 0.65 - 0.014 * y + 0.07 * sin(y * 1.4) - 0.08 * sin(x * 0.24) + (d > -3 ? 0.17 : 0), 0.9, 0.45, 1.8)
	for (let i = 0; i < 58; i++) {
		let x = R() * 39 - 29,
			y = R() * 31 - 16
		if (curve(x, y) < -3) dot(x, y, R() < 0.48 ? plum : sun, R() * 0.38, 1.3 + R() * 2, 0.01, 0.46)
	}
	rim(-4, 0, 8.5, 8.5, plum, 1.6)
	rim(-4, 0, 7.3, 7.3, sun, 1.6)
	ball(-4, 0, 6.6, 6.6, mauve, 0.11, -0.16, 1.4)
	box(18, 0, 15, 4, 1, mauve, (x, y) => 0.28 - 0.18 * y, 1, 1.2)
	box(36, 0, 6.8, 5.6, 2, brass, (x, y) => 0.43 - 0.24 * y, 1, 1.4)
	for (let x = 5; x < 31; x += 3.8) streak(x, -2.8, x, 2.9, silver, 0.65, 0.79)
	for (let x = 32; x < 43; x += 4.4)
		for (let s of [-1, 1]) {
			streak(x, 3 * s, x, 7 * s, ink, 1.8)
			dot(x, s * 6, gold, 1, 0.89)
		}
	streak(-20, -8, -20, 8, ink, 4.5)
	streak(-20, -6, -20, 6, plum, 1.4)
	for (let i = -1; i <= 1; i++) {
		streak(-19, i * 2.1, 31, i * 1.4, plum, 1.1, 0.94)
		streak(-19, i * 2.1 - 0.6, 31, i * 1.4 - 0.6, paper, 0.69, 0.97, 0)
	}
})
star(12, 40, 0.97)
star(54, 14, 0.82)
finish('guitar')
// Cello: an upright body with a waist, a spike, and the bow across its strings
begin(72, 70)
shadow(34, 66, 17)
tilt(33, 40, 0.16, () => {
	streak(0, 20, 0, 27, ink, 2.6)
	streak(0, 20, 0, 26, silver, 1)
	const curve = (x, y) => {
		const a = hypot(x, y - 9) - 14.2,
			b = hypot(x, y + 8) - 11
		const waist = min(a, b) - max(0, 5 - abs(a - b)) ** 2 / 26
		return max(waist, 5.4 - hypot((abs(x) - 14.6) * 1.1, y + 1))
	}
	body(
		(x, y) => curve(x - 1.6, y - 1.4),
		mauve,
		() => 0.16,
		0.6,
		0.4,
		2,
	)
	body(
		curve,
		[ink, plum, mix(hot, plum, 0.4), hot, flame, gold, sun],
		(x, y, d) => 0.62 - 0.016 * x - 0.012 * y + (d > -3 ? 0.12 : 0),
		0.9,
		0.4,
		1.7,
	)
	for (const k of [-1, 1]) {
		streak(k * 6.4, -1, k * 6.4, 6, ink, 1.3)
		dot(k * 5.6, -1.6, ink, 1, 0.8)
		dot(k * 7.2, 6.6, ink, 1, 0.8)
	}
	box(0, -21, 2.4, 14, 1, mauve, (x) => 0.26 - 0.16 * x, 0.6, 1)
	ball(0, -36, 3.2, 3.2, brass, 0.5, 0.2, 1.2)
	for (const y of [-33, -30]) for (const k of [-1, 1]) streak(k * 2, y, k * 5.4, y, ink, 1.6)
	box(0, 15, 2.6, 5, 1, mauve, () => 0.2, 0.4, 1)
	streak(-4.5, 6.8, 4.5, 6.8, paper, 1.1)
	for (const x of [-1.4, 0, 1.4]) streak(x, -32, x * 1.4, 12, paper, 0.6, 0.85, 0)
})
streak(6, 34, 65, 25, ink, 4)
streak(6, 33, 65, 24, gold, 1.7)
streak(8, 36, 63, 27.6, paper, 1.1, 1, 0.1)
box(62, 26, 2.6, 2.8, 1, mauve, () => 0.3, 0.3, 1)
star(20, 20, 0.8)
star(49, 50, 0.9)
finish('cello')
// Trumpet: bell to the right, three valves, one long loop of tube
begin(72, 70)
shadow(36, 60, 25)
tilt(34, 37, -0.2, () => {
	const tube = (x, y, u, v) => {
		streak(x, y, u, v, ink, 5.6, 1, 0.1)
		streak(x, y, u, v, flame, 3.2, 1, 0.1)
		streak(x, y - 0.4, u, v - 0.4, yellow, 1.9, 1, 0.1)
		streak(x, y - 1.1, u, v - 1.1, paper, 0.7, 0.9, 0.1)
	}
	rim(-13, 3, 8, 8.5, ink, 5.4, 1, PI / 2, (3 * PI) / 2)
	rim(-13, 3, 8, 8.5, gold, 2.6, 1, PI / 2, (3 * PI) / 2)
	rim(11, 3, 8, 8.5, ink, 5.4, 1, -PI / 2, PI / 2)
	rim(11, 3, 8, 8.5, gold, 2.6, 1, -PI / 2, PI / 2)
	tube(-13, 11.5, 11, 11.5)
	tube(-29, -5.5, 18, -5.5)
	body(
		(x, y) => max(10 - x, x - 31.5, abs(y + 5.5) - 2.4 - 11 * max(0, (x - 11) / 20) ** 2.4),
		brass,
		(x, y) => 0.66 - 0.035 * (y + 5.5) + 0.006 * (x - 10),
		0.8,
		0.35,
		1.6,
	)
	body(
		(x, y) => (hypot((x - 31) / 3.6, (y + 5.5) / 13.2) - 1) * 3.6,
		brass,
		(x) => 0.36 + 0.07 * (x - 31),
		0.5,
		0.3,
		1.3,
	)
	box(-31, -5.5, 2.1, 3.4, 1, tin, (x, y) => 0.75 - y * 0.2, 0.4, 1.2)
	for (const x of [-8, -1, 6]) {
		streak(x, -13, x, -8, ink, 2.6)
		streak(x, -13, x, -9, silver, 1)
		box(x, -15, 3, 1.5, 1, rose, () => 0.75, 0.3, 1)
		box(x, 2, 3.2, 10, 1.4, brass, (u, v) => 0.66 - 0.3 * u - 0.12 * v, 0.7, 1.4)
		streak(x - 1.3, -5, x - 1.3, 9, paper, 0.7, 0.8, 0.1)
	}
})
star(57, 14, 0.95)
star(17, 49, 0.8)
finish('trumpet')
// Four people seated at the same machine, one colour per track
begin(136, 136, 112)
shadow(68, 126, 24)
const players = [sea, rose, brass, tin]
tilt(68, 68, 0, () => {
	ball(0, 0, 43, 43, mauve, 0.18, 0.13, 2)
	rim(0, 0, 40, 40, gold, 2)
	rim(0, 0, 39.2, 39.2, paper, 0.8, 0.82, PI, tau)
	for (let j = 0; j < 4; j++) {
		let rr = 18 + j * 5.25,
			p = players[j]
		rim(0, 0, rr, rr, lilac, 0.95, 0.87)
		for (let i = 0; i < 32; i++) {
			let q = (i * tau) / 32
			if ((i * 3 + j) % 7 < 3) {
				dot(cos(q) * rr, sin(q) * rr, p[p.length - 2], 0.97, 1.18, q + PI / 2, 0.83)
				if (i % 3 === 0) dot(cos(q) * rr, sin(q) * rr, paper, 0.91, 0.66)
			}
		}
	}
	for (let i = 0; i < 33; i++) {
		let q = (tau * i) / 33
		streak(35 * cos(q), 35 * sin(q), 37.2 * cos(q), 37.2 * sin(q), sun, 0.74, 0.91)
	}
	eye(0, 0, 12)
	streak(9, -3, 34, -13, gold, 1.4)
	dot(34, -13, coral, 1, 1.8)
	star(34, -13, 0.84)
})
for (let j = 0; j < 4; j++) {
	let a = (j * PI) / 2
	tilt(68 + 44 * sin(a), 68 - 44 * cos(a), a + [0.12, -0.15, 0.06, 0.18][j], () => {
		let p = players[j]
		for (let k of [-1, 1]) {
			ball(k * 15, -2, 4.2, 5.6, p, 0.54, 0.27, 1.6)
			ball(k * 18.5, 12, 4.7, 6, p, 0.64, 0.24, 1.6)
			for (let f = 0; f < 3; f++) streak(k * (16.5 + f * 2), 13, k * (16 + f * 2), 16 - (f - 1) ** 2, sun, 0.97, 0.94)
		}
		body(
			(x, y) => dist(x, y, 15.8 + (j - 2) * 0.5, 13.7, [10, 13, 12, 9][j]) + sin(atan2(y, x) * 4 + j) * 0.5,
			p,
			(x, y) => 0.78 - 0.016 * x - 0.013 * y - (x * x + y * y) * 0.0011,
			1,
			0.6,
			1.9,
		)
		for (let k of [-1, 1]) {
			let x = k * (j === 1 ? 6.6 : 5.7)
			if (j === 0 || (j === 3 && k === 1)) {
				streak(x - 2, 0, x, -2, ink, 1.7)
				streak(x, -2, x + 2, 0, ink, 1.7)
			} else {
				dot(x, -1, ink, 1, 2.4, 1.55, 1.3)
				dot(x, -1, ink, 1, 2.9, 1.62, 1.3)
				dot(x + 0.4, -2.5, paper, 1, 0.54)
			}
			dot(9 * k, 3, coral, 0.7, 1.9, 0.05, 0.87)
		}
		if (j === 1) {
			ball(0, 6, 2.9, 3.8, [plum, ink], 0.7, 0.1, 0.7)
			dot(0, 8, coral, 0.9, 0.98)
		} else {
			rim(0, j === 3 ? 4 : 3, j === 3 ? 4 : 5, 3.9, ink, 1.45, 1, 0.38, PI - 0.41)
			if (j === 2) streak(-3, 4, 3, 4, ink, 1.65)
		}
		for (let i = 0; i < 56; i++) {
			let x = R() * 24 - 12,
				y = -11 + abs(x) * 0.23 + 1.25 * sin(x * 0.37 + j)
			dot(x, y, ink, 0.81, 0.95, -0.35 + R() * 1.7, 0.69)
			if (j !== 1) dot(x, y + 1.2, mix(p[1], ink, R()), 0.76, 1.8 * R() + 0.7, 1.2 - 0.034 * x, 0.5)
			if (j === 2 && R() < 0.33) dot(x, y - 1.6, gold, 0.8, 0.5)
		}
	})
}
star(42, 46)
star(93, 93, 0.93)
finish('friends')
// Handheld. The cartridge label is a small, hand-cut bitmap. The screen really is the dial's backdrop.
begin(126, 110, 93)
shadow(67, 101, 44)
let land = paintLandscape(null, { W: 216, H: 160, px: 4, DPR: 1, hy: 95, G })
tilt(62, 60, 0.13, () => {
	box(0, -39, 32, 17, 4, mauve, (x, y) => 0.23 - 0.13 * x - 0.11 * y, 1.3, 1.8)
	box(0, -42, 26, 10, 2, brass, (x, y) => 0.79 - y * 0.1, 1.2, 1.5)
	let glyphs = [
		['0000', '0000', '0000', '0110', '0110'],
		['0111', '1000', '0110', '0001', '1110'],
		['0110', '1001', '1001', '1001', '0110'],
		['1010', '1101', '1001', '1001', '1001'],
		['0111', '1001', '1001', '0111', '0001', '0110'],
	]
	for (const [j, g] of glyphs.entries())
		for (let i = 0; i < g.length; i++)
			for (let k = 0; k < 4; k++)
				if (g[i][k] === '1') {
					let x = -21 + j * 9 + k * 1.65,
						y = -47 + i * 1.9
					for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) dot(x + dx * 0.7, y + dy * 0.9, ink, 1, 0.54)
				}
	box(0, 6, 57, 32, 14, mauve, (x, y) => 0.29 - x * 0.12 + sin(x * 14) * 0.09, 1, 2.1)
	box(0, 0, 57, 33, 13, tin, (x, y, d) => 0.9 - 0.18 * y - 0.06 * x + (d > -4 ? -0.24 : 0), 1.25, 2.3)
	for (let i = 0; i < 310; i++) dot(R() * 100 - 50, R() * 50 - 25, R() > 0.4 ? plum : paper, 0.2 * R(), 1.4, -0.92, 0.45)
	box(0, -2, 31, 24, 4, mauve, (x, y) => 0.19 + 0.13 * x, 1, 1.5)
	for (let i = 0; i < r.w * r.h; i++) {
		let x = (i % r.w) - X,
			y = floor(i / r.w) - Y,
			u = floor(x * cos(A) + y * sin(A) + 27),
			v = floor(-x * sin(A) + y * cos(A) + 22)
		if (u < 0 || u >= 54 || v < 0 || v >= 40) continue
		let b = (u + v * 54) * 4
		r.d.set(land.d.slice(b, b + 4), i * 4)
	}
	streak(-27, 19, 27, 19, silver, 1.4, 0.84)
	streak(-27, -23, 27, -23, ink, 1.4, 0.84)
	for (let i = 0; i < 4; i++) streak(24 + i * 4, 24, 23 + i * 4, 27, plum, 1.75)
	for (const x of [-10, 2]) {
		streak(x, 27, x + 8, 27, night, 2.6)
		streak(x, 26, x + 8, 26, lilac, 1.05)
	}
	body(
		(x, y) => min(dist(x + 43, y, 9.7, 4, 1.7), dist(x + 43, y, 4, 10, 1.5)),
		mauve,
		(x, y) => 0.28 - y * 0.024,
		1,
		0.48,
		1.5,
	)
	streak(-49, -2, -37, -2, lilac, 1, 0.85)
	dot(-43, 0, ink, 0.85, 2)
	for (let [x, y, p] of [
		[39, 6, rose],
		[49, -5, brass],
	]) {
		ball(x, y + 1.4, 6.1, 6.1, mauve, 0.17, 0.1)
		ball(x, y, 6, 6, p, 0.64, 0.23)
		dot(x - 1, y - 2, paper, 1, 0.9)
	}
	dot(39, -20, ink, 1, 2.1)
	dot(39, -20, flame, 1, 1.2)
	glow(39, -20, hot, 2, 0.49)
	star(-39, -30, 0.93)
	star(44, 23, 1)
})
finish('game')
// A plucked string: the wood and sound hole below, and the string caught at several places in its swing
begin(136, 118, 41)
shadow(68, 111, 46)
tilt(68, 58, -0.1, () => {
	box(0, 4, 58, 41, 13, rose, (x, y) => 0.33 - y * 0.12, 1, 2)
	box(0, 0, 58, 41, 13, brass, (x, y, d) => 0.68 - 0.09 * y - 0.06 * x + 0.05 * sin(y * 34) + (d > -4 ? 0.14 : 0), 1, 1.9)
	for (let i = 0; i < 90; i++) dot(R() * 104 - 52, R() * 70 - 35, R() < 0.5 ? plum : sun, R() * 0.3, 2 + R() * 3, 0, 0.46)
	rim(0, 0, 29, 29, plum, 1.7)
	rim(0, 0, 27, 27, sun, 1.7)
	ball(0, 0, 25, 25, mauve, 0.13, -0.14, 1.6)
	for (const x of [-49, 49]) {
		box(x, 0, 3.4, 30, 1.5, mauve, (u) => 0.3 - 0.2 * u, 1, 1.3)
		streak(x - 1, -27, x - 1, 27, lilac, 0.8, 0.7)
	}
	for (const y of [-21, 21]) {
		streak(-48, y + 1.4, 48, y + 1.4, plum, 1.2, 0.8)
		streak(-48, y, 48, y, paper, 1, 0.95, 0.1)
	}
	const swing = (h, c, width, a) => {
		for (let x = -48; x < 48; x += 2) {
			const at = (x) => h * cos((x / 96) * PI)
			streak(x, at(x), x + 2, at(x + 2), c, width, a, 0.15)
		}
	}
	swing(15, violet, 1.2, 0.75)
	swing(-15, violet, 1.2, 0.75)
	swing(9, teal, 1.3, 0.85)
	swing(-8, teal, 1.3, 0.85)
	swing(3, aqua, 1.3, 0.95)
	swing(-14, ink, 3.4, 1)
	swing(-14, paper, 1.6, 1)
})
star(66, 41, 1)
star(96, 82, 0.8)
finish('string')
// The ground the last three stand on: a gold field behind them, and grass in front with notes growing in it
const wide = 1312
const hill = (x, a, b) => a * sin((x / wide) * tau * 2 + b) + a * 0.5 * sin((x / wide) * tau * 5 + b * 2)
begin(wide, 110, 61)
body(
	(x, y) => 26 + hill(x, 9, 0.6) - y,
	[plum, mix(gold, plum, 0.5), mix(gold, plum, 0.2), gold, mix(gold, sun, 0.5)],
	(x, y) => 0.92 - (y - 26 - hill(x, 9, 0.6)) / 90 + 0.2 * (noise2(x * 0.02, y * 0.16) - 0.5),
	1,
	1.2,
	0,
)
for (let i = 0; i < 5200; i++) {
	const x = R() * wide,
		y = 27 + hill(x, 9, 0.6) + R() * 80
	dot(x, y, R() < 0.55 ? mix(gold, plum, 0.45) : sun, 0.25 + 0.4 * R(), 2 + 5 * R(), 0.05 * (R() - 0.5), 0.5)
}
finish('field')
begin(wide, 96, 73)
const turf = (x) => 34 + hill(x, 6, 2.4)
const greens = [plum, mix(leaf, ink, 0.55), mix(leaf, ink, 0.25), leaf, mix(leaf, sun, 0.3)]
body(
	(x, y) => turf(x) - y,
	greens,
	(x, y) => 0.86 - (y - turf(x)) / 74 + 0.25 * (noise2(x * 0.05, y * 0.1) - 0.5),
	1,
	1,
	0,
)
for (let i = 0; i < 9000; i++) {
	const x = R() * wide,
		deep = R() ** 1.5,
		y = turf(x) + deep * 62,
		long = 3 + R() * 5
	const c = greens[max(1, min(4, floor(4.6 - deep * 3.4 - R() * 1.6)))]
	dot(x, y, R() < 0.05 ? sun : c, 0.55 + 0.45 * R(), long * 0.6, -PI / 2 + (R() - 0.5) * 0.8, 0.5)
}
for (let i = 0; i < 46; i++) {
	const x = ((i + 0.15 + 0.7 * R()) / 46) * wide,
		y = turf(x) + 6 + R() * 18,
		tall = 13 + R() * 15,
		lean = (R() - 0.5) * 6,
		p = [rose, brass, sea][floor(R() * 3)]
	streak(x, y, x + lean, y - tall, mix(leaf, ink, 0.5), 1.3)
	ball(x + lean, y - tall, 3.2, 2.7, p, 0.72, 0.3, 1.1)
}
finish('grass')
