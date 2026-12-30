// node tests/loopjam.browser.js: two muted browsers play a loopjam together over a local WebSocket relay.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'vite'
import { launch } from '../scripts/screenshot.js'
import { start } from './relay.js'

async function rings(page) {
	const { x, y, width, height } = await page.locator('#table').boundingBox()
	const size = Math.min(width - 24, height - 48)
	const at = (angle, r) => [x + width / 2 + Math.cos(angle) * size * r, y + 24 + (height - 48) / 2 + Math.sin(angle) * size * r]
	return {
		on: (i, turn, up = 0.5) => at((turn - 0.25) * 2 * Math.PI, 0.16 + i * 0.065 + up * 0.0533),
		badge: (i, along = 0) => at(Math.PI * 0.75 - (i * Math.PI) / 2 + along, 0.505),
	}
}

const seatSteps = (page, i) =>
	page.evaluate((idx) => window.jukeboxLoopjam?.client.seatAt(`seat${idx + 1}`)?.state?.s?.filter(Boolean).length ?? 0, i)
const seatHits = (page, i) => page.evaluate((idx) => window.jukeboxLoopjam?.client.seatAt(`seat${idx + 1}`)?.state?.hits?.length ?? 0, i)

const relay = await start()
const relayUrl = `ws://127.0.0.1:${relay.port}`
const cacheDir = await mkdtemp(join(tmpdir(), 'jukebox-together-vite-'))
let server
const browsers = []

