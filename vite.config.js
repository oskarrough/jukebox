import { execSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import solid from '@solidjs/vite-plugin'

// The git commit the build came from, else the day it was built; sent along with feedback.
let version = new Date().toISOString().slice(0, 10)
try {
	version = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
		.toString()
		.trim()
} catch {
	// No git in this build: the date will do.
}

// While composing: the page's ⌘S writes the song straight into music/.
// POST /__save?name=konvoi with the song's text. POST /__delete?name=konvoi
// removes the file. Dev server only.
const songName = (req) => {
	const name = new URL(req.url, 'http://x').searchParams.get('name') ?? ''
	return req.method === 'POST' && /^[a-z0-9][a-z0-9-]*$/.test(name) ? name : null
}
const saveSongs = {
	name: 'jukebox-save',
	// A song deleted or made again would reload the page, as nothing imports it
	// by name; the list of songs changed instead, which the page takes without
	// a reload.
	hotUpdate({ type, file }) {
		if (type === 'update' || !file.endsWith('.song')) return
		return [...(this.environment.moduleGraph.getModulesByFile(fileURLToPath(new URL('./src/songs.js', import.meta.url))) ?? [])]
	},
	configureServer(server) {
		// Only the bare root opens the roadmap. Song links still go straight to the score.
		server.middlewares.use(async (req, res, next) => {
			if (!['GET', 'HEAD'].includes(req.method)) return next()
			const { pathname, search, searchParams } = new URL(req.url, 'http://x')
			if (/^\/jukebox\/?$/.test(pathname)) {
				res.writeHead(302, { Location: `/${search || '?editor'}` })
				return res.end()
			}
			// Jam's local transport connects tabs without a relay. New rooms use /j/<name>.
			const jam = /^\/(jam\/?|j\/[\w-]+\/?)$/.test(pathname)
			if (jam && !searchParams.has('ws')) {
				searchParams.set('ws', 'off')
				res.writeHead(302, { Location: `${pathname}?${searchParams}` })
				return res.end()
			}
			let path = pathname
			if (jam) path = '/jam/index.html'
			else if (search) return next()
			else if (pathname === '/') path = '/tools/play.html'
			else if (/^\/tools\/?$/.test(pathname)) path = '/tools/index.html'
			else if (!/^\/tools\/[\w-]+\.html$/.test(pathname)) return next()
			let page
			try {
				page = readFileSync(new URL(`.${path}`, import.meta.url), 'utf8')
			} catch {
				return next()
			}
			if (jam) page = page.replace('<head>', '<head><base href="/jam/">').replaceAll('href="/icons/', 'href="/jam/icons/')
			else page = await server.transformIndexHtml(path, page)
			res.setHeader('Content-Type', 'text/html; charset=utf-8')
			res.end(req.method === 'HEAD' ? undefined : page)
		})
		server.middlewares.use('/__delete', (req, res) => {
			const name = songName(req)
			if (!name) {
				res.statusCode = 400
				return res.end()
			}
			rmSync(new URL(`./music/${name}.song`, import.meta.url), { force: true })
			res.end('ok')
		})
		server.middlewares.use('/__save', (req, res) => {
			const name = songName(req)
			if (!name) {
				res.statusCode = 400
				return res.end()
			}
			let body = ''
			req.on('data', (chunk) => (body += chunk))
			req.on('end', () => {
				writeFileSync(new URL(`./music/${name}.song`, import.meta.url), body.endsWith('\n') ? body : `${body}\n`)
				res.end('ok')
			})
		})
	},
}

// Solid's start mode: no index.html or entry file. It renders src/App.jsx
// inside src/Document.jsx, and `vite build` writes a static site to dist/client.
export default {
	plugins: [solid({ start: true, diagnostics: true }), saveSongs],
	define: { __JUKEBOX_VERSION__: JSON.stringify(version) },
	server: { host: true, allowedHosts: ['.ts.net'] },
	build: { target: 'esnext' },
}
