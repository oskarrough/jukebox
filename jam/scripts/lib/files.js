// Where Jam's files are on disk. All are in jam/, except the look they share (theme.css) and the jukebox's synth with what it imports: Jam asks for
// those at /src/ (see src/instruments/lib/sounds.js) and they come from the repo's own src/, never a kept copy.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const JUKEBOX = join(ROOT, '../src')

// the relative paths a module imports or resolves beside import.meta.url
export const importsOf = (code) => [
	...[...code.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)].map((m) => m[1]),
	...[...code.matchAll(/new URL\(\s*'(\.[^']+)'\s*,\s*import\.meta\.url\s*\)/g)].map((m) => m[1]),
]
const names = new Set(['synth.js', 'theme.css', 'room-protocol.js'])
for (const name of names) {
	if (!/\.(?:m?js|css)$/.test(name)) continue
	for (const path of importsOf(readFileSync(join(JUKEBOX, name), 'utf8'))) names.add(path.slice(2))
}

// '/src/synth.js' -> its file in the jukebox
export const shared = new Map([...names].map((name) => [`/src/${name}`, join(JUKEBOX, name)]))
for (const path of shared.keys())
	if (existsSync(join(ROOT, path)))
		throw new Error(`jam${path} hides the jukebox's file of that name: rename it`)

export const fileOf = (path) => shared.get(path) ?? join(ROOT, path)
