import { expect, test } from 'bun:test'
import config from '../cloudflare.config.ts'
import { missingAsset } from '../src/sync/assets.js'

// Model an edge whose own manifest has neither the previous nor the next release.
const archive = new Map([
	['assets/editor-old.js', 'text/javascript'],
	['assets/entry-next.js', 'text/javascript'],
	['assets/dsp-old.wasm', 'application/wasm'],
])
const env = {
	ASSETS: { fetch: (req) => new Response(new URL(req.url).pathname, { headers: { 'content-type': 'text/html' } }) },
	ARCHIVE: {
		head(key) {
			return archive.has(key) ? { writeHttpMetadata: (headers) => headers.set('content-type', archive.get(key)) } : null
		},
		get(key) {
			return archive.has(key) ? { ...this.head(key), body: key } : null
		},
	},
}

function request(path, init) {
	const url = new URL(path, 'https://jukebox.example')
	return missingAsset(new Request(url, init), env, url)
}

test('an old tab and a page from a newer edge can both load their own assets', async () => {
	for (const [key, type] of archive) {
		const res = await request(`/${key}?v=1`)
		expect(res.headers.get('content-type')).toBe(type)
		expect(res.headers.get('cache-control')).toContain('immutable')
		expect(await res.text()).toBe(key)
		const head = await request(`/${key}`, { method: 'HEAD' })
		expect(head.headers.get('content-type')).toBe(type)
		expect(head.body).toBeNull()
	}
})

test('only pages fall back to the shell, never missing scripts', async () => {
	expect(config.worker.assets?.notFoundHandling ?? 'none').toBe('none')
	for (const path of ['/song/subsidence', '/about', '/room/abc', '/play/contour/flute', '/jukebox?view=score']) {
		expect(await (await request(path)).text()).toBe('/')
	}
	for (const path of ['/assets/missing.js', '/assets/missing', '/song/gone.js', '/sync/ws']) {
		const res = await request(path, { headers: { 'sec-fetch-mode': 'navigate' } })
		expect(res.status).toBe(404)
		expect(res.headers.get('content-type')).not.toBe('text/html')
		expect(res.headers.get('cache-control')).toBe('no-store')
	}
	expect((await request('/missing', { headers: { 'sec-fetch-dest': 'script' } })).status).toBe(404)
})
