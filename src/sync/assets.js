// Cloudflare serves matching assets first. Only page addresses get the shell on a miss.
export function missingAsset(req, env, { pathname, origin }) {
	const page = !pathname.includes('.') && !/^\/(assets|sync)\//.test(pathname) && req.headers.get('sec-fetch-dest') !== 'script'
	if (page && (req.method === 'GET' || req.method === 'HEAD')) return env.ASSETS.fetch(new Request(origin, req))
	return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
}
