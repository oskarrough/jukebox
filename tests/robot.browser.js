// node tests/robot.browser.js: hand a robot a motif alone and in a loopjam, in two muted browsers.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { launch } from '../scripts/screenshot.js'
import { start } from './relay.js'

const relay = await start()
const cacheDir = await mkdtemp(join(tmpdir(), 'jukebox-robot-vite-'))
const browsers = []
const errors = []
let server
async function open(url) {
	const browser = await launch()
	browsers.push(browser)
	const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })).newPage()
	page.setDefaultTimeout(20000)
	page.on('pageerror', (e) => errors.push(e))
	await page.goto(url)
	return page
}
const row = (page, n) => page.locator('#robots li').nth(n)
const robots = (page) => page.getByRole('button', { name: 'Robots' })
const example = async (page) => {
	await page.getByRole('button', { name: 'Tools' }).click()
	await page.locator('#example').click()
	await page.keyboard.press('Escape')
}
const seat = (page, i) => page.evaluate((i) => window.jukeboxLoopjam.client.seatAt(`seat${i + 1}`), i)
const robotAt = (page, i, there) =>
	page.waitForFunction(([i, there]) => Boolean(window.jukeboxLoopjam?.client.seatAt(`seat${i + 1}`)?.robot) === there, [i, there])

try {
	server = await createServer({
		cacheDir,
		logLevel: 'error',
		server: {
			host: '127.0.0.1',
			port: 0,
			hmr: false,
			watch: null,
			proxy: { '/sync/ws': { target: `ws://127.0.0.1:${relay.port}`, ws: true } },
		},
	})
	await server.listen()
	const base = `http://127.0.0.1:${server.httpServer.address().port}`

	// In a room, on Steps.
	const a = await open(`${base}/room/robot-test`)
	await a.waitForFunction(() => window.jukeboxLoopjam?.mySeat() === 0)
	await robots(a).click()
	assert.equal(await row(a, 2).getByRole('button', { name: 'Ask a robot' }).isDisabled(), true, 'nothing to hand over yet')
	await a.keyboard.press('Escape')
	await a.locator('[data-track="1"]').click()
	await a.waitForFunction(() => window.jukeboxLoopjam.mySeat() === 1)
	await example(a)
	await robots(a).click()
	if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/ask.png` })
	await row(a, 0).getByRole('button', { name: 'Ask a robot' }).click()
	await robotAt(a, 0, true)
	const asked = await seat(a, 0)

	// A friend takes a bare seat, not the robot's, and sees it there. Its part changes without a message.
	await a.locator('.play button').click()
	const b = await open(`${base}/room/robot-test`)
	await b.waitForFunction(() => window.jukeboxLoopjam?.mySeat() === 2)
	await robotAt(b, 0, true)
	assert.equal(await b.evaluate(() => window.jukeboxLoopjam.occupant(0).label), 'robot')
	if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/room.png` })
	assert.deepEqual(await seat(a, 0), asked, 'the room keeps the motif, not every variation')

	// Mix says who sits where, leaves out the empty seat, and a friend's or robot's level changes only for you.
	await a.getByRole('button', { name: 'Mix', exact: true }).click()
	const mix = a.locator('#inspector')
	await mix.getByRole('heading', { name: 'Around the table' }).waitFor()
	await mix.locator('.fader small', { hasText: /^robot · / }).waitFor()
	await mix.locator('.fader small', { hasText: /^you · / }).waitFor()
	const mute = (i) => mix.getByRole('button', { name: `Mute Track ${i}` })
	const muted = (i, is) => mix.locator(`[aria-label="Mute Track ${i}"][aria-pressed=${is}]`).waitFor()
	await mute(1).click()
	await muted(1, true)
	if (process.env.SHOTS) await mix.screenshot({ path: `${process.env.SHOTS}/mix.png` })
	assert.equal((await seat(b, 0)).muted, false)
	// The friend draws, and stays muted for you.
	await mute(3).click()
	await muted(3, true)
	await example(b)
	await a.waitForFunction(() => window.jukeboxLoopjam.client.seatAt('seat3')?.surface)
	await a.waitForTimeout(300)
	await muted(3, true)

	// The friend takes its seat and keeps the part, then leaves, and it goes on without the robot.
	await b.locator('[data-track="0"]').click()
	await robotAt(a, 0, false)
	const taken = await seat(a, 0)
	assert.equal(taken.surface, asked.surface)
	assert.ok(taken.state.marbles ?? taken.state.riff.replaceAll('.', ''), 'its part is still there')
	// You muted the robot and the friend. The friend took the robot's seat, and is still muted there.
	await muted(1, true)
	await mute(1).click()
	await muted(1, false)
	await a.keyboard.press('Escape')

	// Either of them can send one away.
	await robots(a).click()
	await row(a, 3).getByRole('button', { name: 'Ask a robot' }).click()
	await robotAt(b, 3, true)
	await robots(b).click()
	await row(b, 3).getByRole('button', { name: 'Send away' }).click()
	await robotAt(a, 3, false)
	assert.equal((await seat(a, 3)).robot, null)

	// Everyone leaves; the robot and its part are there for whoever comes next.
	await b.keyboard.press('Escape')
	await robots(a).click()
	await row(a, 3).getByRole('button', { name: 'Ask a robot' }).click()
	await robotAt(b, 3, true)
	await b.close()
	await a.close()
	const c = await open(`${base}/room/robot-test`)
	await robotAt(c, 3, true)

	// Alone, over a song: it survives a reload.
	await c.goto(`${base}/`)
	await c.locator('html[data-ready]').waitFor()
	await c.locator('[data-track="1"]').click()
	await example(c)
	await robots(c).click()
	await row(c, 2).getByRole('button', { name: 'Ask a robot' }).click()
	await robots(c).click()
	await row(c, 2).getByText('robot on').waitFor()
	await c.reload()
	await c.locator('html[data-ready]').waitFor()
	await robots(c).click()
	await row(c, 2).getByText('robot on').waitFor()
	await c.setViewportSize({ width: 320, height: 700 })
	if (process.env.SHOTS) await c.screenshot({ path: `${process.env.SHOTS}/small.png` })
	if (errors.length) throw errors[0]
	console.log('ok: a robot plays your motif alone and in a room, gives up its seat and can be sent away')
} finally {
	await Promise.all(browsers.map((browser) => browser.close()))
	await server?.close()
	relay.close()
	await rm(cacheDir, { recursive: true, force: true })
}
