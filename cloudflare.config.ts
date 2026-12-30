import { bindings, defineConfig, exports } from 'cf/config'

export default defineConfig({
	accountId: 'b29de5cf62555d67d57242aeddc91344',
	worker: {
		name: 'jukebox',
		compatibilityDate: '2026-10-10',
		entrypoint: 'src/sync/worker.js',
		// The build has one page; the app reads /song/…, /play/… and /room/… from the address itself.
		// Only /sync/relay and /sync/ws invoke the Worker; every other request goes straight to static assets.
		assets: {
			notFoundHandling: 'single-page-application',
			runWorkerFirst: ['/sync/relay', '/sync/ws'],
		},
		domains: ['jukebox.0sk.ar'],
		env: {
			ROOMS: bindings.durableObject({
				worker: 'jukebox',
				exportName: 'JukeboxRoom',
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			JukeboxRoom: exports.durableObject({
				storage: 'sqlite',
			}),
		},
	},
})
