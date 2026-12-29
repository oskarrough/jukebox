// pnpm together: the jukebox's Score editor and a Jam musician in one room, over a relay on this machine
// 100 ms away each way. A chord typed in the score must sound in Jam's strum on the bar line and in the
// score's own pad on the same line, with the strum drawing untouched. Twice: the score there first, then
// Jam there first, where an edit typed too close to a bar line must wait for the next.
// Everything is started here and stopped here: a relay, a jukebox dev server given that relay
// (VITE_JAM_TEST_RELAY) and a muted browser that may talk to this machine only.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './lib/browser.js'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const fixture = readFileSync(join(ROOT, 'tests/fixtures/room-backing.song'), 'utf8')
const BAR = 2500 // ms: four beats at the fixture's 96

const freePort = () =>
	new Promise((ok) => {
		const s = createServer().listen(0, '127.0.0.1', () => {
			const { port } = s.address()
			s.close(() => ok(port))
		})
	})
// A server of ours, once it has said it is listening; if it stops first, so do we.
function start(cmd, args, opts, ready) {
	const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
	let said = ''
	return new Promise((ok, fail) => {
		const hear = (d) => {
			said += d
			if (ready.test(said)) ok(child)
		}
		child.stdout.on('data', hear)
		child.stderr.on('data', hear)
		child.on('exit', (code) =>
			fail(new Error(`${cmd} ${args[0]} stopped (${code}) before it was up:\n${said}`)),
		)
		setTimeout(() => fail(new Error(`${cmd} ${args[0]} said nothing for 30 s:\n${said}`)), 30000)
	})
}

