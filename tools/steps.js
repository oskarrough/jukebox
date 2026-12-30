// Steps draws one bar, Drums, Strum and Bass four. All use the score's own steps.
export const onGrid = (id) => id === 'steps' || id === 'drums' || id === 'strum' || id === 'bass'

// The original 4 × 4 page lives at the top level of a drawing. Keep the saved waltz name,
// too: a bar of twelve might be three beats in four parts or four beats in triplets.
export const pages = [
	{ name: 'waltz', beats: 3, steps: 4 },
	{ name: '3x2', beats: 3, steps: 2 },
	{ name: '4x2', beats: 4, steps: 2 },
	{ name: '4x3', beats: 4, steps: 3 },
	{ name: '5x2', beats: 5, steps: 2 },
]
export const pageFor = (beats, steps) => pages.find((p) => p.beats === beats && p.steps === steps)

// Open extra pages only when played or restored. Share controls, never resize a drawing.
export function stepPages(create, ctx, count) {
	const { clock } = ctx
	const four = create(ctx)
	const extra = new Map()
	function open(page) {
		if (extra.has(page)) return extra.get(page)
		const barSteps = page.beats * page.steps
		// Drums sizes its sheet on creation, even when another page is showing.
		const grid = {
			steps: 4 * barSteps,
			get stepAt() {
				return clock.map && ((time) => clock.map.step(time - clock.startTime))
			},
			get timeAt() {
				return clock.map && ((step) => clock.startTime + clock.map.time(step))
			},
			get abs() {
				return clock.map && (() => clock.map.step(clock.elapsed()))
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
		const surface = create({ ...ctx, clock: grid, barSteps, beatSteps: page.steps, stepSlots: true })
		surface.clear() // Bass starts with a sample in Jam.
		surface.ink = four.ink
		extra.set(page, { surface, grid })
		return extra.get(page)
	}
	const active = () => (clock.page ? open(clock.page).surface : four)
	return {
		get state() {
			return active().state
		},
		get ink() {
			return active().ink
		},
		set ink(ink) {
			four.ink = ink
			for (const { surface } of extra.values()) surface.ink = ink
		},
		pointer: (e) => active().pointer(e),
		strike: (...hit) => active().strike(...hit),
		clear: () => active().clear(),
		mark(step) {
			four.mark(null)
			for (const { surface } of extra.values()) surface.mark(null)
			if (step != null) active().mark(step)
		},
		preview: (k) => active().preview(k),
		step: (i, time, dur) => active().step(i, time, dur),
		frame(g, w, h, clock, shape) {
			active().frame(g, w, h, clock.page ? open(clock.page).grid : clock, shape)
		},
		drawn: () => count(four.state) > 0 || [...extra.values()].some(({ surface }) => count(surface.state) > 0),
		snapshot() {
			const state = { ...four.state }
			for (const [page, { surface }] of extra) if (count(surface.state)) state[page.name] = surface.state
			return state
		},
		setState: (state) => active().setState(state),
		restore(state) {
			four.setState(state)
			extra.clear()
			for (const page of pages) if (state[page.name]) open(page).surface.setState(state[page.name])
		},
	}
}
