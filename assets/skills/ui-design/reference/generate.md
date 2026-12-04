# Generate

> **Ask only for:** the target element, when the request does not name one that resolves to a single match on the page.

`generate` is a shortcut into live mode. The user names an element, a direction and a count in one sentence; one engine call boots the live helper, has the overlay in the page the harness already shows scroll to and select that element, and returns the same `generate` event a manual pick would. From that event on, the design work is [live.md](live.md)'s **On `generate` events**, unchanged; read it fully if you have not this session. This file covers only the plumbing. Everything runs locally against the user's dev server.

**Web only.** Native projects (`ios`, `android`, `adaptive`) have no live overlay: decline and offer `bolder` or `quieter` on the source.

Setup is the normal one (`context`, this file, [craft-floor.md](craft-floor.md) before editing). Three rules:

- Never run `init` or `document`, and never ask for PRODUCT.md or DESIGN.md inside this command. The start call prints them under `boot` when they exist and says `contextMissing` when they do not; then take identity from the event and offer `init` in one line after the session.
- Never hand-write a variants wrapper or invent a session id. Only the browser mints ids (8 hex characters). A missing event means rerun step 2.
- Ignore hook findings while live markers are in the file, and never restyle variants to quiet them; accept verifies the file once the variant is permanent.

## 1. Parse the request

- **Count**: the number in the request, else 3; the protocol caps it at 8.
- **Direction**: map the wording onto the live action vocabulary, never a new value. bold / stronger → `bolder`; calm / softer → `quieter`; simpler / minimal → `distill`; refined / tightened → `polish`; type words → `typeset`; color words → `colorize`; arrangement or spacing → `layout`; device or breakpoint → `adapt`; motion → `animate`; playful → `delight`; rule-breaking → `overdrive`. Intent without a vocabulary word ("warmer", "more premium") uses the general action with the user's wording as `--prompt`; an action plus extra intent ("bolder but monochrome") uses that action with the rest as `--prompt`. No direction at all ("better", "some options", "variants") → ask one question listing the vocabulary; "you pick" maps to the general action with the original wording as prompt.
- **Element**: the description ("the pricing cards"), resolved to a selector in step 2.

## 2. Reuse the page, then start

Reuse the running dev server and the tab the harness already shows; a second server or window is the failure this step exists to prevent.

1. Find the dev server, cheapest source first: the user's message, an open browser tab on the app, a server the harness started, a terminal that printed its URL. Its origin is `--dev-url`. None found: start without `--dev-url`; the boot probes and its verdict says what to do (`browser_needed` names the URL to open, `no_dev_server` means start the project's dev script first).
2. Open the route that renders the element in the harness browser, then run:

```bash
<skill-dir>/scripts/ui-design live-generate --target src/App.jsx --dev-url http://127.0.0.1:5173/ --selector ".pricing-grid" --action bolder --count 3 --boot --wait-for-browser 60000
```

Without a browser tool, use `--open --wait-for-browser 120000`; on `browser_open_failed`, give the user the URL in one line and rerun.

- `--target`: the file rendering the element, when obvious.
- `--selector`: a unique class first, then landmark tag plus class, an id last (every variant mounts a copy, so ids repeat). For a plural request ("the cards"), target their shared container. One source read is allowed to find it; `--dry-run` resolves without starting anything.
- Also: `--prompt`, `--text` (keep matches containing a visible snippet), `--index` (1-based pick).

Read `boot` first, then `event`. Every verdict carries `_instructions`, which win over this file: `ambiguous` → target the common container or add `--text`/`--index`; `no_match` → wrong route or selector; `dev_server_gone` → restart the dev server and rerun; `config_missing`/`config_invalid` → [live-setup.md](live-setup.md); `event: null` with `ok: true` → run `live-poll` once.

Done when the output shows `ok: true`, a `sessionId` and an `event`, with at most one server started and one tab opened by you.

## 3. Write the variants

Handle the event exactly as live.md's **On `generate` events** says: the action's reference, the identity lock and variant planning in §4, delivery in §6 (each variant a full replacement of the element, all in one edit at the scaffold splice) and parameters in §7. Do not screenshot the page; the overlay is the review channel until accept.

Reply and wait in one call:

```bash
<skill-dir>/scripts/ui-design live-poll --reply EVENT_ID done --file src/App.jsx --then-poll
```

Run it as the harness runs long waits (foreground with the longest timeout, or a background terminal that notifies on `accept|discard|variant_mount_failed|exit`). Never pass a short `--timeout`, never sleep-poll. `{"type":"timeout"}`: poll again, at most twice; after that tell the user the variants are live on the page to accept or discard, and end the turn. If the edit fails after the bar switched to generating, send `--reply EVENT_ID error "reason"` without `--then-poll`.

Tell the user in one line where the variants are and that they cycle with the bar's arrows, tune the knobs and accept the keeper.

## 4. Accept and close

`discard`: nothing to do. `accept`: follow live.md's **Required after accept** (move the rules into the stylesheet that owns the element, bake chosen knob values, unwrap, drop `data-impeccable-*`, delete the inline style and markers), then `live-complete --id SESSION_ID` and confirm `phase: "completed"`. With `baked: true` the helper already did this.

Close without being asked: `<skill-dir>/scripts/ui-design live-server stop`. Never kill or restart the dev server. More variants requested first → skip the close, repeat step 2 for the next element, close after the last choice. Unsure of state → `live-status`, then `live-resume`.
