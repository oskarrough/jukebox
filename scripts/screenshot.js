// Opens a page for tests/*.browser.js in a private, muted browser with its own dev server, runs `act` with
// Playwright and returns a picture. To look at a page yourself, use agent-browser (AGENTS.md).
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { read } from '../src/ui/address.js'
import { slug } from '../src/ui/slug.js'

// Always muted from launch: the tests press Play.
export const launch = () => chromium.launch({ args: ['--mute-audio'] })

// The page says when it has drawn (src/ui/ready.js), then two frames show whatever was just done to it.
async function painted(page) {
	await page.locator('html[data-ready]').waitFor()
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

async function open(page, url) {
	const response = await page.goto(url.href)
	// Use the original request (after HTTP redirects), not a fallback the router wrote later.
	const { pathname, search } = new URL(response.url())
	if (/^\/about\/?$/.test(pathname)) {
		await page.locator('#about #table > .machine').waitFor()
		return painted(page)
	}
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

export async function screenshot(address, act) {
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
		await open(page, url)
		const opened = performance.now()
		if (act) {
			await act(page)
			await painted(page)
		}
		if (errors.length) throw errors[0]
		const ready = performance.now()
		const path = join(await mkdtemp(join(tmpdir(), 'jukebox-')), 'screen.png')
		await page.screenshot({ path, fullPage: !!(await page.locator('#about').count()) })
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
