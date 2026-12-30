// Jam saved an ink number with each stroke. Keep the order and shapes for those drawings;
// the track, not the ink, chooses the sound.
// a head's path, centred on x, y, about r across
const MARKS = {
	dot: (p, x, y, r) => p.arc(x, y, r, 0, 6.283),
	ring: (p, x, y, r) => {
		p.arc(x, y, r * 1.15, 0, 6.283)
		p.moveTo(x + r * 0.45, y)
		p.arc(x, y, r * 0.45, 0, 6.283) // the hole: head() fills evenodd
	},
	bar: (p, x, y, r) => p.roundRect(x - r * 1.35, y - r * 0.7, r * 2.7, r * 1.4, r * 0.5),
	tall: (p, x, y, r) => p.roundRect(x - r * 0.65, y - r * 1.45, r * 1.3, r * 2.9, r * 0.6),
	diamond: (p, x, y, r) => {
		p.moveTo(x, y - r * 1.45)
		p.lineTo(x + r * 1.15, y)
		p.lineTo(x, y + r * 1.45)
		p.lineTo(x - r * 1.15, y)
		p.closePath()
	},
	tri: (p, x, y, r) => {
		p.moveTo(x - r * 1.3, y + r)
		p.lineTo(x + r * 1.3, y + r)
		p.lineTo(x - r * 1.3, y - r * 1.4)
		p.closePath()
	},
	square: (p, x, y, r) => p.rect(x - r, y - r, r * 2, r * 2),
}
// the stroke's colour pass, in line widths: solid, or broken so the ink under it shows through
const DASHES = {
	dot: [],
	ring: [0.1, 2.2],
	bar: [5, 2],
	tall: [0.1, 1.8, 3, 1.8],
	diamond: [2.5, 2],
	tri: [4, 1.4, 0.1, 1.4],
	square: [1.6, 1.6],
}
export function inks(list) {
	const names = list.map(([name]) => name)
	const index = (name) => Math.max(0, names.indexOf(name))
	return { names, index, mark: (i) => (list[i] ?? list[0])[1], legacy: (ctx) => index(ctx.params.voice) }
}

// one note head in its ink's shape; fill and stroke styles are the caller's
export function head(g, mark, x, y, r) {
	g.beginPath()
	;(MARKS[mark] || MARKS.dot)(g, x, y, r)
	g.fill('evenodd')
	g.stroke()
}
export const dash = (mark, lw) => (DASHES[mark] || []).map((d) => d * lw)
