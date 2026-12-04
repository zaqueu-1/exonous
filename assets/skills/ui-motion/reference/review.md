# Review, audit & improve motion

Single procedure for: **diff review** (block/approve), **codebase audit** (read-only findings), and **planning fixes** (self-contained plans for executors). Does not apply patches — executors use `exo-frontend` / `exo-mobile` or user-directed agents.

---

## Part A — Review a diff

Specialized motion review only. Default **flag**; approval is earned.

### Ten standards (violations = findings)

1. **Justified motion** — purpose from allowed set; not "looks cool" on frequent UI.
2. **Frequency fit** — 100+/day and keyboard → no animation; tiers per `SKILL.md`.
3. **Responsive easing** — enter/exit ease-out or strong custom; **no ease-in** on UI. Exception: a Sonner-style toast enters with plain `ease` at 400ms.
4. **Sub-300ms UI** — modals, drawers, sheets and toasts may run longer; marketing tiers likewise. Anything else needs a stated reason.
5. **Origin & physicality** — trigger-anchored origin; no `scale(0)`; modals centered OK.
6. **Interruptibility** — transitions/springs for rapid/gesture UI; not keyframes that restart.
7. **Measured performance** — prefer transform/opacity (`clip-path` for hold-to-confirm and measured height for accordions are accepted); distinguish per-frame layout updates from library-managed layout transitions. Record installed library version, feature, and browser; profile under load before recommending full `transform` over `x`/`y`/`scale`. Neither syntax guarantees GPU acceleration.
8. **Accessibility** — reduced motion (gentler, not zero); hover behind `(hover: hover) and (pointer: fine)`.
9. **Asymmetric timing** — slow deliberate user phase, fast system response.
10. **Cohesion** — motion matches product personality; blur(2px) seam optional on bad crossfades.

### Escalate immediately

`transition: all`; `scale(0)`; ease-in on UI; animation on keyboard/high-frequency; UI &gt;300ms outside the modal/drawer/sheet/toast exceptions; center origin on anchored popover; keyframes on toasts/toggles; unmeasured per-frame layout updates; parent CSS var driving child transform; missing reduced-motion or hover gate; symmetric press/release on hold flows; redundant container/child entrances; sequencing that blocks input; cancellation that strands content, focus, or final state.

### Fix preference order

Diagnose the cause before optimizing; validate performance findings under representative load.

1. Delete animation → 2. Reduce → 3. Fix easing → 4. Fix origin/physicality → 5. Interruptible mechanism → 6. Measured rendering improvement → 7. Asymmetric timing → 8. Polish (stagger, blur, `@starting-style`, spring) → 9. A11y & cohesion.

### Required output

**Table** (not Before/After lists):

| Before | After | Why |
| --- | --- | --- |

**Verdict tiers:** feel-breaking → simplifications → performance → interruptibility → origin/cohesion → a11y.

Close with **Block** (any feel-breaking, keyboard motion, scale(0), ease-in, confirmed performance defect left unresolved) or **Approve**.

Cite `file:line`. Values from reference tables below — never approximate.

---

## Part B — Audit playbook (eight categories)

Use for full-repo or focused audits. Same value tables as review.

### 1. Purpose & frequency

Hunt keyboard/palette animation, decorative list/hover on constant paths. Strongest fix: delete.

### 2. Easing & duration

Decision order: enter/exit → ease-out; on-screen move → ease-in-out; hover/color → ease; constant → linear.

Tokens:

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

Duration budgets: press 100–160; tooltip 125–200; dropdown 150–250; modal/drawer 200–500; marketing longer. UI &lt;300ms. Toolbar tooltips after first should skip delay/animation.

### 3. Physicality & origin

No `scale(0)` — use 0.9–0.97 + opacity. Popovers: `transform-origin: var(--transform-origin)`. Press: scale(0.97), 160ms ease-out.

### 4. Interruptibility

Transitions vs keyframes; `@starting-style` or mount flag; springs for gestures `{ type: "spring", duration: 0.5, bounce: 0.2 }` bounce 0.1–0.3; velocity dismiss &gt; ~0.11; rubber-band not wall; asymmetric hold/release. Cancel or remove motion without losing intended visible content, valid focus, or final state; no waiting for callbacks that removal eliminates.

