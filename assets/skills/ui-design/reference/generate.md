# Generate

> **Ask only for:** the target element, and only if the request fails to name one that resolves to exactly one match on the page.

`generate` jumps straight into live mode. In a single sentence the user gives an element, a direction and a count. One engine call starts the live helper, makes the overlay inside the page the harness is already showing scroll to that element and select it, and hands back the very `generate` event a manual pick would have produced. Past that event the design work is [live.md](live.md)'s **On `generate` events**, as written; if you have not read it yet this session, read all of it. This file only covers the wiring. It all runs on this machine against the user's dev server.

**Web only.** Native projects (`ios`, `android`, `adaptive`) lack a live overlay, so turn the request down and suggest `bolder` or `quieter` applied to the source.

Setup is the usual sequence (`context`, this file, then [craft-floor.md](craft-floor.md) before any edit). Three rules on top:

- Do not run `init` or `document`, and do not request PRODUCT.md or DESIGN.md during this command. When those files exist the start call prints them under `boot`; when they don't it reports `contextMissing`. In that case derive identity from the event and, once the session ends, offer `init` in a single line.
- Do not write a variants wrapper by hand or make up a session id. Ids come only from the browser (8 hex characters). No event means run step 2 again.
- While live markers sit in the file, disregard hook findings and do not restyle variants to silence them; once a variant is made permanent, accept checks the file.

## 1. Parse the request

- **Count**: whatever number the request gives, otherwise 3. The protocol limits it to 8.
- **Direction**: translate the wording into the live action vocabulary; never coin a value. bold / stronger → `bolder`; calm / softer → `quieter`; simpler / minimal → `distill`; refined / tightened → `polish`; words about type → `typeset`; words about color → `colorize`; arrangement or spacing → `layout`; device or breakpoint → `adapt`; motion → `animate`; playful → `delight`; rule-breaking → `overdrive`. If the intent carries no vocabulary word ("warmer", "more premium"), use the general action and pass the user's phrasing as `--prompt`. If it names an action plus more ("bolder but monochrome"), use that action and send the remainder as `--prompt`. If no direction is given ("better", "some options", "variants"), ask a single question that lists the vocabulary; "you pick" becomes the general action with the original phrasing as prompt.
- **Element**: the user's description ("the pricing cards"); step 2 turns it into a selector.

## 2. Reuse the page, then start

Stay on the dev server that is already up and the tab the harness already displays. Spawning a second server or window is exactly what this step guards against.

1. Locate the dev server, checking the cheapest source first: the user's message, a browser tab already open on the app, a server the harness launched, a terminal that printed its URL. Pass its origin as `--dev-url`. If nothing turns up, start without `--dev-url`; boot probes on its own and its verdict tells you the next move (`browser_needed` gives the URL to open, `no_dev_server` means run the project's dev script first).
2. In the harness browser, open the route where the element renders, then run:

```bash
<skill-dir>/scripts/ui-design live-generate --target src/App.jsx --dev-url http://127.0.0.1:5173/ --selector ".pricing-grid" --action bolder --count 3 --boot --wait-for-browser 60000
```

With no browser tool, pass `--open --wait-for-browser 120000` instead; if you get `browser_open_failed`, hand the user the URL in one line and run it again.

- `--target`: the file that renders the element, when that is plain.
- `--selector`: prefer a unique class, then a landmark tag with a class, and an id only as a last resort (each variant mounts its own copy, so ids get duplicated). For a plural ask ("the cards"), point at the container they share. You may read the source once to find it; `--dry-run` resolves the selector without launching anything.
- Further options: `--prompt`, `--text` (keeps matches that contain a visible snippet), `--index` (1-based choice).

Check `boot` before `event`. Each verdict includes `_instructions`, and those override this file: `ambiguous` → aim at the shared container or add `--text`/`--index`; `no_match` → the route or selector is wrong; `dev_server_gone` → bring the dev server back up and rerun; `config_missing`/`config_invalid` → [live-setup.md](live-setup.md); `event: null` alongside `ok: true` → run `live-poll` one time.

This step is done once output has `ok: true`, a `sessionId` and an `event`, and you started no more than one server and opened no more than one tab.

## 3. Write the variants

Treat the event precisely as live.md's **On `generate` events** directs: the action's reference, identity lock and variant planning from §4, delivery from §6 (every variant fully replaces the element, all written in a single edit at the scaffold splice), and parameters from §7. Skip screenshots; until accept, the overlay is where review happens.

Reply and wait with one call:

```bash
<skill-dir>/scripts/ui-design live-poll --reply EVENT_ID done --file src/App.jsx --then-poll
```

Run it the way the harness handles long waits: foreground at the longest timeout allowed, or a background terminal that notifies on `accept|discard|variant_mount_failed|exit`. Do not pass a short `--timeout` and do not loop with sleeps. On `{"type":"timeout"}` poll again, twice at most; then tell the user the variants are on the page waiting for accept or discard, and end your turn. If the edit breaks after the bar has moved to generating, send `--reply EVENT_ID error "reason"` and leave off `--then-poll`.

In one line, tell the user where the variants sit, that the bar's arrows cycle through them, that the knobs are tunable, and that they accept the one to keep.

## 4. Accept and close

On `discard`, do nothing. On `accept`, follow live.md's **Required after accept**: move the rules into the stylesheet that owns the element, bake in the chosen knob values, unwrap, remove `data-impeccable-*`, delete the inline style and the markers. Then run `live-complete --id SESSION_ID` and check for `phase: "completed"`. If it reports `baked: true`, the helper has already done all of that.

Close on your own initiative: `<skill-dir>/scripts/ui-design live-server stop`. Do not kill or restart the dev server. If the user asks for more variants first, hold the close, redo step 2 for the next element, and close after their final pick. Not sure where things stand → `live-status`, then `live-resume`.
