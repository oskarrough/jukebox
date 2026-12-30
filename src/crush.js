// One overdriven desk channel a song's voices share: whatever has `crush=` goes into it summed, so a hard kick
// squashes the hat on top of it and the ghosts come up in between. Only built when a voice asks for it.
//
//   voices (summed) → squeeze → less low, more bite → clip → low back, fizz off → out
//
// The squeeze is made of plain nodes because a DynamicsCompressor holds its sound back 6 ms, and drums that late
// drag behind the voices that go round the channel. Every number is tuned by measurement; none is a real desk's.
const RANGE = 12 // how far above full scale the curves reach

const curve = (n, f) => Float32Array.from({ length: n }, (_, i) => f((2 * i) / (n - 1) - 1))
let curves
function shapes() {
	// Flat out sooner on one side than the other, with a tight corner: even and odd harmonics both.
	const clip = (x) => x / (1 + Math.abs(x) ** 2.5) ** 0.4
	const rest = clip(0.18)
	return (curves ??= {
		clip: curve(8193, (x) => clip(x * RANGE + 0.18) - rest),
		size: curve(4097, (x) => Math.abs(x)),
		// What the squeeze lets through at each loudness: all of it when quiet, a quarter or less flat out.
		turn: curve(4097, (x) => 1 / (1 + 2.2 * Math.max(0, x) * RANGE)),
	})
}

// How much harder than its own level a voice goes in, for crush 0 to 1: up to 24 dB.
export const push = (crush) => 10 ** ((24 * crush) / 20)

export function crush(ctx) {
	const nodes = []
	const keep = (n) => (nodes.push(n), n)
	const gain = (v) => {
		const n = keep(ctx.createGain())
		n.gain.value = v
		return n
	}
	const filter = (type, f, db = 0, q = 0.7) => {
		const n = keep(ctx.createBiquadFilter())
		n.type = type
		n.frequency.value = f
		n.Q.value = q
		n.gain.value = db
		return n
	}
	const shaper = (c, over = 'none') => {
		const n = keep(ctx.createWaveShaper())
		n.curve = c
		n.oversample = over
		return n
	}
	const { clip, size, turn } = shapes()
	const input = gain(1)
	const squeezed = gain(0) // the follower below sets it
	const output = gain(0.62)
	input
		.connect(squeezed)
		.connect(filter('lowshelf', 110, -5))
		.connect(filter('peaking', 1900, 5, 0.6))
		.connect(gain(1 / RANGE))
		.connect(shaper(clip, '2x'))
		.connect(filter('highpass', 26))
		.connect(filter('lowshelf', 110, 4))
		.connect(filter('lowpass', 8500))
		.connect(output)
	// Left and right turn down together: one follower on their sum. It takes about 8 ms, so the front of a hit gets through.
	const mono = gain(1 / RANGE)
	mono.channelCount = 1
	mono.channelCountMode = 'explicit'
	input
		.connect(mono)
		.connect(shaper(size))
		.connect(filter('lowpass', 20, 0, -3))
		.connect(shaper(turn))
		.connect(squeezed.gain)
	return {
		input,
		output,
		end() {
			for (const n of nodes) n.disconnect()
		},
	}
}
