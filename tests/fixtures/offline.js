// Render in node, running code at moments along the way: run(ctx, at) sets things up, and at(time, fn) calls fn as that
// moment is rendered. Gives run's result and the left channel.
// node-web-audio-api registers a suspend in the background, so a busy machine can render past it first. It says so when
// it does, and then the whole thing is rendered again.
export async function renderAt(make, run) {
	for (let tries = 0; tries < 20; tries++) {
		const ctx = make()
		const moments = []
		const at = (time, fn) => {
			const moment = ctx.suspend(time).then(
				() => (fn(), ctx.resume()),
				(error) => {
					if (error.name !== 'InvalidStateError') throw error
					return 'late'
				},
			)
			moment.catch(() => {}) // thrown below, once rendered
			moments.push(moment)
		}
		const got = await run(ctx, at)
		if (moments.length) await new Promise((done) => setTimeout(done, 5))
		const buffer = await ctx.startRendering()
		if ((await Promise.all(moments)).includes('late')) continue
		const wave = buffer.getChannelData(0).slice() // a copy: the library frees its own while it is read
		if (!wave.every(Number.isFinite)) throw new Error('non-finite sample')
		return { got, wave }
	}
	throw new Error('every render ran past a moment before it was registered')
}
