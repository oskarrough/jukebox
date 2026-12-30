// node tests/hand.browser.js — the hand over Strum's guitar, with mouse, wheel and touch, in a private muted browser.
import assert from 'node:assert/strict'
import { screenshot } from '../scripts/screenshot.js'

const path = await screenshot('/play/strum/guitar', async (page) => {
	// Listen in on what reaches the guitar and the wood.
	await page.evaluate(() => {
		window.heard = []
		const post = MessagePort.prototype.postMessage
		MessagePort.prototype.postMessage = function (data, ...rest) {
			if (data?.type === 'pluck') window.heard.push(data.stroke == null ? 'pluck' : ['picado', 'thumb', 'down', 'up'][data.stroke])
			if (data?.type === 'set' && data.string === 0 && data.controls[0] === 1) window.heard.push(data.controls[1] > 0.9 ? 'stop' : 'lift')
			return post.call(this, data, ...rest)
		}
		const start = AudioBufferSourceNode.prototype.start
		AudioBufferSourceNode.prototype.start = function (...args) {
			if (Math.abs(this.buffer.duration - 0.42) < 0.01) window.heard.push('knock')
			return start.apply(this, args)
		}
	})
	const heard = () => page.evaluate(() => window.heard.splice(0).filter((x, i, all) => x !== all[i - 1]))
	const count = () =>
		page.evaluate(() => {
			const all = Object.entries(localStorage).find(([k]) => k.startsWith('jukebox:surface:'))
			return all ? JSON.parse(all[1]).tracks[0].drawings.strum.state.hits.length : 0
		})
	const box = await page.locator('#surface').boundingBox()
	const at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
	const { mouse } = page
	const pause = (ms) => page.waitForTimeout(ms)

	// A plain swipe is still a plain strum, and is drawn.
	await mouse.move(...at(0.2, 0.02))
	await mouse.down()
	await mouse.move(...at(0.2, 0.85), { steps: 6 })
	await pause(200) // held still at the end: it rings on
	await mouse.up()
	assert.deepEqual(await heard(), ['pluck'])
	assert.equal(await count(), 6)

	// The wheel rolls the fingers off, and writes nothing.
	for (let i = 0; i < 4; i++) {
		await mouse.wheel(0, 100)
		await pause(50)
	}
	await mouse.wheel(0, -100)
	assert.deepEqual(await heard(), ['down', 'up'])

	// Holding still between two strings stops them. Sliding off is a strum.
	const between = 0.297
	await mouse.move(...at(0.4, between))
	await mouse.down()
	await pause(150)
	assert.deepEqual(await heard(), ['stop'])
	await mouse.move(...at(0.4, 0.8), { steps: 6 })
	assert.deepEqual(await heard(), ['lift', 'pluck'])
	await mouse.up()

	// The right button is the hand too; the left strums under it, and so does the wheel.
	await mouse.move(...at(0.6, between))
	await mouse.down({ button: 'right' })
	assert.deepEqual(await heard(), ['stop'])
	await mouse.wheel(0, 100)
	await mouse.down()
	await mouse.move(...at(0.6, 0.8), { steps: 6 })
	await mouse.up()
	assert.deepEqual(await heard(), ['down', 'pluck'])
	await mouse.up({ button: 'right' })
	assert.deepEqual(await heard(), ['lift'])

	// The wood: a knock, and a knock that turns into a strum.
	await mouse.move(...at(0.5, 0.96))
	await mouse.down()
	await mouse.up()
	assert.deepEqual(await heard(), ['knock'])
	await mouse.down()
	await mouse.move(...at(0.8, 0.05), { steps: 6 })
	await mouse.up()
	assert.deepEqual(await heard(), ['knock', 'pluck'])
	const drawn = await count()

	// On a touchscreen: two fingers stop the strings, also the one the first landed on, then fling off as nails. Nothing is drawn.
	const cdp = await page.context().newCDPSession(page)
	const touch = (type, ...points) =>
		cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x: at(x, y)[0], y: at(x, y)[1], id })) })
	await touch('touchStart', [0.3, 0.05])
	await touch('touchStart', [0.3, 0.05], [0.34, 0.03])
	assert.deepEqual(await heard(), ['pluck', 'stop'])
	await touch('touchMove', [0.3, 0.5], [0.34, 0.1])
	await touch('touchMove', [0.3, 0.86], [0.34, 0.5])
	await touch('touchMove', [0.3, 0.86], [0.34, 0.86])
	await touch('touchEnd')
	assert.deepEqual(await heard(), ['lift', 'down'])
	assert.equal(await count(), drawn)

	// For the picture: a roll under way, a fresh knock.
	await mouse.move(...at(0.3, 0.95))
	await mouse.down()
	await mouse.up()
	await mouse.move(...at(0.55, 0.4))
	for (let i = 0; i < 3; i++) {
		await mouse.wheel(0, 100)
		await pause(20)
	}
})
console.log(path)
