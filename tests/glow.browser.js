// node tests/glow.browser.js — a private, muted browser. Each voice's name in the score glows as loud as
// the voice is, through edits, scrolling, Stop and another song, without restyling the rest of the page.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

await screenshot('/song/intermittent', async (page) => {
	// Watches `frames` frames: chips whose glow isn't their voice's level, and how many glowed at all.
	const watch = (frames) =>
		page.evaluate(async (frames) => {
			const { jb } = await import('/src/ui/state.js')
			const seen = { wrong: 0, lit: 0, chips: 0 }
			for (let f = 0; f < frames; f++) {
				await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
				const levels = jb.levels()
				const names = jb.song().voices.map((v) => v.name)
				for (const chip of document.querySelectorAll('.cm-content .chip')) {
					const level = (levels[names.indexOf(chip.dataset.voice)] ?? 0).toFixed(2)
					const style = getComputedStyle(chip)
					const a = Number(style.getPropertyValue('--a') || 0)
					const bright = Number(style.filter.match(/[\d.]+/)[0])
					seen.chips++
					if (a > 0) seen.lit++
					if (a !== Number(level) || Math.abs(bright - (1 + a * 0.12)) > 0.001) seen.wrong++
				}
			}
			return seen
		}, frames)
	const glows = async (when) => {
		const seen = await watch(150)
		assert.ok(seen.lit > 0, `${when}: nothing glowed`)
		assert.equal(seen.wrong, 0, `${when}: ${seen.wrong} of ${seen.chips} glows wrong`)
	}
	const play = page.locator('#play')
	await play.click()
	await page.waitForFunction(async () => (await import('/src/ui/state.js')).jb.levels().some(Boolean))

	const cdp = await page.context().browser().newBrowserCDPSession()
	const events = []
	cdp.on('Tracing.dataCollected', (d) => events.push(...d.value))
	await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } })
	await page.waitForTimeout(8000)
	const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
	await cdp.send('Tracing.end')
	await done
	const styles = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X')
	const whole = styles.filter((e) => e.args.elementCount > 1000).length
	const ms = Math.round(styles.reduce((sum, e) => sum + e.dur, 0) / 1000)
	const most = Math.max(...styles.map((e) => e.args.elementCount))
	console.log(`8 s of Intermittent: ${whole} page-wide restyles, ${ms} ms of style work, at most ${most} elements at once`)

	await glows('playing')
	await page.evaluate(async () => {
		const { jb } = await import('/src/ui/state.js')
		const { ln } = jb.sections().all[0]
		jb.reveal(ln)
	})
	await page.keyboard.press('Home')
	await page.keyboard.type('# a line of my own\n')
	await glows('after an edit')
	await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = el.scrollHeight))
	await page.waitForTimeout(100)
	await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = el.scrollHeight / 3))
	await glows('after scrolling')
	await play.click()
	const fading = await watch(90)
	assert.equal(fading.wrong, 0, 'fading after Stop')
	assert.equal((await watch(3)).lit, 0, 'still glowing after Stop')
	await page.evaluate(async () => (await import('/src/ui/state.js')).jb.pick('konvoi'))
	await page.locator('[data-name="konvoi"] .song.on').waitFor({ state: 'attached' })
	if (!(await page.evaluate(async () => (await import('/src/ui/state.js')).jb.live()))) await play.click()
	await glows('another song')
	if (!process.env.BASELINE) assert.equal(whole, 0, 'the glow restyled the whole page')
})
