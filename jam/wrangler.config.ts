import { defineWranglerConfig } from 'wrangler/experimental-config'

// The build fills dist/ afresh each time, but Wrangler wants the folder to exist first: `pnpm run deploy` makes it.
export default defineWranglerConfig({
	build: { command: 'node scripts/stage.js' },
	assetsDirectory: 'dist',
})
