// The dev server's https address for other devices, or localhost if Tailscale isn't serving it.
// On a plain http address, browsers switch off the low-latency audio our ringing drums and Strum need.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// `config` is what `tailscale serve status --json` prints.
export function servedAt(config) {
	const site = Object.entries(config.Web ?? {}).find(([, { Handlers }]) =>
		/^https?:\/\/(localhost|127\.0\.0\.1):5173\/?$/.test(Handlers?.['/']?.Proxy ?? ''),
	)
	return site ? `https://${site[0].replace(/:443$/, '')}` : null
}

export function address() {
	if (process.env.JUKEBOX_URL) return process.env.JUKEBOX_URL
	try {
		const options = { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
		const served = servedAt(JSON.parse(execFileSync('tailscale', ['serve', 'status', '--json'], options)))
		if (served) return served
	} catch {}
	return 'http://localhost:5173'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(address())
