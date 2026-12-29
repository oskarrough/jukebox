// How loud each voice is right now, as `--a` on its chips in the score.
// One rule per voice in a stylesheet of its own: a chip CodeMirror draws again
// is lit from its first frame. A variable on the editor would restyle every
// element in it each frame, and a style on the chips themselves would look to
// CodeMirror like an edit.
export function chipLights() {
	const sheet = new CSSStyleSheet()
	const shown = []
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
	return {
		set(levels) {
			levels.forEach((level, i) => {
				const a = level.toFixed(2)
				if (shown[i] === a) return
				if (i >= sheet.cssRules.length) sheet.insertRule(`.chip[data-level='${i}'] {}`, i)
				sheet.cssRules[i].style.setProperty('--a', a)
				shown[i] = a
			})
		},
		remove() {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
		},
	}
}