### 5. Performance

Prefer transform/opacity; no `transition: all`; no parent `--var` driving child transform; blur &lt;20px. Check installed library version, feature, and browser; separate layout transitions from per-frame updates and profile under representative load before changing `x`/`y`/`scale` to full `transform`. Record evidence rather than assuming thread or GPU behavior.

### 6. Accessibility

Reduced motion + hover gating (snippets in `SKILL.md`).

### 7. Cohesion & tokens

Personality match; consolidate duplicate beziers; decorative stagger 30–80ms without blocking interaction; crossfade blur mask. Avoid simultaneous redundant entrances on containers and their children.

### 8. Missed opportunities

Teleport states, missing trigger spatial story, rare delight flat — at most 4, evidence-based; "none" is a valid result.

---

## Part C — Improve workflow (audit → plans)

Read-only on product source: the auditor never edits it. Only the plan directory (`plans/` or `animation-plans/`, with its README status table) is written. `execute <plan>` is the one exception: it hands the plan to a subagent in an isolated worktree, and the auditor still touches no source itself.

### Phase 1 — Recon

Stack, motion libs, token locations, personality, frequency map. Grep: `transition`, `@keyframes`, `motion.`, `ease-in`, `transition: all`, `scale(0)`, `prefers-reduced-motion`, `transform-origin`. Done when stack, motion locations, tokens, personality and a frequency tier per animated surface are recorded.

### Phase 2 — Audit

Run Part B categories. Done when every category returned findings or was cleared. Large repos: parallel read-only passes per category with recon facts embedded. Effort levels:

| Mode | Scope | Findings |
| --- | --- | --- |
| quick | Hot paths | ~5 HIGH only |
| standard | All interactive UI | Full table |
| deep | Whole repo + marketing | Full + LOW polish |

### Phase 3 — Vet & prioritize

Confirm every finding at `file:line`. Drop by-design (modal center origin, marketing duration). Table:

| # | Impact | Theme | Where | Issue | Remedy (one line) |

Impact: **HIGH** breaks feel; **MEDIUM** users notice; **LOW** polish. List 2–4 additive opportunity rows apart from fixes. **Wait for user** to pick plan targets unless batch mode → top 3–5 by leverage. Done when every kept finding is confirmed at a `file:line`.

### Phase 4 — Plans

One markdown plan per selected finding in `plans/NNN-slug.md`. Plans must be executor-proof:

- Full paths and current code excerpt
- Exact target bezier, ms, spring config inline
- Ordered steps, scope boundaries
- Verification + feel-check (slow motion, frame step, real device for gestures)
- Stamp `git rev-parse --short HEAD` when writing

Update `plans/README.md` with order, dependencies, status. Done when each selected finding has a plan an executor can follow without asking.

### Invocation variants

| Call | Behavior |
| --- | --- |
| request with no variant | Full recon → audit → vet → wait → plans |
| quick / deep | Adjust coverage |
| category focus | Single category audit |
| plan &lt;description&gt; | Skip audit; one plan after minimal recon |
| execute &lt;plan&gt; | Executor implements; re-review diff at Part A bar |
| reconcile | Refresh plan status vs current code |

Respect documented intentional tradeoffs in code/docs — note, do not reopen.

---

## Reference values (cite in findings)

**Springs (web Motion):**

```js
{ type: "spring", duration: 0.5, bounce: 0.2 }
{ type: "spring", mass: 1, stiffness: 100, damping: 10 }
```

**Gesture dismiss:** `velocity = Math.abs(distance) / elapsedMs`; dismiss if &gt; ~0.11 or past distance threshold.

**Stagger:** 30–80ms; decorative only.

**Debugging when uncertain:** 2–5× duration, DevTools animation panel, physical device for gestures, revisit next day.

**Cohesion note:** Component personality sets curve choice — crisp dashboard vs playful consumer; toast libraries may use slightly slower `ease` for elegance if whole system matches.
