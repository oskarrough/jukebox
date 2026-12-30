export const HEAR = 18 // tiles, how far music carries

// How each kind of source sounds: level, brightest cutoff in Hz, reverb send,
// and how many tiles it carries if further than HEAR.
export const KINDS = {
	radio: { level: 0.55, cutoff: 3200, wet: 0.25 },
	bar: { level: 0.8, cutoff: 1400, wet: 0.5 },
	window: { level: 0.7, cutoff: 2200, wet: 0.6 },
	car: { level: 1, cutoff: 900, wet: 0.15 },
	field: { level: 0.4, cutoff: 5000, wet: 0.8 },
	convoy: { level: 1.2, cutoff: 4200, wet: 0.2, hear: 45 }, // windows down, all of it
}

export const reach = (kind) => KINDS[kind]?.hear ?? HEAR

// Hearing the song as written: full level, open filter.
export const DRY = { level: 1, wet: 0.3, cutoff: 12000, kind: 'radio', own: false, hear: HEAR }

export const SOURCES = [
	{ id: 'radio', label: 'Späti' },
	{ id: 'bar', label: 'Bar' },
	{ id: 'window', label: 'Window' },
	{ id: 'car', label: 'Car' },
	{ id: 'convoy', label: 'Convoy' },
	{ id: 'own', label: 'My car' },
]

// Listen and games use the same distance and muffling. Your own radio is always right beside you.
export function shape(kind, d, own = false, inCar = false) {
	own = own || kind === 'own'
	kind = own ? 'car' : KINDS[kind] ? kind : 'radio'
	const { level, wet, cutoff } = KINDS[kind]
	const hear = reach(kind)
	const near = own ? 1 : 1 - Math.min(1, Number(d) / hear)
	const shut = inCar && !own ? 0.45 : 1
	return {
		level: level * near * near * shut,
		wet: wet * near * shut,
		cutoff: own ? 6000 : cutoff * (0.35 + 0.65 * near) * shut,
		kind,
		own,
		hear,
	}
}
