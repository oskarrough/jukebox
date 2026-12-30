// The page's icons, drawn on a 20 by 20 grid in the current text colour.
export const SidebarIcon = () => (
	<svg viewBox="0 0 20 20">
		<rect x="2.5" y="3.5" width="15" height="13" rx="2" />
		<path d="M7.5 3.5v13" />
	</svg>
)
export const DownloadIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M10 3v10M5.5 8.5 10 13l4.5-4.5M4 16.5h12" />
	</svg>
)
export const ListenIcon = () => (
	<svg viewBox="0 0 20 20" aria-hidden="true">
		<path d="M2.5 13v-3a7.5 7.5 0 0 1 15 0v3" />
		<rect x="2.5" y="10.5" width="4" height="6.5" rx="1.5" />
		<rect x="13.5" y="10.5" width="4" height="6.5" rx="1.5" />
	</svg>
)
export const HelloIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M7.5 7.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5" />
		<circle cx="10" cy="15" r=".6" />
	</svg>
)
export const LoopIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M12 5.5h2.5a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3H8" />
		<path d="M10 3.5l2 2-2 2" />
	</svg>
)
export const RollIcon = () => (
	<svg viewBox="0 0 20 20" aria-hidden="true">
		<path d="M2 12.5h6v3H2zM7 8.5h5v3H7zM11 4.5h7v3h-7zM14 12.5h4v3h-4z" fill="currentColor" stroke="none" />
	</svg>
)
export const PianoIcon = () => (
	<svg viewBox="0 0 20 20">
		<rect x="2.5" y="4" width="15" height="12" rx="1.5" />
		<path d="M7.5 11v5M12.5 11v5" />
		<path d="M6 4h3v7H6zM11 4h3v7h-3z" fill="currentColor" stroke="none" />
	</svg>
)
export const FeedbackIcon = () => (
	<svg viewBox="0 0 20 20">
		<rect x="3" y="5.5" width="14" height="9" rx="1.5" />
		<path d="M4 6.5 10 11l6-4.5" />
	</svg>
)
// The table: a ring for each track and the hand that sweeps them.
export const TableIcon = () => (
	<svg viewBox="0 0 20 20">
		<circle cx="10" cy="10" r="7.5" />
		<circle cx="10" cy="10" r="4" />
		<path d="M10 10l5.3-5.3" />
	</svg>
)
export const TogetherIcon = () => (
	<svg viewBox="0 0 20 20">
		<circle cx="7" cy="7" r="2.8" />
		<path d="M2 16.5a5 5 0 0 1 10 0M12.5 4.4a2.8 2.8 0 0 1 0 5.2M14.5 12a5 5 0 0 1 3.5 4.5" />
	</svg>
)
export const PlusIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M10 4v12M4 10h12" />
	</svg>
)
export const BricksIcon = () => (
	<svg viewBox="0 0 20 20">
		<rect x="2.5" y="10.5" width="7" height="6" rx="1" />
		<rect x="10.5" y="10.5" width="7" height="6" rx="1" />
		<rect x="6.5" y="3.5" width="7" height="6" rx="1" />
	</svg>
)
export const PlayIcon = () => (
	<svg viewBox="0 0 20 20">
		<path d="M6.5 4.5v11l9-5.5z" fill="currentColor" />
	</svg>
)
export const StopIcon = () => (
	<svg viewBox="0 0 20 20">
		<rect x="5" y="5" width="10" height="10" rx="1.5" fill="currentColor" />
	</svg>
)
export const RobotIcon = () => (
	<svg viewBox="0 0 20 20" aria-hidden="true">
		<rect x="4" y="7" width="12" height="9" rx="2" />
		<path d="M10 7V3.5M2 10v3M18 10v3M8 13.5h4" />
		<path d="M7.5 10.2v.6M12.5 10.2v.6" />
	</svg>
)
// A speaker, crossed out once it's muted.
export const MuteIcon = (props) => (
	<svg viewBox="0 0 20 20" aria-hidden="true">
		<path d="M3 7.8v4.4h2.8L9.8 16V4L5.8 7.8z" fill="currentColor" />
		<path d={props.muted ? 'M12.8 7.6l4.8 4.8M17.6 7.6l-4.8 4.8' : 'M12.6 7.4a3.8 3.8 0 0 1 0 5.2M14.9 5.2a7 7 0 0 1 0 9.6'} />
	</svg>
)
