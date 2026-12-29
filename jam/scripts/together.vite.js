// The jukebox's dev server as pnpm together starts it: the root's own config, on this machine only, on
// a port of its own that it gives up on if taken, with a dependency cache apart from the one the
// everyday server on 5173 is using.
import { fileURLToPath } from 'node:url'
import base from '../../vite.config.js'

export default {
	...base,
	root: fileURLToPath(new URL('../..', import.meta.url)),
	cacheDir: process.env.TOGETHER_CACHE,
	server: { host: '127.0.0.1', port: Number(process.env.TOGETHER_PORT), strictPort: true },
}
