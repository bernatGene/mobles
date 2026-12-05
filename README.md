# Consola entrada

Parametric 3D model and cutting drawings for the cabinet in [DEFINITION](DEFINITION.md).
Three.js renders the pieces; Manifold builds the solids, including rabbets.

```sh
npm install
npm run dev            # http://127.0.0.1:5173
npm test               # geometry and drawing checks
npm run test:browser   # Playwright, needs Google Chrome
npm run build          # static site in dist/ (serve over HTTP for the wasm)
```

## Assembly

Orbit, explode, isolate pieces, open doors and drawers, and edit the parameters
(saved in local storage, importable/exportable as JSON). **Export 3D** writes the
visible pieces as GLB in metres. Knobs are cosmetic only; hinge and
rail holes are drilled.
**Joinery** ghosts the boards and shows the dowels and screws in their
drilled holes; hardware specs live in `src/joinery.ts` and `hardware/`.

Parameters, part geometry and placement live in `src/model.ts`; `DEFINITION.md`
remains the source of truth.

## Translations

English (base) and Catalan, via [Paraglide](https://paraglidejs.com). Strings live in
`messages/{en,ca}.json`; `npm run i18n` compiles them to `src/paraglide/` (generated,
git-ignored; dev, build and test run it first). A `/ca/` or `/en/` path segment picks the
locale (the build emits `dist/{en,ca}/index.html`); the header switch moves to that path and
stores the choice in local storage, which the bare root URL uses, falling back to the
browser language. Drawings and PDFs follow the
same locale, including decimal commas in Catalan.

## Drawings

One sheet per distinct board, exported as vector PDF. Each board is laid flat
with its longest side horizontal and drawn on an A3 sheet (ISO 5457 landscape: 20 mm
filing margin, 0,7 mm frame, centring marks) at the largest scale that fits: the ISO 5455
series 1:1, 1:2, 1:5, 1:10, 1:20 plus 1:2,5, 1:3 and 1:4, so long boards fill the sheet. Identical boards share a sheet; mirror-image pairs (left/right) share a sheet
listed as "n + n mirrored", drawn with the grooves facing the viewer and an
undimensioned mirror image below whose origin is its lower-right corner.

The sheets follow ISO 129-1:2018 for dimensioning and ISO 15786:2008 for holes, in
black and white with ISO 128 line widths (0.5 / 0.25 mm) and 2.5 mm lettering.
Through cuts are dimensioned by open chains from the board edges plus the overall
size, with filled arrowheads (dots between spans too short for them), values above
the line and a decimal comma in every locale. Grooves are drawn by their edges
(dashed in the far face) and dimensioned in an enlarged partial section (ISO 128-44,
e.g. `S–S (2:1)`): a cutting-plane line with lettered arrows crosses the groove, and
the hatched section gives its edge offset, width and depth and the board thickness.

Boards without a groove give their thickness on the view with the ISO 129-1
indicator (`t = 19`).

Holes are drawn true to scale with centre lines, dashed when they are in the far
face, and dimensioned by ISO 129-1 coordinate dimensioning in tabular form: every
drilled position has a reference, one letter per designation (A, B, … without I, O, Q)
numbered when several holes share it (A1, A2, …), and a table row
with its entry point (x, y from the origin symbol at the blank's lower-left corner,
z from the visible face) and its ISO 15786 designation (`Ø8 × 21`, no depth for
through holes, counterbores as two lines). The table goes along the bottom or down
the right-hand side, whichever keeps the larger scale. Edge holes also appear in
edge views placed by first-angle projection, as the title block symbol shows.
Dimensions are nominal, in mm, with no fit allowance.