let ok = true
const check = (c, msg) => {
	console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}`)
	ok &&= !!c
}
const pcs = (ms) =>
	[...new Set(ms.map((m) => ((m % 12) + 12) % 12))].sort((a, b) => a - b).join(' ')
const TRIAD = { F: '0 5 9', C: '0 4 7', Dm: '2 5 9' }

const cache = mkdtempSync(join(tmpdir(), 'jam-together-'))
const started = []
let browser
try {
	const relayPort = await freePort()
	const vitePort = await freePort()
	const relayUrl = `ws://localhost:${relayPort}`
	started.push(
		await start(
			'node',
			[join(ROOT, 'jam/sync/server.js')],
			{ env: { ...process.env, PORT: relayPort, LAG: 100 } },
			/roughjam relay on/,
		),
	)
	started.push(
		await start(
			'node',
			[
				join(ROOT, 'node_modules/vite/bin/vite.js'),
				'--config',
				join(ROOT, 'jam/scripts/together.vite.js'),
			],
			{
				cwd: ROOT,
				env: {
					...process.env,
					TOGETHER_PORT: vitePort,
					TOGETHER_CACHE: cache,
					VITE_JAM_TEST_RELAY: relayUrl,
				},
			},
			new RegExp(`127\\.0\\.0\\.1:${vitePort}`),
		),
	)
	browser = await launch(undefined, [
		'--disable-background-timer-throttling',
		'--disable-renderer-backgrounding',
		'--disable-backgrounding-occluded-windows',
		'--enable-gpu',
		'--ignore-gpu-blocklist',
		'--use-angle=gl-egl',
	])

	// Two people, one room. Each run has a browser context of its own, so nothing is left from the last.
	async function room(name) {
		const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
		const refused = new Set()
		// nothing leaves this machine: what a page asks of any other host (Jam's web fonts) is refused
		await ctx.route(
			(url) => !['localhost', '127.0.0.1'].includes(url.hostname),
			(route) => {
				refused.add(new URL(route.request().url()).hostname)
				return route.abort()
			},
		)
		const errors = []
		const page = async () => {
			const p = await ctx.newPage()
			p.on('pageerror', (e) => errors.push(e.message))
			return p
		}
		// The score: the fixture as a song made in this browser, never one of the catalog's.
		async function openScore() {
			const p = await page()
			const sockets = []
			p.on('websocket', (ws) => sockets.push(ws.url()))
			await p.addInitScript((text) => {
				if (location.port && !localStorage.getItem('jukebox:made')) {
					localStorage.setItem('jukebox:drafts', JSON.stringify({ 'room-backing': text }))
					localStorage.setItem('jukebox:made', JSON.stringify(['room-backing']))
				}
			}, fixture)
			await p.goto(`http://127.0.0.1:${vitePort}/?song=room-backing&room=${name}`)
			await p.waitForFunction(() => window.jukeboxRoom, null, { timeout: 30000 })
			await p.evaluate(async () => {
				const url = performance
					.getEntriesByType('resource')
					.map((r) => r.name)
					.find((n) => /\/src\/ui\/state\.js/.test(n))
				window.jb = (await import(url)).jb
				const { context, synth } = window.jb.audio()
				const c = window.jukeboxRoom.transport.clock
				// every note the score's own synth is given, with when it sounds on the relay's clock
				window.notes = []
				const session = synth.session.bind(synth)
				synth.session = (...a) => {
					const s = session(...a)
					const play = s.play.bind(s)
					s.play = (ev, t) => {
						window.notes.push({
							at: c.now() + (t - context.currentTime) * 1000,
							voice: s.ch[ev.v]?.v.name,
							m: ev.m,
						})
						return play(ev, t)
					}
					return s
				}
				window.landed = []
				window.jukeboxRoom.transport.on('loop', (e) => window.landed.push(e.at))
				window.jb.loop('A')
			})
			await p.getByRole('button', { name: /^Play/ }).first().click()
			p.sockets = sockets
			return p
		}
		async function openJam() {
			const p = await page()
			await p.goto(`http://localhost:${relayPort}/j/${name}?name=ana&instrument=strum`)
			await p.waitForFunction(() => window.jam)
			await p.waitForTimeout(800)
			await p.click('#sound')
			p.drawing = await p.evaluate(async () => {
				const { kit } = await import('/src/instruments/lib/kit.js')
				const { engine, transport, me } = window.jam
				const k = kit(engine.audio)
				const pluck = k.voices.pluck
				window.plucks = []
				k.voices.pluck = (out, o) => {
					window.plucks.push({
						at: transport.clock.now() + (o.time - engine.audio.currentTime) * 1000,
						midi: Math.round(69 + 12 * Math.log2(o.freq / 440)),
					})
					return pluck(out, o)
				}
				window.landed = []
				transport.on('loop', (e) => window.landed.push(e.at))
				// the triad's three strings on every beat, and on the last 16th before each bar line
				const L = engine.seats[me.seat]
				const hits = []
				for (let bar = 0; bar < 4; bar++)
					for (const step of [0, 4, 8, 12, 15])
						for (const string of [2, 3, 4]) hits.push([bar * 16 + step, string, 0.8])
				L.instance.setState({ hits })
				engine.push(L, { now: true })
				return { seat: me.seat, state: JSON.stringify(L.instance.state) }
			})
			return p
		}
		return { ctx, errors, refused, openScore, openJam }
	}

	// Types `to` over the chord `from` in the score's chord row, as a person would: the caret after it,
	// a backspace for each letter, the new chord. `before`, if given, is how long before the next bar
	// line the last key goes down. Returns when that key went down and the bar line after it.
	async function retype(score, from, to, before = null) {
		await score.bringToFront()
		const chord = score.locator('.cm-content .chord', { hasText: new RegExp(`^${from}$`) }).first()
		await chord.waitFor({ timeout: 5000 })
		const box = await chord.boundingBox()
		await score.mouse.click(box.x + box.width - 1, box.y + box.height / 2)
		for (const _ of from) await score.keyboard.press('Backspace')
		await score.keyboard.type(to.slice(0, -1))
		await score.evaluate(async (before) => {
			const c = window.jukeboxRoom.transport.clock
			const wait = (ms) => new Promise((r) => setTimeout(r, ms))
			// the middle of the loop's second bar, or just short of the third bar's line
			if (before === null) while (!(c.pos().bar === 1 && c.pos().beat === 0)) await wait(5)
			else {
				while (c.pos().bar !== 1) await wait(20)
				await wait(c.nextBar() - before - c.now())
			}
		}, before)
		await score.keyboard.type(to.slice(-1))
		const typed = await score.evaluate(() => ({
			at: window.jukeboxRoom.transport.clock.now(),
			line: window.jukeboxRoom.transport.clock.nextBar(),
		}))
		await score.waitForTimeout(250)
		typed.row = await score.evaluate(() =>
			[...document.querySelectorAll('.cm-content .cm-line')]
				.map((l) => l.textContent)
				.find((l) => l.startsWith('chords')),
		)
		return typed
	}
	// What both heard round bar line `at`, where the third bar goes from `was` to `now`.
	async function heard(who, score, jam, at, was, now, before) {
		const j = await jam.evaluate(() => ({
			plucks: window.plucks,
			landed: window.landed,
			stats: window.jam.engine.stats,
		}))
		const s = await score.evaluate(() => ({
			notes: window.notes.filter((n) => n.voice === 'pad'),
			landed: window.landed,
		}))
		const strum = (t) => j.plucks.filter((x) => x.at >= t - 5 && x.at < t + 40)
		const pad = (t) => s.notes.filter((n) => Math.abs(n.at - t) < 60)
		const down = strum(at),
			p0 = pad(at)
		check(
			pcs(down.map((x) => x.midi)) === TRIAD[now],
			`${who}: Jam's strum on the line is ${now} (${down.map((x) => x.midi)})`,
		)
		check(
			pcs(strum(at - BAR / 16).map((x) => x.midi)) === TRIAD.C,
			`${who}: the strum a 16th before it is still C`,
		)
		check(
			pcs(strum(at - 4 * BAR).map((x) => x.midi)) === TRIAD[was],
			`${who}: the same line one loop earlier was ${was}`,
		)
		check(
			p0.length === 1 && pcs(p0[0].m) === TRIAD[now],
			`${who}: the score's own pad on the line is ${now} (${p0.map((n) => n.m)})`,
		)
		const gap = p0.length && down.length ? p0[0].at - Math.min(...down.map((x) => x.at)) : NaN
		check(
			Math.abs(gap) < 30,
			`${who}: the two downbeats are ${gap.toFixed(1)} ms apart on the relay's clock`,
		)
		const beats = [-4, -3, -2, -1, 0, 1, 2, 3].map((b) => strum(at + (b * BAR) / 4).length)
		check(
			beats.every((n) => n === 3),
			`${who}: Jam strummed every beat round it once (${beats})`,
		)
		check(
			j.stats.staleLoops === before.staleLoops && j.stats.late === before.late,
			`${who}: no loop changed behind Jam's scheduler, no steps dropped`,
		)
		const same = await jam.evaluate(({ seat, state }) => {
			const L = window.jam.engine.seats[seat]
			return L.module.id === 'strum' && JSON.stringify(L.instance.state) === state
		}, jam.drawing)
		check(same, `${who}: the strum drawing is as it was left`)
		return { j, s }
	}
	const jamNow = (jam) =>
		jam.evaluate(() => ({
			kind: window.jam.transport.kind,
			peers: window.jam.transport.peers.length,
			loop: window.jam.transport.clock.latestLoop(),
			stats: { ...window.jam.engine.stats },
		}))
	const scoreNow = (score) =>
		score.evaluate(() => ({ ...window.jukeboxRoom.status(), live: window.jb.live() }))

	// 1. The score is there first and sets the room up; Jam joins it.
	{
		console.log('\nthe score first')
		const r = await room(`test-score-first-${process.pid}`)
		const score = await r.openScore()
		await score.waitForTimeout(3500)
		const s0 = await scoreNow(score)
		check(
			s0.relay === relayUrl && score.sockets.some((u) => u.startsWith(relayUrl)),
			`the score sits in the room over the relay (${s0.relay})`,
		)
		check(
			s0.welcomed && s0.live && s0.synced && s0.sent === 1,
			`alone, it sets the room up and plays on its clock (${s0.loop.bpm} bpm, ${JSON.stringify(s0.loop.chords)})`,
		)
		const jam = await r.openJam()
		await jam.waitForTimeout(11000) // a whole loop heard before anything changes
		const j0 = await jamNow(jam)
		check(j0.kind === 'ws' && j0.peers === 2, 'Jam is in the same room over the same relay')
		check(
			j0.loop.root === 'A' && JSON.stringify(j0.loop.chords) === '[0,2,3,4]',
			`Jam has the score's key and chords (${j0.loop.root}, ${JSON.stringify(j0.loop.chords)})`,
		)
		const typed = await retype(score, 'Dm', 'F')
		check(/\| F \|/.test(typed.row), `typed in the editor: ${typed.row}`)
		await score.waitForTimeout(6200)
		const j1 = await jamNow(jam)
		const s1 = await scoreNow(score)
		const at = (await jam.evaluate(() => window.landed)).at(-1)
		check(
			s1.sent === 2 && JSON.stringify(j1.loop.chords) === '[0,2,5,4]',
			`one message from the score; Jam's chords are ${JSON.stringify(j1.loop.chords)}`,
		)
		check(
			at === typed.line,
			`it lands on the next bar line, the third bar's, ${Math.round(at - typed.at)} ms after the key`,
		)
		await heard('score first', score, jam, at, 'Dm', 'F', j0.stats)
		check(!r.errors.length, `no page errors ${r.errors.join(' | ')}`)
		console.log(`     refused, to other machines: ${[...r.refused].join(', ') || 'nothing'}`)
		await r.ctx.close()
	}

	// 2. Jam is there first. The score joins and says nothing until its own chords change; then an edit
	// typed too close to a bar line waits for the next one.
	{
		console.log('\nJam first')
		const r = await room(`test-jam-first-${process.pid}`)
		const jam = await r.openJam()
		await jam.waitForTimeout(2500)
		const before = await jamNow(jam)
		const score = await r.openScore()
		await jam.waitForTimeout(11000)
		const s0 = await scoreNow(score)
		const j0 = await jamNow(jam)
		check(
			s0.welcomed && s0.live && s0.synced && s0.peers === 2,
			'the score joins a room with someone in it and plays on its clock',
		)
		check(
			s0.sent === 0 && JSON.stringify(j0.loop) === JSON.stringify(before.loop),
			'it says nothing: the room is as Jam had it',
		)
		// the worst moment: the last key about 330 ms before the third bar's line, less than the relay needs
		const typed = await retype(score, 'Dm', 'F', 330)
		check(
			/\| F \|/.test(typed.row),
			`typed in the editor ${Math.round(typed.line - typed.at)} ms before a bar line: ${typed.row}`,
		)
		await score.waitForTimeout(13500) // the line it lands on, and the third bar coming round again
		const j1 = await jamNow(jam)
		const s1 = await scoreNow(score)
		const at = (await jam.evaluate(() => window.landed)).at(-1)
		check(
			s1.sent === 1 && JSON.stringify(j1.loop.chords) === '[0,2,5,4]',
			`one message from the score; Jam's chords are ${JSON.stringify(j1.loop.chords)}`,
		)
		check(at === typed.line + BAR, 'too close to that line, it lands on the one after')
		const plucks = await jam.evaluate(() => window.plucks)
		const close = plucks
			.filter((x) => x.at >= typed.line - 5 && x.at < typed.line + 40)
			.map((x) => x.midi)
		check(pcs(close) === TRIAD.Dm, `the line it was too close to still plays Dm, whole (${close})`)
		// the third bar next comes round a loop after the line it missed
		await heard('Jam first', score, jam, typed.line + 4 * BAR, 'Dm', 'F', j0.stats)
		check(!r.errors.length, `no page errors ${r.errors.join(' | ')}`)
		console.log(`     refused, to other machines: ${[...r.refused].join(', ') || 'nothing'}`)
		await r.ctx.close()
	}
} catch (e) {
	console.error(e.message ?? e)
	ok = false
} finally {
	await browser?.close()
	for (const child of started) child.kill()
	rmSync(cache, { recursive: true, force: true })
}
process.exit(ok ? 0 : 1)
