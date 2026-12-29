// node tests/navigation.browser.js — only this private, muted browser writes drafts.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/', async (page) => {
	const button = (name) => page.getByRole('button', { name, exact: true })
	const title = page.getByRole('textbox', { name: 'Title' })
	const row = (n) => page.locator(`#songs [data-name="${n}"] .song`)
	const at = async (n) => {
		await page.waitForURL((u) => u.pathname === `/song/${n}`)
		await page.locator(`[data-name="${n}"] .song.on`).waitFor({ state: 'attached' })
	}
	const choose = async (n) => {
		if (!(await page.isVisible('#songs'))) await button('Songs').click()
		if (!(await row(n).isVisible())) await row(n).locator('xpath=ancestor::details/summary').click()
		await row(n).click()
		await at(n)
	}
	async function draw(sound, count) {
		await page.click('[popovertarget=surface-picker]')
		await page.click('[data-surface=swarm]')
		await page.click('[popovertarget=sound-picker]')
		await page.locator('#sound-picker').getByRole('button', { name: sound, exact: true }).click()
		await page.keyboard.press('Escape')
		const { x, y, width, height } = await page.locator('#surface').boundingBox()
		for (const [a, b] of [
			[0.2, 0.64],
			[0.8, 0.36],
		].slice(0, count)) {
			await page.mouse.move(x + width * 0.1, y + height * a)
			await page.mouse.down()
			await page.mouse.move(x + width * 0.9, y + height * b, { steps: 8 })
			await page.mouse.up()
		}
	}
	async function check(p, sound, count) {
		await p.getByRole('button', { name: sound, exact: true }).waitFor()
		if (!(await p.isVisible('#inspector'))) await p.click('[data-track][aria-pressed=true]')
		await p
			.locator('#inspector')
			.getByText(new RegExp(`${count} / 8 wires`))
			.waitFor()
		await p.keyboard.press('Escape')
		await p.waitForURL(/\?view=surface$/)
	}
	await title.fill('Sketch')
	await title.press('Enter')
	await draw('vibes', 1)
	await choose('dorian')
	await button('Strum').waitFor()
	await draw('flute', 2)
	await choose('new')
	await check(page, 'vibes', 1)
	await page.goBack()
	await at('dorian')
	await check(page, 'flute', 2)
	await page.goForward()
	await at('new')
	await page.reload()
	await check(page, 'vibes', 1)
	const opened = page.waitForEvent('popup')
	await page.evaluate(() => {
		window.open('/song/dorian?view=surface&panel=track')
	})
	const fresh = await opened
	try {
		await check(fresh, 'flute', 2)
	} finally {
		await fresh.close()
	}
	await page.goto(new URL('/play/contour/cello', page.url()).href)
	await button('cello').waitFor()
	assert.equal(await title.inputValue(), 'Dorian')
	await choose('new')
	await page.goBack()
	await page.waitForURL('**/play/contour/cello')
	await button('cello').waitFor()
	assert.equal(await title.inputValue(), 'Dorian')
	await page.goto(new URL('/', page.url()).href)
	await check(page, 'flute', 2)
	await button('Song and pattern').click()
	await page.locator('#inspector [data-inspect=Song] select').selectOption('new')
	await at('new')
	await check(page, 'vibes', 1)
})
