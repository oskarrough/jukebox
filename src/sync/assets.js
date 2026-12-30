// Cloudflare serves files in this version before invoking the Worker. Only misses reach here.
export async function missingAsset(req, env, url) {
	const notFound = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
	if (req.method !== 'GET' && req.method !== 'HEAD') return notFound()
	const { pathname } = url
	if (!pathname.startsWith('/assets/')) {
		// Only page addresses get the shell, never a missing script or a relay request.
		if (pathname.includes('.') || pathname.startsWith('/sync/') || req.headers.get('sec-fetch-dest') === 'script') return notFound()
		return env.ASSETS.fetch(new Request(new URL('/', url), req))
	}

	// R2 reads are strongly consistent even while edges disagree about the current version.
	const key = pathname.slice(1)
	const file = req.method === 'HEAD' ? await env.ARCHIVE.head(key) : await env.ARCHIVE.get(key)
	if (!file) return notFound()
	const headers = new Headers({ 'cache-control': 'public, max-age=31536000, immutable' })
	file.writeHttpMetadata(headers)
	return new Response(file.body, { headers })
}
