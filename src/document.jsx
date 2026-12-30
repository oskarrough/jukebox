// The page around the app: the head, and a body for App to render into.
export default function Document(props) {
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>Jukebox</title>
				<link
					rel="icon"
					href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23ff5a1f'/><circle cx='16' cy='16' r='7' fill='%23111'/></svg>"
				/>
			</head>
			<body>
				{import.meta.env.PROD && <script>{`(${watchEntry})()`}</script>}
				{props.children}
			</body>
		</html>
	)
}

// Inline so this runs even when Cloudflare serves the page and its script from different builds.
function watchEntry() {
	const entry = document.querySelector('script[type="module"][src]')
	const reload = () => location.reload()
	const button = document.createElement('button')
	function offer(text) {
		button.textContent = text + ' Reload now'
		button.style.cssText =
			'position:fixed;bottom:1rem;right:1rem;z-index:100;padding:.75rem;border-radius:var(--corners);background:var(--cream)'
		button.onclick = reload
		document.body.append(button)
	}
	entry.onerror = () => {
		const attempt = history.state?.retry ?? 0
		const delay = [2000, 6000, 15000, 35000][attempt]
		offer('A new version is on its way.')
		if (!delay) return
		history.replaceState({ ...history.state, retry: attempt + 1 }, '')
		setTimeout(reload, delay)
	}
	entry.onload = () => {
		if (history.state?.retry) history.replaceState({ ...history.state, retry: 0 }, '')
	}
	// Never interrupt someone playing to replace a lazy chunk.
	addEventListener('vite:preloadError', (event) => {
		event.preventDefault()
		offer('A new version is ready.')
	})
}
