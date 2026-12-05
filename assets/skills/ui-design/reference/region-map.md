# Region map

Before producing any asset, write a region map: an inventory of what the approved comp really shows. It does not build the page and it does not approve assets.

1. Run `<skill-dir>/scripts/ui-design comp-spec --comp <comp.png> --grid` and open the untouched image alongside the gridded one.
2. `<skill-dir>/scripts/ui-design comp-spec --schema` lists the fields. Author `regions.json` holding a `regions` array. Every entry gets a stable `id`, a `kind`, a `note`, and one, and only one, of `pixelBox`, a normalized `box` or `grid`, all measured on the original comp dimensions.
3. `<skill-dir>/scripts/ui-design comp-spec --comp <comp.png> --regions regions.json --inspect-map` produces a report, an overlay, exact crops, and comparison sheets built from masked references (`--json` dumps the whole report, with sheet paths under `comparisonSheets`).
4. Look at the comparison sheets before anything else, then at individual crops wherever detail counts. Compare bounds with the original and hunt for foreground pixels that a box slices off, beyond plain geometry mistakes. Code boxes that overlap and are not containers get masked as one block, gaps and all, so give separate text elements separate boxes and leave artwork showing in the gaps. A container declares the layout's extent and is never a substitute for its children. Correct the map and inspect again, writing to a new output directory. An error count of zero does not mean the crops are correct, and coverage warnings only hint; they do not confirm completeness.

If the request only asked for mapping, end here and deliver the map, the inspection report and any open findings. To keep building, measure the map with `comp-spec --comp <comp.png> --regions regions.json` and go back to [new-work.md](new-work.md).

`--auto` just scaffolds horizontal bands. It recognizes no elements and is never a substitute for authoring the map.

## Containment

`parentId` refers to a surrounding region flagged `container: true`. Parent and child each retain their own id and crop, and approval of one never carries over to the other.

## Split by what changes independently

Anything that can change on its own gets a region of its own: content that can be swapped (photos, products, people), parts that move (whatever a hover or the signature interaction shifts), and structure (frames, surrounds, ornament). Picture a window with open shutters looking into a room: that is three region kinds. The surround is a plate with a transparent hole, the room is an `image` beneath it, and each shutter is its own plate, all composited in the page. `comp-spec` raises `baked-composite` on a raster region whose note covers both a frame and what is seen through it, and plan review puts that flag at the top.

## Painted material

During measurement, `comp-spec` raises `painted-pixels` on any `text`, `control` or `chrome` region (containers too) whose crop looks painted, full of colors or soft gradients. Plan review lists those first, next to regions marked `codeDrawn`. Do not count on the user spotting it: painted material such as a figure, a photo, or a metal or paper surface is a `plate`, `image` or `texture` right from the start.

Crops from the comp serve as evidence and never ship as assets; the inspector tags its PNGs as derived from the comp.
