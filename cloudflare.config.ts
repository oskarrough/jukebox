import { bindings, defineConfig, exports } from 'cf/config'

export default defineConfig({
	accountId: 'b29de5cf62555d67d57242aeddc91344',
	worker: {
		name: 'jukebox',
		compatibilityDate: '2026-10-10',
		entrypoint: 'src/loopjam/worker.js',
		// The build has one page; the app reads /song/…, /play/… and /room/… from the address itself.
		// Only /sync/ws and /sync/open invoke the Worker; every other request goes straight to static assets.
		assets: {
			notFoundHandling: 'single-page-application',
			runWorkerFirst: ['/sync/ws', '/sync/open'],
		},
		domains: ['jukebox.0sk.ar'],
		observability: {
			logs: { enabled: true, headSamplingRate: 1, invocationLogs: true, persist: true },
			traces: { enabled: true, headSamplingRate: 1, persist: true },
			issues: { enabled: true },
		},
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
