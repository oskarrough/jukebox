// Ask a robot to an empty seat and hand it what you've drawn, or send one away (src/play/robot.js).
import { For, Show } from 'solid-js'
import { registry } from '../surfaces/index.js'
import { RobotIcon } from './icons.jsx'

export function Robots(props) {
	const state = () => props.hands.robots()
	const name = (seat) => `${props.loopjam ? 'Seat' : 'Track'} ${seat.i + 1}`
	const what = (seat) => {
		if (seat.who) return seat.who
		if (seat.robot) return `robot on ${registry.get(seat.surface).name}`
		return seat.free ? 'empty' : 'has a drawing'
	}
	function hand(e, i) {
		if (props.hands.askRobot(i)) e.currentTarget.closest('[popover]').hidePopover()
	}
	return (
		<>
			<span class="k">
				<button type="button" popovertarget="robots" aria-label="Robots" aria-description="Hand your motif to a robot, or send one away.">
					<RobotIcon />
				</button>
			</span>
			<div id="robots" class="pop picker" popover>
				<p>
					{state().canHand
						? 'Hand a robot what you’ve drawn. It plays it back, changes it a little and leaves you room.'
						: 'Draw some notes first, then hand them to a robot. It can’t follow Scribble.'}
				</p>
				<ul>
					<For each={state().seats} keyed={false}>
						{(seat) => (
							<li>
								<span>
									<strong>{name(seat())}</strong> {what(seat())}
								</span>
								<span class="k">
									<Show when={seat().free || seat().robot}>
										<button type="button" disabled={!state().canHand} onClick={(e) => hand(e, seat().i)}>
											{seat().robot ? 'Give it this' : 'Ask a robot'}
										</button>
									</Show>
									<Show when={seat().robot}>
										<button type="button" onClick={() => props.hands.sendRobotAway(seat().i)}>
											Send away
										</button>
									</Show>
								</span>
							</li>
						)}
					</For>
				</ul>
			</div>
		</>
	)
}
