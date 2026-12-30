# Vein

Standalone contour art: a warped noise field, cut into bands and painted as SVG.

## Use it

With the jukebox dev server running, open <http://localhost:5173/tools/vein.html>.
Drag the dials, pick a palette or pencil ink, then download the SVG.

```sh
bun tools/vein/render.js --palette vallotton --seed 12 --out cover.svg
bun tools/vein/render.js --palette '#232d95,#fe675c,#fffada' --width 1200 --ratio 1:1
bun tools/vein/render.js --list
bun tools/vein/render.js --frames 8 --out drift.svg # drift-01.svg …
```

From code, `scene.js` exports `renderSVG(options)`; each call starts from `DEFAULTS`.
`palettes.js` supplies the named palettes, pencil inks and `paletteByName(name)`.
Palette colours are tinted per band; `--snap` first picks their nearest pencil inks.

## Options

`palette` (hex array), `seed`, `ratio`, `flow` (`marble`, `swirl`, `iso`),
`levels`, `curve`, `scale`, `tiger`, `edges`, `stars`, `tints`, `runs`,
and `width`/`height` or `size_px` (width, with height set by the ratio).
`motion: { on: true, amount: 1, frames: 48 }` plus `frame` selects a drifting still.
The CLI uses the same dial names; `--size` sets `size_px`.

Source: [Vein](https://www.playgrnd.tools/vein).
