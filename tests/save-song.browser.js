// node tests/save-song.browser.js — a private, muted browser with storage of its own.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

// A tenth of a second of a 440 Hz tone.
function wav(rate = 8000, n = 800) {
	const b = Buffer.alloc(44 + n * 2)
	b.write('RIFF', 0)
	b.writeUInt32LE(36 + n * 2, 4)
	b.write('WAVEfmt ', 8)
	b.writeUInt32LE(16, 16)
	b.writeUInt16LE(1, 20)
	b.writeUInt16LE(1, 22)
	b.writeUInt32LE(rate, 24)
	b.writeUInt32LE(rate * 2, 28)
	b.writeUInt16LE(2, 32)
	b.writeUInt16LE(16, 34)
	b.write('data', 36)
	b.writeUInt32LE(n * 2, 40)
	for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2)
	return b
}

const path = await screenshot('/', async (page) => {
	const button = (name) => page.getByRole('button', { name, exact: true })
	const title = page.getByRole('textbox', { name: 'Title' })
	const rename = async (name) => {
		await title.fill(name)
		await title.press('Enter')
	}
	const songs = async () => (await page.isVisible('#songs')) || button('Songs').click()
	const row = (n) => page.locator(`#songs [data-name="${n}"]`)
	const drop = async (n) => {
		await songs()
		await row(n).hover()
		await row(n).locator('.drop').click()
	}
	const drawing = (n) => page.evaluate((n) => JSON.parse(localStorage.getItem('jukebox:surface:' + n)), n)
	await rename('Garden song')
	await button('Add track').click()
	await button('Add track').click()
	await page.click('[data-track="1"]')
	await page.locator('#surface').click({ position: { x: 200, y: 240 } })
	await page.locator('#sound-picker input[type=file]').setInputFiles({ name: 'door.wav', mimeType: 'audio/wav', buffer: wav() })
	const clip = page.locator('[popovertarget=sound-picker]').filter({ hasText: 'door.wav' })
	await clip.waitFor()
	const own = await drawing('new')
	assert.equal(own.tracks.length, 4)
	assert.equal(own.tracks[1].drawings.steps.state.s.filter(Boolean).length, 1)
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.setBacking(false))
	const backing = () => page.evaluate(async () => (await import('/src/ui/state.js')).jb.backing())
	await songs()
	await button('New song').click()
	await page.waitForURL('**/song/new-2?view=surface')
	await page.locator('[data-track="0"][aria-pressed=true]').waitFor()
	assert.equal(await page.locator('[data-track]').count(), 2)
	assert.equal(await clip.count(), 0)
	assert.equal(await backing(), true)
	await row('new').locator('.song').click()
	await clip.waitFor()
	assert.equal(await backing(), false)
	await drop('new')
	await page.waitForURL('**/song/new-2?view=surface')
	assert.equal(await drawing('new'), null)
	await button('Undo').click()
	await clip.waitFor()
	assert.deepEqual(await drawing('new'), own)
	assert.equal(await backing(), false)

	// Intercept the file endpoints and supply the saved text to the next load, without writing into music/.
	let saved
	await page.route('**/__save?*', (route) => {
		assert.equal(new URL(route.request().url()).searchParams.get('name'), 'garden-song')
		saved = route.request().postData()
		return route.fulfill({ body: 'ok' })
	})
	await page.route('**/__delete?*', (route) => route.fulfill({ body: 'ok' }))
	await page.route('**/src/songs.js*', async (route) => {
		const response = await route.fetch()
		const body = await response.text()
		await route.fulfill({ response, body: body + `\nSONGS['garden-song'] = ${JSON.stringify(saved)}; NAMES.push('garden-song');` })
	})
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.save())
	await page.waitForURL('**/song/garden-song?view=surface')
	await clip.waitFor()
	assert.match(saved, /Garden song/)
	assert.equal(await backing(), false)
	assert.deepEqual(await drawing('garden-song'), own)
	assert.equal(await drawing('new'), null)
	assert.equal(await page.evaluate(() => JSON.parse(localStorage['jukebox:drafts']).new), undefined)
	page.once('dialog', (d) => d.accept())
	await drop('garden-song')
	await row('garden-song').waitFor({ state: 'detached' })
	await button('Undo').click()
	await clip.waitFor()
	await page.reload()
	await page.locator('[data-track="1"][aria-pressed=true]').waitFor()
	assert.equal(await page.locator('[data-track]').count(), 4)
	assert.equal(await title.inputValue(), 'Garden song')
	assert.equal(await clip.count(), 0)
	assert.deepEqual(await drawing('garden-song'), own)
	assert.equal(await page.evaluate(async () => (await import('/src/ui/state.js')).jb.score()), saved)

	// On a phone the × shows only on the open song. A tap where another row hides one opens that song instead.
	const context = await page
		.context()
		.browser()
		.newContext({
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: true,
			serviceWorkers: 'block',
		})
	await context.route('**/*', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort()))
	try {
		const phone = await context.newPage()
		phone.setDefaultTimeout(7500)
		await phone.goto(new URL('/', page.url()).href)
		await phone.locator('[data-track="1"]').waitFor()
		const name = phone.getByRole('textbox', { name: 'Title' })
		const songs = phone.getByRole('button', { name: 'Songs', exact: true })
		const row = phone.locator('#songs [data-name="new"]')
		const tapCross = async () => {
			await songs.tap()
			const { x, y, width, height } = await row.locator('.drop').boundingBox()
			await phone.touchscreen.tap(x + width / 2, y + height / 2)
		}
		await name.fill('Untitled 222')
		await name.press('Enter')
		await phone.evaluate(async () => (await import('/src/ui/state.js')).jb.pick('konvoi'))
		await phone.waitForURL('**/song/konvoi?view=surface')
		assert.ok(await phone.evaluate(() => matchMedia('(hover: none)').matches))
		assert.equal(await row.locator('.drop').evaluate((el) => getComputedStyle(el).opacity), '0')
		await tapCross()
		await phone.waitForURL('**/song/new?view=surface')
		await phone.locator('[data-track="1"]').waitFor()
		assert.equal(await name.inputValue(), 'Untitled 222')
		assert.equal(await row.locator('.drop').evaluate((el) => getComputedStyle(el).opacity), '1')
		await tapCross()
		await row.waitFor({ state: 'detached' })
		await phone.getByRole('button', { name: 'Undo', exact: true }).tap()
		await phone.waitForURL('**/song/new?view=surface')
		assert.equal(await name.inputValue(), 'Untitled 222')
	} finally {
		await context.close()
	}
})
console.log(path)
