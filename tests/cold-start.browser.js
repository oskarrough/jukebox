// From a fresh, isolated --mute-audio dev browser on /?song=nocturne-in-g-minor or
// /?song=midnight-octet, still on Score: await (await import('/tests/cold-start.browser.js')).smoke()
// Exercise the real Play button with a silent, offline clock. No device or speaker is opened.
import { jb } from '../src/ui/state.js'
import { yours } from '../src/track/take.js'

export async function smoke() {
	const id = jb.song().beats === 3 ? 'steps' : 'drums'
	const rate = 48000
	const ctx = new OfflineAudioContext(1, 0.15 * rate, rate)
	ctx.resume = () => Promise.resolve()
	const real = window.AudioContext
	try {
		window.AudioContext = function () {
			return ctx
		}
		if (jb.audio().context !== ctx) throw Error('Open a fresh Score page first')
	} finally {
		window.AudioContext = real
	}
	jb.setBacking(false)
	jb.setView('surface')
	const frame = () => new Promise(requestAnimationFrame)
	const picker = () => document.querySelector(`[data-surface="${id}"]`)
	for (let i = 0; !picker() && i < 120; i++) await frame()
	picker().click()
	await frame()
	document.querySelector('#example').click()
	// No timer or paint between pressing Play and advancing the audio clock 95 ms.
	// The downbeat must be scheduled already; the first late tick must not repeat it.
	let now = 0
	Object.defineProperty(ctx, 'currentTime', { get: () => now })
	document.querySelector('#play').click()
	now = 0.095
	await new Promise((resolve) => setTimeout(resolve, 50))
	await frame()
	const events = yours.take?.events
	if (events?.length !== 1 || events[0].t !== 0 || events[0].source.surface !== id) throw Error('Missing or doubled first hit')
	const data = (await ctx.startRendering()).getChannelData(0)
	const onset = data.findIndex((v) => Math.abs(v) > 0.0001) / rate
	if (onset < 0.05 || onset >= 0.095) throw Error(`Downbeat missing or late at ${onset} s`)
	return { id, onset, hits: events.length }
}

// Fresh Score page as above. Stop before the worker can post a result.
export async function stopWhileWarming() {
	jb.setVolume(0)
	const button = document.querySelector('#play')
	button.click()
	if (jb.transport()) throw Error('Expected a cold song')
	button.click()
	await new Promise((resolve) => setTimeout(resolve, 500))
	if (jb.live() || jb.transport()) throw Error('Stop let a late first chord start the song')
}
