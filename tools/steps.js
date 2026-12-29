// Steps draws one bar, Drums and Strum four. All turn pages on the song's sixteenths.
export const onGrid = (id) => id === 'steps' || id === 'drums' || id === 'strum'

// Both pages use Jam's gestures and the same controls;
// changing the song turns a page, never trims, stretches or replaces a drawing.
export function stepPages(create, ctx, id) {
	const cells = id === 'steps' ? 's' : 'hits'
	const { clock } = ctx
	const four = create(ctx)
	// Use the score grid for both the absolute step (including fog rolls) and the glow.
	const grid = {
		// Jam sizes Drums when it opens, even if the song then playing is in four.
		steps: 4 * 12,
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
	const waltz = create({ ...ctx, clock: grid, barSteps: 12, stepSlots: true })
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
		drawn: () => four.state[cells].some(Boolean) || waltz.state[cells].some(Boolean),
		// An older setup is the 4/4 page, even if it opens over a waltz.
		snapshot() {
			return waltz.state[cells].some(Boolean) ? { ...four.state, waltz: waltz.state } : four.state
		},
		// Strum is sparse: the number of hits says nothing about the meter.
		setState: (state) => page().setState(state),
		restore(state) {
			four.setState(state)
			if (state?.waltz) waltz.setState(state.waltz)
		},
	}
}
