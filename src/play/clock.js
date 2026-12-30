// The song's audio time and the drawing grid (drawingTime in backings.js).
// Pages ask for ticks on a timer, not a paint frame: hidden tabs stop painting.
export const POLL_MS = 25
const AHEAD = 0.06

export function createClock(audio, grid, stoppedAt = () => 0) {
	let transport = null
	let next = 0
	const clock = {
		...grid,
		startTime: 0,
		get playing() {
			return !!transport
		},
		now: () => audio.currentTime,
		elapsed: () => Math.max(0, transport ? clock.now() - clock.startTime : stoppedAt()),
		pos: () => (clock.turns(clock.elapsed()) % 1) * clock.steps,

		// Only a change of place breaks a take. An edit hands off at the same
		// start, and a room can nudge the same transport between notes.
		sync(player) {
			const was = transport
			transport = player
			if (!player) return !!was
			const moved = !was || (player !== was && Math.abs(player.start - clock.startTime) >= 1e-4)
			clock.startTime = player.start
			if (moved) next = Math.max(0, Math.ceil(clock.tickAt(clock.now() - player.start) - 1e-6))
			return moved
		},
		// Keep the clock in every surface's hand. A new grid invalidates the
		// lookahead, but an edit to the notes alone mustn't replay it.
		retime(grid) {
			const changed = grid.page !== clock.page || grid.tickDur !== clock.tickDur || grid.map?.key !== clock.map?.key
			Object.assign(clock, grid)
			if (changed) next = 0
			return changed
		},
		// Count through the loop seam. After a stall, resume at the current
		// tick rather than playing a backlog or missing the downbeat.
		*due(now = clock.now()) {
			if (!transport) return
			next = Math.max(next, Math.floor(clock.tickAt(now - clock.startTime) + 1e-9))
			while (clock.startTime + clock.tickTime(next) < now + AHEAD) yield next++
		},
		// A changed sound can reread its unsounded ticks without moving anyone else.
		*queued() {
			if (!transport) return
			const from = Math.max(0, Math.ceil(clock.tickAt(clock.now() - clock.startTime)))
			for (let i = from; i < next; i++) yield i
		},
	}
	return clock
}
