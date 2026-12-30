// node tests/about.browser.js: the illustrated song plays on its own, never opening a draft.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

// The ? leads here and back, and what was drawn is still there.
await screenshot('/play/steps/piano', async (page) => {
	const box = await page.locator('#surface').boundingBox()
	await page.locator('#surface').click({ position: { x: box.width * 0.5, y: box.height * 0.3 } })
	const drawn = () =>
		page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith('jukebox:surface:'))))
	const before = await drawn()
	assert.match(before, /steps/)
	await page.locator('.play button').click()
	await page.locator('.hello-toggle button').click()
	const [about] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'New here?' }).click()])
	await about.locator('#about #table > .machine').waitFor()
	assert.equal(await page.evaluate(async () => (await import('/src/ui/state.js')).jb.live()), false)
	await Promise.all([about.waitForEvent('close'), about.getByRole('link', { name: 'Back to Ekkoleg' }).click()])
	assert.equal(await drawn(), before)
})

// On the score, the ? leads to how to write a song, and that stays open while you write.
await screenshot('/song/midnight-octet', async (page) => {
	const guide = page.locator('#guide:popover-open')
	await page.locator('.hello-toggle button').click()
	await page.locator('#hello').getByRole('button', { name: 'How to write a song' }).click()
	await guide.waitFor()
	for (const piece of [':novib', ':vib', ':flutter', 'G5<-------:novib --------:vib', 'b B O', 'spot', 'O.p.'])
		assert.ok((await guide.textContent()).includes(piece), piece)
	assert.equal(await guide.locator('a[link][href="?song=the-fourth-tumbler"]').count(), 1)
	await page
		.locator('.cm-line')
		.first()
		.click({ position: { x: 5, y: 5 } })
	assert.equal(await guide.count(), 1)
	await page.keyboard.press('Escape')
	await guide.waitFor({ state: 'detached' })
	await page.locator('.guide-toggle button').click()
	await guide.waitFor()
	await guide.getByRole('button', { name: 'Close' }).click()
	await guide.waitFor({ state: 'detached' })
})

console.log(
	await screenshot('/about', async (page) => {
		const button = (name) => page.getByRole('button', { name, exact: true })
		assert.equal(await page.locator('.app, .chord.now').count(), 0)
		// Stopped, a chord can be heard, and Space plays as it does in the Jukebox.
		await button('Change chord 4: Gm7').click()
		await button('Change chord 4: Dm7').waitFor()
		await page.locator('body').press('Space')
		await page.locator('.chord.now').waitFor()
		await button('Change chord 1: Dm7').click()
		await button('Change chord 1: F6').waitFor()
		const file = await page.getByRole('link', { name: 'Download .song' }).getAttribute('href')
		assert.match(decodeURIComponent(file), /chords \| F6 \| F6 \| C \| Dm7 \|/)
		await button('Cello').click()
		await button('swell').click()
		assert.equal(await page.getByRole('link', { name: 'Swarm' }).getAttribute('href'), '/play/swarm/cello')
		await page.locator('.drawn canvas').click({ position: { x: 120, y: 20 } })
		await page.waitForFunction(async () => (await import('/src/track/take.js')).yours.take?.events.some((e) => e.source.inst === 'cello'))
		await button('Stop').click()
		await button('Play').waitFor()
		assert.equal(await page.evaluate(() => localStorage.getItem('jukebox:last-song')), null)
	}),
)
