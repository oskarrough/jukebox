import { bindings, defineConfig, exports } from 'cf/config'

export default defineConfig({
	accountId: 'b29de5cf62555d67d57242aeddc91344',
	worker: {
		name: 'jukebox',
		compatibilityDate: '2026-10-10',
		entrypoint: 'src/sync/worker.js',
		domains: ['jukebox.0sk.ar'],
		env: {
			ROOMS: bindings.durableObject({
				worker: 'jukebox',
				exportName: 'JukeboxRoom',
			}),
			// Keep asset-first routing: missing files must reach the Worker, not index.html.
			ASSETS: bindings.assets(),
			ARCHIVE: bindings.r2({ name: 'jukebox-assets' }),
		},
		exports: {
			JukeboxRoom: exports.durableObject({
				storage: 'sqlite',
			}),
		},
	},
})
