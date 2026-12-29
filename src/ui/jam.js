// Jam is a site of its own; `bun run dev` serves it beside this page. With an instrument's id it opens on that one.
export const jamUrl = (instrument) =>
	`${import.meta.env.DEV ? '/jam' : 'https://jam.0sk.ar/'}${instrument ? `?instrument=${instrument}` : ''}`
