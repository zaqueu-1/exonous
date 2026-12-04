# Plan and asset review

Comp-led builds stop here once every raster region has a plate and the plates gate has scored them, before any page code exists. The approved comp is the reference. The user judges two things: the plates that will ship, and the production plan for the rest, meaning which regions code will draw. Painted material planned as code is the costliest comp-led mistake, and this is where the user catches it. Text, controls and chrome are judged later, in the assembled first viewport.

Everything below runs on this machine: capture uses a local headless browser and the review page is served from localhost.

## Plan, capture, serve

1. `<skill-dir>/scripts/ui-design component-review plan` derives `.impeccable/review/components.json` from the measured spec, the comp and the plate files. It refuses, by name, any raster region still missing a plate. Never write or edit that file; changes belong in the regions file.
2. If the harness offers a `component_review` tool, call it with `manifest_path` set to that file; it captures, presents and returns the decisions. A suspended call means the user has not answered yet; it is neither a failure nor an approval.
3. Otherwise run `component-review capture --manifest .impeccable/review/components.json`, then start `component-review serve --session <id>` in the background, open the printed URL in the available browser and wait. `serve` exits 0 after the user submits. Read decisions with `component-review status --session <id>`; `component-review verify --manifest …` confirms approval and refuses pending, needs-work or stale input.
4. `serve` exits 2 when there is no browser and 4 after 30 idle minutes. Either way nobody is reviewing: stop, approve nothing yourself, build nothing past this point, and report the review as pending with its session id so the user can resume.

Never submit the page or write a receipt for the user.

## Act on the decisions

Apply what the user chose, never a kinder verdict of your own.

- **approve**: once every item is approved and the inventory confirmed, move on to the first viewport.
- **revise** a plate: regenerate it at the same path with the feedback.
- **revise with split** an asset: replace the region with its layers, each named after the original (`<id>-frame`, `<id>-view`, `<id>-shutter-left`): a frame plate with a transparent opening on the same box, the content as an `image` region in the opening, and one plate per moving part.
- **revise** a plan item: edit the regions file as asked (resize or extend a raster region, move material into its own plate, adjust a code region).
- **reclassify** a code region: set the chosen `kind` and rewrite its `note` to describe the material.
- **missing**: add the region.

After any regions change, rerun `comp-spec --comp <comp.png> --regions <regions.json>`, produce new plates (spawn **exo-designer** with [degraded/asset-producer.md](degraded/asset-producer.md) when subagents exist), then `plan`, `capture` and `serve` again. Unchanged decisions carry over. Any spec change, or a plate replaced after acceptance, needs a new round; the build-phase gate stays closed until the current spec is accepted.

## Assemble the first viewport

Build the first viewport from the approved plates and plan and run the hero gate; human review does not waive its integrity checks. After three failed hero attempts, or three failed responsive attempts before any acceptance, stop and present the first-viewport review with the current build.

Write `.impeccable/review/hero.json` yourself, in this fixed shape:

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

- `schemaVersion` must be 2; `codeRegions`, `specSha256` and `reviewGroup` are refused in a hero manifest.
- `comp.path` is the `comp` value from `.impeccable/build/spec.json`; `width` and `height` are that PNG's pixel size.
- Exactly one component, `box` exactly the full frame, `name`, `medium` and `note` as strings.
- `preview.path` is the gated page entry (`artifact` in `.impeccable/build/state.json`).
- `dependencies` lists every other file the page loads. All paths are plain and project-relative: no leading `./` or `/`, no `..`, URL, `?`, `#`, `%`, `:` or backslash. A request to an unlisted file or to another host fails the capture.

Review it with the same host tool or `capture`, `serve` and `verify`. Needs-work starts another assembly round.

Acceptance ends human review for this build; never ask for plan, asset or assembly approval again. While the page renders what was accepted, the hero score, palette check and numeric readings are advisory, but material vetoes still apply (missing or unreferenced plate, SVG illustration, organic clip, clipped plate, invented ink, failed rendered presence). A text, control or chrome region also absent from the accepted screenshot is settled; a plate absent from it is a question for the user, and you carry out their answer. If the capture drifts from what was accepted, restore it. Finish the rest of the page, responsiveness, finish checks and docs with the accepted viewport as direction; it calibrates the first viewport only. Shared stylesheet edits do not reopen approval, and a later explicit user change is a new task.

Capture runs inline and declared local scripts from pinned inputs; network APIs, frames and workers are unavailable, and the first viewport must settle before capture. Declare scripts rather than stripping behavior to pass.
