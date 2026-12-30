import { defineWranglerConfig } from 'wrangler/experimental-config'

// `bun run build` fills dist/client; Wrangler bundles src/loopjam/worker.js beside it for `cf deploy` and local Worker tests.
export default defineWranglerConfig({
	assetsDirectory: 'dist/client',
})
