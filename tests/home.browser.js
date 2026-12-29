// node tests/home.browser.js — a private, muted browser. Intercept Save: never write a real song.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/', async (page) => {
	const title = page.getByRole('textbox', { name: 'Title' })
	const drawing = await page.locator('#surface').elementHandle()
	const button = (name) => page.getByRole('button', { name, exact: true })
	const play = await page.locator('#play').elementHandle()
	for (const panel of ['#roll', '#inspector', '#songs']) assert.equal(await page.isVisible(panel), false)
	await button('Show piano roll').click()
	await page.locator('#roll').waitFor()
	await button('Hide piano roll').click()
	await button('Inspector').click()
	await page.selectOption('#inspector nav select', 'Sound')
	await button('Inspector').click()
	await button('Add track').click()
	await page.locator('[data-track="2"][aria-pressed=true]').waitFor()
	assert.equal(await title.inputValue(), 'Untitled')
	await button('Score').click()
	await title.fill('Garden song')
	await title.press('Enter')
	assert.ok(await drawing.evaluate((el) => el.isConnected))
	assert.equal(new URL(page.url()).pathname, '/')

	// Leave before the editor's typing delay expires. Back and reload must both have the whole edit.
	const score = await page.evaluate(async () => (await import('/src/ui/state.js')).jb.text())
	const edited = score.replace('tempo 96', 'tempo 102')
	await page.locator('.cm-content').fill(edited)
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.pick('konvoi'))
	await page.waitForURL('**/song/konvoi')
	assert.ok(await play.evaluate((el) => el.isConnected))
	await page.goBack()
	await page.locator('#surface').waitFor()
	assert.equal(await title.inputValue(), 'Garden song')
	await page.reload()
	await page.locator('[data-track="2"][aria-pressed=true]').waitFor()
	assert.equal(await title.inputValue(), 'Garden song')

	let saved
	await page.route('**/__save?*', (route) => {
		saved = route.request().postData()
		return route.fulfill({ body: 'ok' })
	})
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.save())
	await page.waitForURL('**/song/garden-song?view=surface')
	assert.equal(saved, edited)
})

// A Home score and an ordinary browser draft are different songs, even when both started as Untitled.
await screenshot('/', async (page) => {
	const title = page.getByRole('textbox', { name: 'Title' })
	const rename = async (name) => {
		await title.fill(name)
		await title.press('Enter')
	}
	const drafts = page.locator('#songs details').filter({ hasText: 'Browser drafts' })
	const step = () => page.locator('#surface').click({ position: { x: 200, y: 240 } })
	const notes = () => page.evaluate(() => JSON.parse(localStorage['jukebox:bare-surface']).tracks[1].drawings.steps.state.s.filter(Boolean))
	await page.click('[data-track="1"]')
	await step()
	assert.equal((await notes()).length, 1)
	await rename('Untitled 222')
	await page.getByRole('button', { name: 'Songs', exact: true }).click()
	await drafts.locator('.song.on').waitFor()
	assert.equal(await drafts.locator('.song.on').innerText(), 'Untitled 222')
	await page.getByRole('button', { name: 'New song' }).click()
	await page.waitForURL('**/song/new')
	assert.deepEqual(await drafts.locator('.song').allInnerTexts(), ['Untitled 222', 'Untitled'])
	await rename('Another draft')
	assert.equal(await drafts.locator('.song.on').innerText(), 'Another draft')
	assert.equal(new URL(page.url()).pathname, '/song/new')
	await drafts.getByRole('button', { name: 'Untitled 222' }).click()
	await page.waitForURL(new URL('/', page.url()).href)
	await page.locator('[data-track="1"][aria-pressed=true]').waitFor()
	assert.equal(await title.inputValue(), 'Untitled 222')
	await page.reload()
	await page.locator('[data-track="1"][aria-pressed=true]').waitFor()
	assert.equal(await title.inputValue(), 'Untitled 222')
	await step() // Tapping again removes the restored note, rather than adding a new one.
	assert.deepEqual(await notes(), [])
	await page.getByRole('button', { name: 'Songs', exact: true }).click()
	assert.deepEqual(await drafts.locator('.song').allInnerTexts(), ['Untitled 222', 'Another draft'])
})
