// node tests/first-strum.browser.js — new and older drafts, in a private muted browser.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/', async (page) => {
	const button = (name) => page.getByRole('button', { name, exact: true })
	const header = 'title Existing\nkey F#m\ntempo 123\nbeats 4\nsteps 4\n'
	async function strum(key, tempo) {
		await page.locator('[data-track="0"][aria-pressed=true]').waitFor()
		assert.equal(await page.locator('#quiet').innerText(), '')
		const state = await page.evaluate(async () => {
			const { jb } = await import('/src/ui/state.js')
			const { key, tempo, loop } = jb.song()
			return [key.name, tempo, loop.sections[0].bars, loop.events.length]
		})
		assert.deepEqual(state, [key, tempo, 4, 0])
		const { x, y, width, height } = await page.locator('#surface').boundingBox()
		await page.mouse.move(x + width * 0.02, y + height * 0.03)
		await page.mouse.down()
		await page.mouse.move(x + width * 0.02, y + height * 0.97, { steps: 10 })
		await page.mouse.up()
		await page.click('#play')
		await page.locator('#notes button').first().waitFor()
		await page.click('#play')
	}
	await page.evaluate((header) => {
		localStorage['jukebox:drafts'] = JSON.stringify({ existing: header, broken: header + 'bad setting\n' })
		localStorage['jukebox:made'] = JSON.stringify(['existing', 'broken'])
	}, header)
	const go = (n) => page.goto(new URL(`/song/${n}?view=surface`, page.url()).href)
	await go('existing')
	await strum('F#m', 123)
	await page.reload()
	await page.locator('[data-track="0"]').waitFor()
	assert.equal(await page.evaluate(async () => (await import('/src/ui/state.js')).jb.score()), header)
	assert.equal(
		await page.evaluate(() => JSON.parse(localStorage['jukebox:surface:existing']).tracks[0].drawings.strum.state.hits.length),
		6,
	)
	let saved
	await page.route('**/__save?*', (route) => {
		saved = route.request().postData()
		return route.fulfill({ body: 'ok' })
	})
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.save())
	assert.ok(saved.startsWith(header))
	assert.deepEqual(await page.evaluate(async (t) => (await import('/src/score.js')).compile(t).errors, saved), [])
	await go('broken')
	await page
		.locator('#quiet')
		.filter({ hasText: /has mistakes/ })
		.waitFor()
	if (!(await page.isVisible('#songs'))) await button('Songs').click()
	await button('New song').click()
	await page.waitForURL(/\/song\/new\?view=surface$/)
	await strum('Dm', 96)
})