try {
	server = await createServer({
		cacheDir,
		logLevel: 'error',
		server: {
			host: '127.0.0.1',
			port: 0,
			strictPort: true,
			hmr: false,
			watch: null,
			proxy: { '/sync/ws': { target: relayUrl, ws: true } },
		},
	})
	await server.listen()
	const base = `http://127.0.0.1:${server.httpServer.address().port}`

	const errors = []
	const makePage = async () => {
		const browser = await launch()
		browsers.push(browser)
		const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
		const page = await ctx.newPage()
		page.setDefaultTimeout(20000)
		page.on('pageerror', (e) => {
			console.error(e)
			errors.push(e)
		})
		return { ctx, page }
	}

	const a = await makePage()
	await a.page.goto(`${base}/`)
	await a.page.locator('html[data-ready]').waitFor()
	assert.equal(await a.page.evaluate(() => Boolean(window.jukeboxLoopjam)), false, 'solo page must not join a room')

	// Start a loopjam from the front page.
	await a.page.locator('.loopjam-toggle button').click()
	await a.page.waitForURL('**/room/*')
	await a.page.locator('#table .machine').waitFor()
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.status().welcomed && window.jukeboxLoopjam?.mySeat() === 0)
	const roomUrl = a.page.url()
	assert.equal(await a.page.evaluate(() => window.jukeboxLoopjam.relay), `${base.replace('http:', 'ws:')}/sync/ws`)

	// Press Play on Tab A.
	await a.page.locator('.play button').click()
	await a.page.waitForFunction(async () => (await import('/src/ui/state.js')).jb.live())

	// Draw on ring 0 (Strum) while alone.
	let ringA = await rings(a.page)
	await a.page.mouse.move(...ringA.on(0, 0.25, 0.05))
	await a.page.mouse.down()
	await a.page.mouse.move(...ringA.on(0, 0.25, 0.95), { steps: 6 })
	await a.page.mouse.up()
	await a.page.waitForFunction(() => (window.jukeboxLoopjam?.client.seatAt('seat1')?.state?.hits?.length ?? 0) >= 3)

	// Alone: move to ring 1 (Steps), draw a step, and verify ring 0 stays intact; then move back to ring 0.
	await a.page.locator('[data-track="1"]').click()
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.mySeat() === 1)
	ringA = await rings(a.page)
	await a.page.mouse.click(...ringA.on(1, 0.26, 0.7))
	await a.page.waitForFunction(() => (window.jukeboxLoopjam?.client.seatAt('seat2')?.state?.s?.filter(Boolean).length ?? 0) >= 1)
	assert.ok((await seatHits(a.page, 0)) >= 3, 'ring 0 drawing stays after moving to ring 1')
	await a.page.locator('[data-track="0"]').click()
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.mySeat() === 0)

	// Tab B opens the shared link, hears the same loop, gets the existing drawings and takes a free ring.
	const b = await makePage()
	// Lose the table download once. The guest should recover without reloading the page.
	const tableScript = '**/src/table/table.js'
	let dropped = false
	await b.page.route(
		tableScript,
		(route) => {
			dropped = true
			return route.abort('connectionreset')
		},
		{ times: 1 },
	)
	await b.page.goto(roomUrl)
	await b.page.locator('#table .machine').waitFor()
	assert.ok(dropped, 'the guest lost the first table download')
	await b.page.waitForFunction(() => window.jukeboxLoopjam?.status().welcomed && window.jukeboxLoopjam?.mySeat() === 1)
	await b.page.waitForFunction(() => window.jukeboxLoopjam?.status().peers === 2)
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.status().peers === 2)
	await b.page.locator('.loopjam-people').getByText('Player 1, You').waitFor()
	const bar = b.page.locator('.top')
	assert.ok(
		await bar.evaluate((el) => el.clientHeight === el.querySelector('.lcd').offsetHeight && el.scrollWidth <= el.clientWidth),
		'the room fits one row at 1280px',
	)

	const backing = (page) => page.evaluate(async () => (await import('/src/ui/state.js')).jb.loopjamBacking())
	const shared = await backing(a.page)
	assert.ok(shared?.text && shared.pattern, 'the room started with a song part')
	assert.deepEqual(await backing(b.page), shared, 'the guest got the same score and pattern')

	// Tab B received Tab A's drawings on ring 0 and ring 1, and cannot take Tab A's occupied ring 0.
	assert.ok((await seatHits(b.page, 0)) >= 3, 'Tab B received ring 0 Strum drawing')
	assert.ok((await seatSteps(b.page, 1)) >= 1, 'Tab B received ring 1 Steps drawing')
	assert.equal(await b.page.locator('[data-track="0"]').isDisabled(), true, 'occupied ring 0 is locked for Tab B')

	// Tab B presses Play and syncs clock with Tab A.
	await b.page.locator('.play button').click()
	await b.page.waitForFunction(async () => (await import('/src/ui/state.js')).jb.live())
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.client.clock.stats().locked)
	await b.page.waitForFunction(() => window.jukeboxLoopjam?.client.clock.stats().locked)
	await delay(200)
	const wallOrigin = async (page) =>
		page.evaluate(async () => {
			const { jb } = await import('/src/ui/state.js')
			return (performance.timeOrigin + performance.now()) / 1000 - jb.elapsed()
		})
	const [originA, originB] = await Promise.all([wallOrigin(a.page), wallOrigin(b.page)])
	const { bars, beatsPerBar, bpm } = await a.page.evaluate(() => window.jukeboxLoopjam.status().loop)
	const loopDur = (bars * beatsPerBar * 60) / bpm
	const phaseDiff = Math.abs((((originA - originB) % loopDur) + loopDur) % loopDur)
	const wrappedDiff = Math.min(phaseDiff, loopDur - phaseDiff)
	assert.ok(wrappedDiff < 0.05, `expected synced loop phase within 50ms, got ${Math.round(wrappedDiff * 1000)}ms`)

	// Tab B draws a second step on ring 1 -> Tab A receives it on the next bar.
	const ringB = await rings(b.page)
	await b.page.mouse.click(...ringB.on(1, 0.55, 0.4))
	await a.page.waitForFunction(() => (window.jukeboxLoopjam?.client.seatAt('seat2')?.state?.s?.filter(Boolean).length ?? 0) >= 2)

	// New room moves only Tab A. The original loop, its players and drawings stay put.
	await a.page.locator('.more-toggle button').click()
	await a.page.getByRole('button', { name: 'New room', exact: true }).click()
	await a.page.waitForURL((url) => url.href !== roomUrl && url.pathname.startsWith('/room/'))
	await a.page.waitForFunction(() => window.jukeboxLoopjam?.status().welcomed)
	assert.equal(await backing(a.page), null)
	assert.equal(await seatHits(a.page, 0), 0)
	await a.ctx.close()
	await b.page.waitForFunction(() => window.jukeboxLoopjam?.status().peers === 1)
	assert.equal(
		await b.page.evaluate(async () => (await import('/src/ui/state.js')).jb.live()),
		true,
		'Tab B keeps playing when Tab A leaves',
	)
	assert.ok((await seatHits(b.page, 0)) >= 3, 'ring 0 drawing stays after Tab A leaves')
	assert.equal(await b.page.locator('[data-track="0"]').isDisabled(), false, 'ring 0 is free again after Tab A leaves')
	await b.page.locator('[data-track="0"]').click()
	await b.page.waitForFunction(() => window.jukeboxLoopjam?.mySeat() === 0)

	// Solo localStorage was never touched.
	const soloKeys = await b.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('jukebox:surface:')))
	assert.deepEqual(soloKeys, [], 'loopjam must not write solo surface drafts to localStorage')

	const table = b.page.locator('#table')
	const beforeDisconnect = await table.boundingBox()
	// A persistent download failure must not take up a seat at an invisible table.
	await b.page.route(tableScript, (route) => route.abort('connectionreset'))
	await b.page.reload()
	await b.page.getByText('The table didn’t load. Reload the page to try again.').waitFor()
	assert.equal(await b.page.evaluate(() => Boolean(window.jukeboxLoopjam)), false)
	await b.page.unroute(tableScript)

	// A broken connection must not silently open a room that only this browser can see.
	await b.ctx.routeWebSocket('**/sync/ws?*', (socket) => socket.close())
	await b.page.reload()
	await b.page.getByText('Can’t connect to the loopjam.', { exact: false }).waitFor()
	assert.equal(await b.page.evaluate(() => window.jukeboxLoopjam.status().welcomed), false)
	await b.page.locator('html[data-ready]').waitFor()
	assert.deepEqual(await table.boundingBox(), beforeDisconnect, 'a connection notice must not move or resize the table')
	await b.page.getByRole('button', { name: 'Leave loopjam' }).click()
	await b.page.locator('.loopjam-notice').waitFor({ state: 'detached' })
	await b.page.locator('.play button').click()
	await b.page.waitForFunction(async () => (await import('/src/ui/state.js')).jb.live())

	await b.ctx.close()
	if (errors.length) throw errors[0]
	console.log(`ok: two-browser loopjam synced over ${relayUrl} (phase diff ${Math.round(wrappedDiff * 1000)}ms)`)
} finally {
	await Promise.all(browsers.map((browser) => browser.close()))
	await server?.close()
	relay.close()
	await rm(cacheDir, { recursive: true, force: true })
}
