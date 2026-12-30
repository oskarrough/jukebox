// node tests/demo-steps.browser.js — only this private, muted browser writes drawings.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/song/marimba?view=surface', async (page) => {
	async function hear(sound, steps, cell) {
		await page.getByRole('button', { name: sound, exact: true }).waitFor()
		assert.equal(await page.locator('#quiet').innerText(), '')
		const surface = page.locator('#surface')
		assert.match(await surface.getAttribute('aria-label'), /^Steps/)
		const { width, height } = await surface.boundingBox()
		await surface.click({ position: { x: width * ((cell + 0.5) / steps), y: height * 0.5 } })
		// With the backing down we can measure just the tap on the next pass.
		await page.evaluate(async () => (await import('/src/ui/state.js')).jb.setBacking(false))
		await page.click('#play')
		await page
			.locator(`#notes [aria-description="Step ${cell + 1} · ${sound}"]`)
			.first()
			.waitFor()
		await page.waitForFunction(async () => {
			const { meter } = (await import('/src/ui/state.js')).jb.audio()
			const samples = new Float32Array(meter.fftSize)
			meter.getFloatTimeDomainData(samples)
			return samples.some((x) => Math.abs(x) > 0.001)
		})
		await page.click('#play')
		return page.evaluate(async () => (await import('/src/track/take.js')).yours.take.events[0].t)
	}
	assert.ok(Math.abs((await hear('marimba', 10, 6)) - (3 * 60) / 152) < 1e-6)
	await page.reload()
	await page.locator('[data-track][aria-pressed=true]').waitFor()
	assert.equal(await page.locator('#example').evaluate((button) => button.hidden), true)
	await page.goto(new URL('/song/akick?view=surface', page.url()).href)
	assert.ok(Math.abs((await hear('akick', 12, 5)) - (5 * 60) / 106 / 3) < 1e-6)
})
