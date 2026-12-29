// Steps keeps one bar per meter. Both pages use Jam's gestures and the same controls;
// changing the song turns a page, never trims, stretches or replaces a drawing.
export function stepPages(create, ctx) {
	const { clock } = ctx
	const four = create(ctx)
	// Use the score grid for both the absolute step (including fog rolls) and the glow.
	const grid = {
		get steps() {
			return clock.gridSteps
		},
		get stepDur() {
			return clock.gridDur
		},
		get startTime() {
			return clock.startTime
		},
		get playing() {
			return clock.playing
		},
		now: () => clock.now(),
		pos: () => (clock.pos() * grid.steps) / clock.steps,
	}
	const waltz = create({ ...ctx, clock: grid, barSteps: 12 })
	const page = () => (clock.beats === 3 ? waltz : four)
	return {
		get state() {
			return page().state
		},
		get ink() {
			return page().ink
		},
		set ink(ink) {
			four.ink = waltz.ink = ink
		},
		pointer: (e) => page().pointer(e),
		clear: () => page().clear(),
		step: (i, time, dur) => page().step(i, time, dur),
		frame(g, w, h, clock, shape) {
			const active = page()
			active.frame(g, w, h, active === waltz ? grid : clock, shape)
		},
		drawn: () => four.state.s.some(Boolean) || waltz.state.s.some(Boolean),
		// An older setup is the 4/4 page, even if it opens over a waltz.
		snapshot() {
			return waltz.state.s.some(Boolean) ? { ...four.state, waltz: waltz.state } : four.state
		},
		setState(state) {
			if (state?.s?.length === 12) return waltz.setState(state)
			four.setState(state)
			if (state?.waltz) waltz.setState(state.waltz)
		},
	}
}
