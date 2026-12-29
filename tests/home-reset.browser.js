// node tests/home-reset.browser.js — a private, muted browser with storage of its own.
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
	const home = page.locator('#songs [data-name="Untitled"]')
	const reset = home.getByRole('button', { name: /^Reset Home/ })
	const undo = button('Undo')
	const kept = page.getByText('Drawings and clips kept')
	const score = () => page.evaluate(async () => (await import('/src/ui/state.js')).jb.text())
	const stored = () => page.evaluate(() => JSON.parse(localStorage['jukebox:home-score']))
	const drawing = () => page.evaluate(() => JSON.parse(localStorage['jukebox:bare-surface']).tracks)
	const drafts = () => page.evaluate(() => localStorage['jukebox:drafts'])
	const songs = async () => (await page.isVisible('#songs')) || button('Songs').click()
	const clear = async () => {
		await songs()
		await home.hover()
		await reset.click()
	}
	const reload = async () => {
		await page.reload()
		await page.locator('[data-track="1"][aria-pressed=true]').waitFor()
	}
	const fresh = await score()

	// Another browser draft, a drawing, and a clip in this document.
	await songs()
	assert.equal(await reset.count(), 0)
	await button('New song').click()
	await page.waitForURL('**/song/new')
	await rename('Another draft')
	await home.locator('.song').click()
	await page.locator('[data-track="1"]').click()
	await page.locator('#surface').click({ position: { x: 200, y: 240 } })
	await rename('Untitled 222')
	await page.locator('#sound-picker input[type=file]').setInputFiles({ name: 'door.wav', mimeType: 'audio/wav', buffer: wav() })
	const clip = page.locator('[popovertarget=sound-picker]').filter({ hasText: 'door.wav' })
	await clip.waitFor()
	const [old, drawn, others] = [await score(), await drawing(), await drafts()]
	assert.equal(drawn[1].drawings.steps.state.s.filter(Boolean).length, 1)
	assert.match(others, /Another draft/)
	const untouched = async () => {
		assert.deepEqual(await drawing(), drawn)
		assert.equal(await drafts(), others)
	}

	await songs()
	// At Home only Home's own row has a ×. It leaves a fresh Home open, and Undo brings the old one back.
	assert.equal(await page.locator('#songs .drop').count(), 1)
	await clear()
	await kept.waitFor()
	assert.equal(await title.inputValue(), 'Untitled')
	assert.equal(await stored(), fresh)
	assert.equal(await reset.count(), 0)
	await untouched()
	assert.ok(await clip.isVisible())
	await undo.click()
	await reset.waitFor()
	assert.equal(await title.inputValue(), 'Untitled 222')
	assert.equal(await undo.count(), 0)
	await untouched()
	assert.ok(await clip.isVisible())
	await reload()
	assert.equal(await score(), old)

	// From the keyboard, with the last keystrokes still on their way from the editor and a pattern looping.
	await button('Score').click()
	await songs()
	const edited = old.replace('pattern A', 'pattern B').replace('loop A', 'loop B').replace('tempo 96', 'tempo 102')
	await page.locator('.cm-content').fill(edited)
	await page.waitForFunction(async (t) => (await import('/src/ui/state.js')).jb.text() === t, edited)
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.loop('B'))
	const latest = edited.replace('tempo 102', 'tempo 103')
	await page.locator('.cm-content').fill(latest)
	await page.evaluate(() => {
		document.querySelector('#songs [data-name="Untitled"] .song').focus()
		document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
	})
	await kept.waitFor()
	const now = () =>
		page.evaluate(async () => {
			const { jb } = await import('/src/ui/state.js')
			return { text: jb.text(), editor: jb.score(), title: jb.song().title, only: jb.only() }
		})
	assert.deepEqual(await now(), { text: fresh, editor: fresh, title: 'Untitled', only: null })
	await page.waitForFunction(() => document.activeElement.matches('#songs [data-name="Untitled"] .song'))
	await page.keyboard.press('Control+z')
	await undo.waitFor({ state: 'detached' })
	assert.equal((await now()).text, latest)
	assert.equal((await now()).editor, latest)

	// From another song, which stays open.
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.pick('konvoi'))
	await page.waitForURL('**/song/konvoi')
	await clear()
	await kept.waitFor()
	assert.equal(new URL(page.url()).pathname, '/song/konvoi')
	assert.equal(await stored(), fresh)
	await undo.click()
	await reset.waitFor()
	assert.equal(await stored(), latest)
	await clear()
	await home.locator('.song').click()
	await page.locator('[data-track="1"][aria-pressed=true]').waitFor()

	// A new title at Home withdraws Undo, so it can't be lost to the old score.
	await songs()
	await undo.waitFor()
	await rename('Second start')
	await undo.waitFor({ state: 'detached' })
	await clear()
	await kept.waitFor()
	await untouched()

	// The fresh Home outlives a reload and is ready to use.
	await reload()
	assert.equal(await score(), fresh)
	await untouched()
	await rename('Garden song')
	await clear()
	await kept.waitFor()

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
		const row = phone.locator('#songs [data-name="Untitled"]')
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
		await phone.waitForURL(new URL('/', page.url()).href)
		await phone.locator('[data-track="1"]').waitFor()
		assert.equal(await name.inputValue(), 'Untitled 222')
		assert.equal(await row.locator('.drop').evaluate((el) => getComputedStyle(el).opacity), '1')
		await tapCross()
		await phone.getByText('Drawings and clips kept').waitFor()
		assert.equal(await name.inputValue(), 'Untitled')
		await phone.getByRole('button', { name: 'Undo', exact: true }).tap()
		await row.locator('.drop').waitFor()
		assert.equal(await name.inputValue(), 'Untitled 222')
	} finally {
		await context.close()
	}
})
console.log(path)
