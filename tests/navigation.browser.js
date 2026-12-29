// node tests/navigation.browser.js — only this private, muted tab writes drafts.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/', async (page) => {
	const button = (name) => page.getByRole('button', { name, exact: true })
	const title = page.getByRole('textbox', { name: 'Title' })
	const rename = async (label) => {
		await title.fill(label)
		await title.press('Enter')
	}
	const row = (name) => page.locator(`#songs [data-name="${name}"] .song`)
	const at = async (name) => {
		await page.waitForURL((url) => url.pathname === (name ? `/song/${name}` : '/'))
		await page.locator(`#songs [data-name="${name || 'Untitled'}"] .song.on`).waitFor({ state: 'attached' })
	}
	const choose = async (name) => {
		if (!(await page.isVisible('#songs'))) await button('Songs').click()
		if (!(await row(name).isVisible())) await row(name).locator('xpath=ancestor::details/summary').click()
		await row(name).click()
		await at(name)
	}
	const home = async () => {
		await at(null)
		await page.locator('[data-track="1"][aria-pressed=true]').waitFor()
		assert.equal(await title.inputValue(), 'Untitled 222')
		await button('Steps').waitFor()
	}
	const surface = page.locator('#surface')
	const show = async () => {
		await button('Surface').click()
		await button('Swarm').waitFor()
	}
	const wires = async () => {
		await button('flute').waitFor()
		await page.waitForURL(/\?view=surface&panel=track$/)
		await page
			.locator('#inspector')
			.getByText(/2 \/ 8 wires/)
			.waitFor()
	}
	await page.click('[data-track="1"]')
	await surface.click({ position: { x: 200, y: 240 } })
	await rename('Untitled 222')
	await choose('dorian')
	await show()
	await button('vibes').click()
	await page.locator('#sound-picker').getByRole('button', { name: 'flute', exact: true }).click()
	await page.keyboard.press('Escape')
	const { x, y, width, height } = await surface.boundingBox()
	for (const [a, b] of [
		[0.2, 0.64],
		[0.8, 0.36],
	]) {
		await page.mouse.move(x + width * 0.1, y + height * a)
		await page.mouse.down()
		await page.mouse.move(x + width * 0.9, y + height * b, { steps: 8 })
		await page.mouse.up()
	}
	await page.selectOption('#inspector nav select', 'Track')
	await wires()
	await page.getByRole('link', { name: 'Home' }).click()
	await home()
	await choose('dorian')
	await show()
	await page.selectOption('#inspector nav select', 'Track')
	await wires()
	await page.reload()
	await wires()
	await page.getByRole('link', { name: 'Home' }).click()
	await home()
	await page.reload()
	await home()
	await choose('buschkrugallee')
	await choose('dorian')
	await show()
	await page.selectOption('#inspector nav select', 'Track')
	await wires()
	await rename('My Dorian')
	await choose('akick')
	await button('Score').click()
	await page.goBack()
	await at('dorian')
	assert.equal(await title.inputValue(), 'My Dorian')
	await wires()
	await page.goBack()
	await at('buschkrugallee')
	await page.goBack()
	await home()
	for (const name of ['buschkrugallee', 'dorian', 'akick']) {
		await page.goForward()
		await at(name)
		if (name === 'dorian') await wires()
	}

	// A direct link in a new tab gets a copy of sessionStorage, not a request to recover it.
	await page.waitForFunction(() => JSON.parse(sessionStorage['jukebox:surface']).song === 'akick')
	const opened = page.waitForEvent('popup')
	await page.evaluate(() => {
		window.open('/song/akick?view=surface&panel=track')
	})
	const fresh = await opened
	try {
		assert.equal(await fresh.evaluate(() => JSON.parse(sessionStorage['jukebox:surface']).song), 'akick')
		await fresh.getByRole('button', { name: 'vibes', exact: true }).waitFor()
		await fresh
			.locator('#inspector')
			.getByText(/0 \/ 8 wires/)
			.waitFor()
	} finally {
		await fresh.close()
	}
})
