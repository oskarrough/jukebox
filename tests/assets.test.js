import { expect, test } from 'bun:test'
import config from '../cloudflare.config.ts'
import { missingAsset } from '../src/sync/assets.js'

test('only pages fall back to the shell, never missing scripts', async () => {
	expect(config.worker.assets?.notFoundHandling ?? 'none').toBe('none')
	const env = { ASSETS: { fetch: (req) => new URL(req.url).pathname } }
	function request(path, headers) {
		const url = new URL(path, 'https://jukebox.example')
		return missingAsset(new Request(url, { headers }), env, url)
	}
	for (const path of ['/song/subsidence', '/about', '/room/abc', '/play/contour/flute', '/jukebox?view=score'])
		expect(request(path)).toBe('/')
	for (const path of ['/assets/missing.js', '/assets/missing', '/song/gone.js', '/sync/ws']) {
		const res = request(path, { 'sec-fetch-mode': 'navigate' })
		expect(res.status).toBe(404)
		expect(res.headers.get('cache-control')).toBe('no-store')
	}
	expect(request('/missing', { 'sec-fetch-dest': 'script' }).status).toBe(404)
})
