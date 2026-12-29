// node tests/home.browser.js — a private, muted browser. Intercept Save: never write a real song.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/', async (page) => {
	const title = page.getByRole('textbox', { name: 'Title' })
	const drawing = await page.locator('#surface').elementHandle()
	assert.equal(await title.inputValue(), 'Untitled')
	await page.getByRole('button', { name: 'Score', exact: true }).click()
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
	await page.goBack()
	await page.locator('#surface').waitFor()
	assert.equal(await title.inputValue(), 'Garden song')
	await page.reload()
	await page.locator('#surface').waitFor()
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
