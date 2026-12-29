// Steps draws one bar, Drums, Strum and Bass four. All turn pages on the song's sixteenths.
export const onGrid = (id) => id === 'steps' || id === 'drums' || id === 'strum' || id === 'bass'

// Both pages use Jam's gestures and the same controls;
// changing the song turns a page, never trims, stretches or replaces a drawing.
export function stepPages(create, ctx, count) {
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
		// Rings one step of the page that's showing, or none.
		mark(step) {
			four.mark(null)
			waltz.mark(null)
			if (step != null) page().mark(step)
		},
		preview: (k) => page().preview(k),
		step: (i, time, dur) => page().step(i, time, dur),
		frame(g, w, h, clock, shape) {
			const active = page()
			active.frame(g, w, h, active === waltz ? grid : clock, shape)
		},
		drawn: () => count(four.state) > 0 || count(waltz.state) > 0,
		// An older setup is the 4/4 page, even if it opens over a waltz.
		snapshot() {
			const state = waltz.state
			return count(state) ? { ...four.state, waltz: state } : four.state
		},
		// Neither Strum’s hit count nor Bass’s riff length identifies the page.
		setState: (state) => page().setState(state),
		restore(state) {
			four.setState(state)
			if (state?.waltz) waltz.setState(state.waltz)
			else waltz.clear() // Bass opens with a sample in Jam.
		},
	}
}
