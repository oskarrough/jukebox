import { $ } from 'bun'
import config from '../cloudflare.config.ts'

// A Worker only sees its own build. Publish every hashed file to the shared bucket
// before any edge can serve the new HTML. Never delete chunks still used by old tabs.
async function archiveAssets(directory, local = false) {
	const bucket = ['--bucket-name', config.worker.env.ARCHIVE.name]
	if (local) bucket.push('--local')
	const files = [...new Bun.Glob('assets/**/*').scanSync(directory)]
	if (!files.length) throw new Error('No assets to publish. Run bun run build first.')
	// Listing one page saves re-uploading unchanged files. Keys beyond that page
	// simply get the same bytes again; correctness doesn't depend on the listing.
	const listed = await $`cf r2 objects list ${bucket} --per-page 1000`.quiet().json()
	const known = new Set(listed.map((object) => object.key))
	const keys = files.filter((key) => !known.has(key))
	console.log(`Archiving ${keys.length} of ${files.length} assets`)
	for (let i = 0; i < keys.length; i += 4) {
		await Promise.all(
			keys.slice(i, i + 4).map(async (key) => {
				const path = `${directory}/${key}`
				await $`cf r2 objects put ${key} ${bucket} --file ${path} --content-type ${Bun.file(path).type}`.quiet()
			}),
		)
	}
}

const args = process.argv.slice(2)
if (args[0] === '--archive-only') {
	if (!args[1] || args[1].startsWith('-') || args.slice(2).some((arg) => arg !== '--local')) {
		throw new Error('Expected --archive-only <client-directory> [--local]')
	}
	await archiveAssets(args[1], args.includes('--local'))
} else {
	if (args.some((arg) => arg !== '--dry-run' && arg !== '--force')) throw new Error('Expected --dry-run or --force')
	// Use the very same output for both steps, and stop if a single upload fails.
	await $`cf build`
	if (!args.includes('--dry-run')) await archiveAssets('.cloudflare/output/v1/workers/default/assets')
	await $`cf deploy --prebuilt ${args}`
}
