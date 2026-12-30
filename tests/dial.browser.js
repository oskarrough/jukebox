// node tests/dial.browser.js: the dial is the same tracks, drawings and clock as Surface. Private, muted browser.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

async function rings(page) {
	const { x, y, width, height } = await page.locator('#dial').boundingBox()
	const size = Math.min(width - 24, height - 48)
	const at = (angle, r) => [x + width / 2 + Math.cos(angle) * size * r, y + 24 + (height - 48) / 2 + Math.sin(angle) * size * r]
	return {
		// How far round (0 to 1 from twelve o'clock) and how high in the ring.
		on: (i, turn, up = 0.5) => at((turn - 0.25) * 2 * Math.PI, 0.16 + i * 0.065 + up * 0.0533),
		badge: (i, along = 0) => at(Math.PI * 0.75 - (i * Math.PI) / 2 + along, 0.505),
	}
}
const saved = (page, song) => page.evaluate((s) => JSON.parse(localStorage[`jukebox:surface:${s}`]), song)
const clock = (page) =>
	page.evaluate(async () => {
		const { jb } = await import('/src/ui/state.js')
		window.was ??= jb.transport()
		return { same: window.was === jb.transport(), live: jb.live() }
	})
const steps = (draft, i) => draft.tracks[i].drawings.steps.state

async function play(page) {
	const track = (i) => page.locator(`[data-track="${i}"]`)
	const held = (i) => page.locator(`[data-track="${i}"][aria-pressed=true]`).waitFor()
	const dial = page.locator('.dial-toggle button')
	return { track, held, dial }
}

console.log(
	await screenshot('/song/midnight-octet?view=surface', async (page) => {
		const { track, held, dial } = await play(page)
		await track(0).click()
		await page.keyboard.press('Escape')
		await page.locator('.play button').click()
		await page.waitForFunction(async () => (await import('/src/ui/state.js')).jb.live())
		await clock(page)

		await dial.click()
		await page.locator('#dial .machine').waitFor()
		let ring = await rings(page)

		// Another of your rings is taken by the press that draws on it.
		await page.mouse.click(...ring.on(1, 0.26, 0.7))
		await held(1)
		let draft = await saved(page, 'midnight-octet')
		assert.equal(steps(draft, 1).s.filter(Boolean).length, 1)
		// A quarter round is the top of the second bar, and Steps repeats every bar.
		assert.ok(steps(draft, 1).s[0])

		// Strum drawn across its ring is the track's own four bars.
		await page.mouse.move(...ring.on(0, 0.5, 0.05))
		await page.mouse.down()
		await page.mouse.move(...ring.on(0, 0.5, 0.95), { steps: 8 })
		await page.mouse.up()
		await held(0)
		draft = await saved(page, 'midnight-octet')
		assert.ok(draft.tracks[0].drawings.strum.state.hits.length >= 4)

		// Its badge opens Jam's sheet, a track key moves it, Escape closes it.
		await page.mouse.click(...ring.badge(0))
		await page.waitForTimeout(800)
		await track(1).click()
		await page.waitForTimeout(300)
		const box = await page.locator('#dial').boundingBox()
		await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4)
		assert.equal(steps(await saved(page, 'midnight-octet'), 1).s.filter(Boolean).length, 2)
		await page.keyboard.press('Escape')
		await page.waitForTimeout(800)

		// The mixer moves the track's own fader, and a tap on its dot mutes it.
		await page.mouse.click(...ring.badge(1, (-1.75 * 0.028 * 2.3) / 0.505))
		await page.waitForTimeout(400)
		const level = (await saved(page, 'midnight-octet')).tracks[1].level
		const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
		await page.mouse.move(cx, cy)
		await page.mouse.down()
		await page.mouse.move(cx, cy + 60, { steps: 4 })
		await page.mouse.up()
		assert.ok((await saved(page, 'midnight-octet')).tracks[1].level < level)
		await page.mouse.click(box.x + 10, box.y + 10)

		// An empty badge is a new track.
		await page.waitForTimeout(400)
		await page.mouse.click(...ring.badge(2))
		await held(2)
		await page.waitForTimeout(800)
		await page.keyboard.press('Escape')
		await page.waitForTimeout(800)
		// The faceplate can wrap for this track's controls, and the dial with it.
		ring = await rings(page)
		await page.mouse.click(...ring.on(2, 0.1, 0.2))
		assert.ok((await saved(page, 'midnight-octet')).tracks[2].drawings.drums.state.hits.some(Boolean))

		// Away and back, the music never stopped and the drawing is the one drawn.
		await dial.click()
		await page.locator('#surface').waitFor()
		assert.equal(await page.locator('#dial .machine').count(), 0)
		await page.getByRole('button', { name: 'Score', exact: true }).click()
		await page.getByRole('button', { name: 'Surface', exact: true }).click()
		await dial.click()
		await page.locator('#dial .machine').waitFor()
		assert.deepEqual(await clock(page), { same: true, live: true })
		await page.waitForTimeout(1500)
		if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-overview.png` })

		// The broom clears the ring you hold, and only that.
		ring = await rings(page)
		await page.mouse.click(...ring.badge(2, (1.75 * 0.028 * 2.3) / 0.505))
		draft = await saved(page, 'midnight-octet')
		assert.ok(!draft.tracks[2].drawings.drums.state.hits.some(Boolean))
		assert.equal(steps(draft, 1).s.filter(Boolean).length, 2)

		// A deleted track leaves its ring empty.
		page.once('dialog', (d) => d.accept())
		await page.getByRole('button', { name: 'Delete selected track' }).click()
		assert.equal(await page.locator('[data-track]').count(), 2)

		// In 3/4 the ring is four bars of three.
		await page.evaluate(async () => (await import('/src/ui/state.js')).jb.pick('nocturne-in-g-minor'))
		await page.waitForURL('**/nocturne-in-g-minor*')
		await page.locator('#dial .machine').waitFor()
		await page.waitForTimeout(500)
		ring = await rings(page)
		await page.mouse.click(...ring.on(1, 0.25 + 1.5 / 48, 0.5))
		await held(1)
		draft = await saved(page, 'nocturne-in-g-minor')
		assert.ok(steps(draft, 1).waltz.s[1])
		await page.mouse.click(...ring.badge(1))
		await page.waitForTimeout(1200)
	}),
)
