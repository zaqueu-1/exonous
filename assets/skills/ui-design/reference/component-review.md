# Plan and asset review

In a comp-led build, pause here: every raster region now owns a plate, the plates gate has scored all of them, and no page code is written yet. Treat the approved comp as ground truth. The user rules on two things: the shipping plates, and how everything else gets produced, i.e. the regions code is going to draw. Material that should be painted but got planned as code is the most expensive comp-led error; this checkpoint is where the user stops it. Text, controls and chrome wait for the assembled first viewport.

All of it stays local: a headless browser on this machine does the capture, and localhost serves the review page.

## Plan, capture, serve

1. Run `<skill-dir>/scripts/ui-design component-review plan`. It builds `.impeccable/review/components.json` out of the comp, the measured spec and every plate file, and names and refuses any raster region that has no plate yet. Do not author or touch that file; edit the regions file instead.
2. When the harness exposes a `component_review` tool, pass that file as `manifest_path`. The tool captures, shows the page and hands back decisions. If the call suspends, the user simply has not replied; treat it as neither failure nor approval.
3. Without that tool: run `component-review capture --manifest .impeccable/review/components.json`, launch `component-review serve --session <id>` as a background job, visit its printed URL in whatever browser is available, and wait. On submit, `serve` exits 0. Fetch decisions through `component-review status --session <id>`. `component-review verify --manifest …` checks for approval and rejects input that is pending, needs-work or stale.
4. Exit 2 from `serve` means no browser; exit 4 means 30 minutes passed idle. In both cases no human is looking. Halt, approve nothing on the user's behalf, build nothing beyond this step, and report the review as pending, quoting the session id, so it can be resumed later.

You never submit the page or author a receipt in the user's place.

## Act on the decisions

Carry out exactly what the user picked; do not soften it into a verdict you prefer.

- **approve**: when all items are approved and the inventory is confirmed, continue to the first viewport.
- **revise** a plate: redo it at the same path, using the feedback.
- **revise with split** an asset: swap the region for its layers, each named from the original (`<id>-frame`, `<id>-view`, `<id>-shutter-left`). That means a frame plate on the same box with a transparent hole, the content placed in that hole as an `image` region, and a separate plate for each part that moves.
- **revise** a plan item: edit regions as requested in the file (grow or resize a raster region, split material out into its own plate, tune a code region).
- **reclassify** a code region: give it the selected `kind` and rewrite its `note` so it names the material.
- **missing**: add that region.

Whenever regions change, run `comp-spec --comp <comp.png> --regions <regions.json>` again, make fresh plates (with subagents available, spawn **exo-designer** on [degraded/asset-producer.md](degraded/asset-producer.md)), and repeat `plan`, `capture` and `serve`. Decisions on untouched items persist. A changed spec, or any plate swapped after acceptance, forces another round; until the current spec is accepted the build-phase gate stays shut.

## Assemble the first viewport

Put the first viewport together from the approved plates and plan, then run the hero gate. A human review never excuses its integrity checks. If the hero fails three times, or responsiveness fails three times before anything is accepted, mean stop and bring the current build to first-viewport review.

You author `.impeccable/review/hero.json`, with exactly this shape:

```json
{
  "schemaVersion": 2,
  "stage": "hero",
  "id": "hero",
  "title": "First viewport",
  "comp": {"path": ".impeccable/mocks/comp.png", "width": 1536, "height": 1024},
  "components": [{
    "id": "first-viewport",
    "name": "First viewport",
    "medium": "HTML / CSS",
    "note": "Assembled first viewport",
    "box": {"x": 0, "y": 0, "w": 1, "h": 1},
    "preview": {"kind": "page", "path": "index.html"},
    "dependencies": ["styles.css", "assets/plates/sky.png", "fonts/display.woff2"]
  }]
}
```

- `schemaVersion` is 2. A hero manifest rejects `codeRegions`, `specSha256` and `reviewGroup`.
- `comp.path` copies `comp` from `.impeccable/build/spec.json`; `width` and `height` are the pixel dimensions of that PNG.
- One component only. Its `box` covers the whole frame; `name`, `medium` and `note` are strings.
- `preview.path` points at the gated page entry (`artifact` in `.impeccable/build/state.json`).
- `dependencies` names each other file the page pulls in. Paths are plain and relative to the project: never a leading `./` or `/`, and never `..`, a URL, `?`, `#`, `%`, `:` or a backslash. Capture fails if the page requests a file not on the list or reaches any other host.

Review it the same way, through the host tool or `capture`, `serve` and `verify`. A needs-work answer opens one more assembly round.

Once accepted, human review for this build is over; do not request plan, asset or assembly approval again. As long as the page still renders the accepted state, the hero score, palette check and numeric readings only advise, yet material vetoes keep their force: invented ink, a plate that is missing or unreferenced, a clipped plate, SVG illustration, an organic clip, or failed rendered presence. If a text, control or chrome region is also missing from the accepted screenshot, that is settled. If a plate is missing from it, ask the user and do what they decide. Should the capture drift from the accepted state, put it back. Use the accepted viewport as direction for the remaining page, responsiveness, finish checks and docs; it only calibrates the first viewport. Edits to a shared stylesheet leave approval closed, and a later explicit change from the user counts as a new task.

Capture executes inline scripts and declared local scripts from pinned inputs. Workers, frames and network APIs are off, and the first viewport has to settle before capture happens. Declare the scripts you need instead of removing behavior just to pass.
