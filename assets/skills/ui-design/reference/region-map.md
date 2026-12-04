# Region map

A region map lists what is actually visible in the approved comp before any asset is produced. It is neither a page build nor an asset approval.

1. `<skill-dir>/scripts/ui-design comp-spec --comp <comp.png> --grid`, then open both the original and the gridded image.
2. `<skill-dir>/scripts/ui-design comp-spec --schema` prints the fields. Write `regions.json` with a `regions` array; each entry has a stable `id`, a `kind`, a `note`, and exactly one of `pixelBox`, normalized `box` or `grid`, measured against the original comp size.
3. `<skill-dir>/scripts/ui-design comp-spec --comp <comp.png> --regions regions.json --inspect-map` writes a report, an overlay, exact crops and comparison sheets of masked references (`--json` prints the full report, sheet paths under `comparisonSheets`).
4. Open the comparison sheets first, then single crops where detail matters. Check bounds against the original and look for foreground pixels a box cuts off, not only geometry errors. Overlapping non-container code boxes are masked whole, gaps included, so box separate text elements separately and keep artwork in the gaps visible; a container states the layout extent and never stands in for its children. Fix the map and inspect again into a fresh output directory. Zero errors does not prove the crops are right, and coverage warnings are hints, not a completeness check.

A request that ends at mapping stops here with the map, the inspection report and open findings. To continue a build, measure the map with `comp-spec --comp <comp.png> --regions regions.json` and return to [new-work.md](new-work.md).

`--auto` only scaffolds horizontal bands; it does not identify elements and never replaces writing the map.

## Containment

`parentId` points at an enclosing region marked `container: true`. Parent and children keep their own ids and crops, and approving one never approves the other.

## Split by what changes independently

Give each independently changing thing its own region: swappable content (photos, products, people), moving parts (anything a hover or the signature interaction moves) and structure (frames, surrounds, ornament). A window with open shutters onto a room is three kinds of region: the surround as a plate with a transparent opening, the room as an `image` underneath, and one plate per shutter, composited in the page. `comp-spec` flags a raster region whose note describes both a frame and the view through it (`baked-composite`), and the plan review raises it first.

## Painted material

While measuring, `comp-spec` flags `text`, `control` or `chrome` regions (containers included) whose crop looks painted, with many colors or soft gradients (`painted-pixels`). The plan review shows those first, together with regions marked `codeDrawn`. Do not wait for the user to catch it: painted material (a figure, a photo, a metal or paper surface) is `plate`, `image` or `texture` from the start.

Comp crops are evidence, never shipping assets; the inspector marks its PNGs as comp-derived.
