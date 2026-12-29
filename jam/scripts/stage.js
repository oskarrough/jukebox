// The site as deployed, in dist/: what the page loads, plus the jukebox's sounds. The Cloudflare build runs this.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, importsOf, shared } from './lib/files.js'

const dist = join(ROOT, 'dist')
rmSync(dist, { recursive: true, force: true })
for (const path of [
	'index.html',
	'icons',
	'lab',
	'src',
	'sync/index.html',
	'sync/sync.js',
	'sync/room.js',
])
	cpSync(join(ROOT, path), join(dist, path), { recursive: true })
for (const [path, file] of shared) cpSync(file, join(dist, path))

// A file missing from the list above would only show as a dead page, so follow every import as a browser would.
for (const file of readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.js')))
	for (const path of importsOf(readFileSync(join(dist, file), 'utf8'))) {
		const { pathname } = new URL(path, `http://x/${file}`)
		if (!existsSync(join(dist, pathname)))
			throw new Error(`${file} imports ${pathname}, which isn't deployed`)
	}
