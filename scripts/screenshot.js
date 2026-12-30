// node scripts/screenshot.js /play/steps/piano --click 'text=+1' --tap .3 .6
// Add --console after the path for warning/error counts at startup and during actions.
// Or import { screenshot } and pass an async Playwright callback for drags, keys, assertions, etc.
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { launch } from '../jam/scripts/lib/browser.js'
import { read } from '../src/ui/address.js'
import { slug } from '../src/ui/slug.js'

// The canvas is in the DOM before its player has even loaded. Both the roll and
// the surface resize their backing store and paint on animation frames.
async function painted(page) {
	await page.waitForFunction(() => {
		const canvases = [...document.querySelectorAll('#roll, #surface, #table > .machine')].filter((c) => c.clientWidth && c.clientHeight)
		return (
			canvases.length &&
			canvases.every((c) => {
				if (c.width !== c.clientWidth || c.height !== c.clientHeight) return false
				return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)
			})
		)
	})
	await page.evaluate(async () => {
		await document.fonts.ready
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
	})
}

async function open(page, url) {
	const response = await page.goto(url.href)
	// Use the original request (after HTTP redirects), not a fallback the router wrote later.
	const { pathname, search } = new URL(response.url())
	const { resume, pair, song, view, panel } = read(pathname, search, true)
	if (!pair && !/^\/(?:song\/[^/]+\/?|jukebox)?$/.test(pathname)) throw new Error(`Unknown Jukebox path ${pathname}`)
	await page.locator(resume ? '#surface:visible, .cm-content:visible' : view === 'surface' ? '#surface' : '.cm-content').waitFor()
	if (pair) {
		await page.locator(`[data-surface="${pair.surface}"][aria-pressed=true]`).waitFor({ state: 'attached' })
		await page.getByRole('button', { name: pair.sound, exact: true }).waitFor()
	}
	if (!resume) {
		await page.locator(`[data-name=${JSON.stringify(song)}] .song.on`).waitFor({ state: 'attached' })
	}
	if (await page.isVisible('#surface')) await page.locator('.faceplate [popovertarget="surface-picker"]').waitFor()
	await painted(page)
	const inspector = page.locator('#inspector:popover-open')
	if (panel) {
		if (view !== 'surface' || slug(await inspector.locator('[data-page]').getAttribute('data-page')) !== panel)
			throw new Error(`Inspector did not open on ${panel}`)
	} else if (await inspector.count()) throw new Error('Inspector opened without a requested panel')
}

// Only log catalogue slugs, never draft names, page text or the query string.
async function navigationAtFailure(page) {
	const files = await readdir(new URL('../music/', import.meta.url))
	const safe = (name) => (/^[a-z0-9-]+$/.test(name) && files.includes(`${name}.song`) ? name : '[other]')
	const { pathname, selected } = await page.evaluate(() => ({
		pathname: location.pathname,
		selected: [...document.querySelectorAll('#songs [data-name] .song.on')].map((row) => row.closest('[data-name]').dataset.name),
	}))
	const song = /^\/song\/([^/]+)\/?$/.exec(pathname)
	const route = song ? `/song/${safe(song[1])}` : pathname === '/' ? '/' : '[other]'
	console.error(`Navigation: route ${route}, selected ${selected.map(safe).join(', ') || '[none]'}`)
}

export async function screenshot(address = '/', act, { diagnostics = false } = {}) {
	const start = performance.now()
	let cacheDir, server, browser, page
	try {
		// A path gets a private dev server; a full loopback URL uses the one you named.
		if (address.startsWith('/')) {
			const { createServer } = await import('vite')
			cacheDir = await mkdtemp(join(tmpdir(), 'jukebox-vite-'))
			server = await createServer({
				cacheDir,
				logLevel: 'error',
				server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null },
			})
			await server.listen()
			address = `http://127.0.0.1:${server.httpServer.address().port}${address}`
		}
		const url = new URL(address)
		if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
			throw new Error('Use a local dev URL or path')
		browser = await launch()
		page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
		page.setDefaultTimeout(7500)
		const context = page.context()
		await context.routeWebSocket('**/*', (ws) => ws.close())
		await context.route('**/*', (route) => {
			const req = route.request()
			return new URL(req.url()).origin === url.origin && req.method() === 'GET' ? route.continue() : route.abort()
		})
		const errors = []
		page.on('pageerror', (error) => errors.push(error))
		// Count only: messages and source URLs may contain private drafts.
		let warnings = 0
		let consoleErrors = 0
		if (diagnostics)
			page.on('console', (message) => {
				if (message.type() === 'warning') warnings++
				if (message.type() === 'error') consoleErrors++
			})
		await open(page, url)
		if (diagnostics) console.error(`Startup: ${warnings} warnings, ${consoleErrors} errors`)
		warnings = consoleErrors = 0
		const opened = performance.now()
		if (act) {
			await act(page)
			// The second pixel read in painted() itself triggers a Chromium warning.
			if (diagnostics) console.error(`Actions: ${warnings} warnings, ${consoleErrors} errors`)
			await painted(page)
		}
		if (errors.length) throw errors[0]
		const ready = performance.now()
		const path = join(await mkdtemp(join(tmpdir(), 'jukebox-')), 'screen.png')
		await page.screenshot({ path })
		console.error(
			`Open ${Math.round(opened - start)}ms, interact ${Math.round(ready - opened)}ms, capture ${Math.round(performance.now() - ready)}ms`,
		)
		return path
	} catch (error) {
		if (page) await Promise.race([navigationAtFailure(page), delay(500, null, { ref: false })]).catch(() => {})
		throw error
	} finally {
		await browser?.close()
		await server?.close()
		if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
	}
}

if (import.meta.main) {
	const [address, ...actions] = process.argv.slice(2)
	const diagnostics = actions[0] === '--console'
	if (diagnostics) actions.shift()
	console.log(
		await screenshot(
			address,
			async (page) => {
				while (actions.length) {
					const action = actions.shift()
					if (action === '--click') await page.locator(actions.shift()).click()
					else if (action === '--select') await page.locator(actions.shift()).selectOption(actions.shift())
					else if (action === '--wait') await page.locator(actions.shift()).waitFor()
					else if (action === '--tap') {
						const surface = page.locator('#surface')
						const { width, height } = await surface.boundingBox()
						await surface.click({ position: { x: width * Number(actions.shift()), y: height * Number(actions.shift()) } })
					} else
						throw new Error(`Unknown action ${action}. Use --click selector, --select selector value, --wait selector or --tap x y (0–1)`)
				}
			},
			{ diagnostics },
		),
	)
}
