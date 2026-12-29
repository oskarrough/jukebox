// A score with just a header still has a clock and a key. Give the player and
// the drawing the same four silent bars, without putting them in the editor.
export function playingScore(text, song) {
	if (song.patternCount || song.errors[0]?.kind !== 'nothing') return text
	const chord = song.key?.name ?? 'C'
	return `${text}\n${song.key ? '' : 'key C\n'}pattern A\nchords | ${chord} | % | % | % |\nloop A\n`
}
