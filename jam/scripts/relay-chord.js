// pnpm relay-chord: two players in real pages over a relay on this machine, 100 ms away each way. Ana strums,
// then changes the chords just before a bar line, the worst moment. Ben must hear the strum before the line in
// the old chord and the one on it in the new, and Ana's drawing must be as she left it. Muted: no sound is made.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { launch } from './lib/browser.js'

const PORT = 8600 + Math.floor(Math.random() * 90)
const LAG = Number(process.env.LAG ?? 100)
const base = `http://localhost:${PORT}`
const relay = spawn('node', [fileURLToPath(new URL('../sync/server.js', import.meta.url))], {
	env: { ...process.env, PORT, LAG },
	stdio: 'ignore',
})
await new Promise((r) => setTimeout(r, 500))
// Two pages, one in front: the one behind must keep time too, as a second player's own browser would.
const browser = await launch(undefined, [
	'--disable-background-timer-throttling',
	'--disable-renderer-backgrounding',
	'--disable-backgrounding-occluded-windows',
	// the machine's graphics card, where it has one
	'--enable-gpu',
	'--ignore-gpu-blocklist',
	'--use-angle=gl-egl',
])
let ok = true
let software = false
let drawnBy = ''
const check = (c, msg) => {
	console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}`)
	ok &&= !!c
}
try {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
	const room = `relay-chord-${process.pid}`
	const tab = async (name, instrument) => {
		const p = await ctx.newPage()
		p.errors = []
		p.on('pageerror', (e) => p.errors.push(e.message))
		await p.goto(`${base}/j/${room}?name=${name}&instrument=${instrument}`)
		await p.waitForFunction(() => window.jam)
		await p.waitForTimeout(800)
		await p.click('#sound')
		// The page as a player has it, heart and all, when a graphics card draws it. Drawn in software the
		// heart holds the page up for a fifth of a second a frame and the engine drops notes as late, so
		// there, and only there, it is switched off.
		const renderer = await p.evaluate(() => {
			const gl = document.createElement('canvas').getContext('webgl2')
			const info = gl?.getExtension('WEBGL_debug_renderer_info')
			return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
		})
		software =
			!/Radeon|GeForce|NVIDIA|Intel|Apple|D3D1|Metal/i.test(renderer) ||
			/SwiftShader|llvmpipe/i.test(renderer)
		if (software) await p.evaluate(() => (window.jam.heart.opts.on = false))
		drawnBy = renderer
		// every string the engine plucks, with when it sounds on the relay's clock
		await p.evaluate(async () => {
			const { kit } = await import('/src/instruments/lib/kit.js')
			const { engine, transport } = window.jam
			const k = kit(engine.audio)
			const pluck = k.voices.pluck
			window.plucks = []
			// where each loop change lands, as the relay said
			window.landed = []
			transport.on('loop', (e) => window.landed.push(e.at))
			k.voices.pluck = (out, o) => {
				const now = transport.clock.now()
				window.plucks.push({
					at: now + (o.time - engine.audio.currentTime) * 1000,
					queued: now,
					midi: Math.round(69 + 12 * Math.log2(o.freq / 440)),
				})
				return pluck(out, o)
			}
		})
		return p
	}
	const ana = await tab('ana', 'strum')
	const ben = await tab('ben', 'bass')
	// clocks lock on the relay's, and it hears how far each of them is
	await ana.waitForTimeout(3500)
	console.log(
		`     drawn by ${drawnBy}; the heart is ${software ? 'off (software drawing)' : 'on, as a player has it'}`,
	)
	const kinds = await Promise.all(
		[ana, ben].map((p) => p.evaluate(() => window.jam.transport.kind)),
	)
	check(
		kinds.every((k) => k === 'ws'),
		`both play over the relay (${kinds})`,
	)
	const dbg = await ben.evaluate(() => window.jam.transport.debug())
	check(
		dbg.locked && dbg.peers === 2 && dbg.rtt > LAG,
		`ben's clock is locked, two here, ${Math.round(dbg.rtt)} ms round trip`,
	)

	// Ana's drawing: the triad's three strings on every beat, and on the last 16th before each bar line
	const drawing = await ana.evaluate(() => {
		const { engine, me } = window.jam
		const L = engine.seats[me.seat]
		const hits = []
		for (let bar = 0; bar < 4; bar++)
			for (const step of [0, 4, 8, 12, 15])
				for (const string of [2, 3, 4]) hits.push([bar * 16 + step, string, 0.8])
		L.instance.setState({ hits })
		engine.push(L, { now: true })
		return { seat: me.seat, state: JSON.stringify(L.instance.state) }
	})
	const same = (p) =>
		p.evaluate(({ seat, state }) => {
			const L = window.jam.engine.seats[seat]
			return L.module.id === 'strum' && JSON.stringify(L.instance.state) === state
		}, drawing)
	await ben.waitForFunction(
		({ seat, state }) => JSON.stringify(window.jam.engine.seats[seat].instance.state) === state,
		drawing,
		{ timeout: 8000 },
	)
	check(await same(ben), "ben has ana's strum drawing")
	await ana.waitForTimeout(2600)

	// The change leaves Ana so as to reach the relay about 195 ms before a bar line. Every chord becomes the
	// sixth, which the loop didn't have, so old and new can't be mistaken.
	const sent = await ana.evaluate(async () => {
		const { transport } = window.jam
		const c = transport.clock
		const rtt = c.stats().rtt
		const line = c.nextBar(c.now() + 600)
		await new Promise((r) => setTimeout(r, line - 195 - rtt / 2 - c.now()))
		const l = c.latestLoop()
		transport.setLoop({ root: l.root ?? 'A', scale: l.scale, chords: [5, 5, 5, 5] })
		return { line, sentAt: c.now(), stale: window.jam.engine.stats.staleLoops }
	})
	const staleBefore = await ben.evaluate(() => window.jam.engine.stats.staleLoops)
	await ana.waitForTimeout(5600)

	for (const [name, p] of [
		['ana', ana],
		['ben', ben],
	]) {
		const r = await p.evaluate(async () => {
			const { triadOf } = await import('/src/instruments/lib/kit.js')
			const { transport, engine } = window.jam
			const c = transport.clock
			const now = c.loopAt()
			const barMs = (60000 / now.bpm) * now.beatsPerBar
			const pcs = (ms) => ms.map((m) => ((m % 12) + 12) % 12).sort((a, b) => a - b)
			return {
				loop: now,
				barMs,
				six: pcs(triadOf(now, 5)),
				plucks: window.plucks,
				landed: window.landed,
				stale: engine.stats.staleLoops,
				late: engine.stats.late,
			}
		})
		const pcs = (ms) => [...new Set(ms.map((m) => ((m % 12) + 12) % 12))].sort((a, b) => a - b)
		const strumAt = (t) => r.plucks.filter((x) => x.at >= t - 5 && x.at < t + 40)
		const is6 = (t) => JSON.stringify(pcs(strumAt(t).map((x) => x.midi))) === JSON.stringify(r.six)
		const at = r.landed.at(-1)
		check(JSON.stringify(r.loop.chords) === '[5,5,5,5]', `${name} has the new chords`)
		check(
			at === sent.line + r.barMs,
			`${name}: the relay lands it on the bar after the one too close (${at - sent.line} ms after it)`,
		)
		const down = strumAt(at)
		const before = strumAt(at - r.barMs / 16)
		check(
			down.length === 3 && is6(at),
			`${name}: the strum on the bar line is the new chord (${down.map((x) => x.midi)})`,
		)
		check(
			before.length === 3 && !is6(at - r.barMs / 16),
			`${name}: the strum a 16th before it is still the old chord (${before.map((x) => x.midi)})`,
		)
		const queued = Math.round(at - Math.min(...down.map((x) => x.queued)))
		check(
			queued > 0,
			`${name}: that downbeat was scheduled ${queued} ms ahead, already in the new chord`,
		)
		check(
			r.stale === (name === 'ana' ? sent.stale : staleBefore),
			`${name}: no loop changed behind the scheduler`,
		)
		// every beat of the two bars around the line was strummed once: three strings, no more
		const beats = [-4, -3, -2, -1, 0, 1, 2, 3].map((b) => strumAt(at + (b * r.barMs) / 4).length)
		check(
			beats.every((n) => n === 3),
			`${name}: every beat around it strummed once (${beats})`,
		)
		check(await same(p), `${name}: ana's drawing is as she left it`)
		console.log(`     ${name}: ${r.late} steps dropped as late since the page opened`)
		check(!p.errors.length, `${name}: no page errors ${p.errors.join(' | ')}`)
	}
} finally {
	await browser.close()
	relay.kill()
}
process.exit(ok ? 0 : 1)
