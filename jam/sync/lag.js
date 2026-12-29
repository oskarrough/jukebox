// Simulate one direction of one WebSocket. A short delay behind a long one can catch
// up, never overtake: the room numbers edits in the order they arrive.
export function inOrder(later) {
	const queue = []
	return (deliver) => {
		const entry = { deliver, ready: false }
		queue.push(entry)
		later(() => {
			entry.ready = true
			while (queue[0]?.ready) queue.shift().deliver()
		})
	}
}
