import { defineConfig } from 'cf/config'

export default defineConfig({
	accountId: 'b29de5cf62555d67d57242aeddc91344',
	worker: {
		name: 'jukebox',
		compatibilityDate: '2026-10-10',
		domains: ['jukebox.0sk.ar'],
	},
})
