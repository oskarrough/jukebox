import { defineConfig } from 'oxlint'
import solidV2 from 'eslint-plugin-solid/configs/v2'

export default defineConfig({
	jsPlugins: ['eslint-plugin-solid'],
	ignorePatterns: ['dist', 'jam'],
	settings: solidV2.settings,
	rules: solidV2.rules,
	globals: {
		__JUKEBOX_VERSION__: 'readonly',
	},
})
