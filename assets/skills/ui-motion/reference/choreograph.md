# Choreography — several elements, one motion

Rules for the relationships between animations: order, overlap, timing, stillness. A single element's curve and duration live in `reference/web.md`; whether to animate at all lives in `reference/opportunities.md` and `reference/remove.md`.

## Posture

The usual mistake is adding: a delay per child, a panel that slides and then drips its contents in, an old view that waits politely for the new one. Each piece is smooth; the sum makes users wait for a performance to end. Cut moving parts first, then run what remains in parallel. Reach for a sequence only if the order itself means something.

## Hard rules

1. **A container gets a single entrance.** Contents ride inside a panel that moves in; they never arrive on their own. Never animate a parent and also stagger its children.
2. **No stagger on frequent or keyboard-driven UI** (menus, palettes, tab content, list rows). Items appear together or not at all.
3. **No uniform stagger.** Equal delay, distance, duration and curve across items reads as a metronome. Vary by importance.
4. **Never block input.** Whatever is visible is clickable; a late item must not hold back a control the pointer is already heading for.
5. **Survive interruption.** A sequence re-triggered mid-flight must stop the old run before starting the new one.

## Step 1 — cast the elements

List everything that moves on the event and give each a role before choosing any timing.

| Role | Treatment |
| --- | --- |
| Lead — the thing the user must notice | Moves first, travels furthest, stays longest |
| Support — content that follows it | Shorter, smaller motion, slightly later |
| Decoration — badges, accents, dividers | Fade in place, or nothing |
| Static — containers, everything else | Does not animate |

Two leads means a hierarchy problem that motion cannot fix; say so. Most groups shrink here: a panel with eight rows becomes one move.

## Step 2 — relate each pair

| Question | Answer → relationship |
| --- | --- |
| Same visual object or same moment? | **Together** — same start, same timing family |
| Does order mean something (reading order, cause then effect)? | No → together. Yes → continue |
| Would both visible at once look broken (passing through, two dense views fighting)? | Yes → **sequence**. No → **overlap** (stagger) |
| Can you not control the child (shared-layout animations)? | **Carry** — animate the parent, children come along |

### Together (default)

- **A leaving element stops occupying space immediately.** Take it out of flow at removal (absolute position at its current spot) so siblings close the gap while it fades. In Motion that is `AnimatePresence mode="popLayout"`; the default `sync` keeps the exiting node in layout.
- **Swapping views in one container is a crossfade**: old exits while new enters, again with `popLayout`.
- **Keep every sub-animation of a component in one timing family.** A drawer that opens in 500ms and resizes in 200ms reads as two objects. Inner motion may be lighter but stays in the same easing family; set it once with `MotionConfig` or a shared custom property.

### Overlap (stagger)

- Product UI: 30–80ms between items, whole group under about 300ms. Long lists: stagger the first few, let the rest arrive with the last.
- Marketing and first-run: entrances of 0.5–0.6s with 100–150ms between them are fine; the user sees them once and they carry the story.
- Sort by importance; DOM order is irrelevant. Merge items that read as one unit (title plus first paragraph) into one beat.
- Vary treatment too: lead travels furthest, support less, decoration only fades. Gaps that shrink along the group read as a wave.
- Direction follows reading order, or radiates from the point the user touched.

### Sequence (wait)

Only when overlap would look wrong: two dense states in a container changing size on both axes (old leaves, then new enters, or use a duplicate-layer crossfade); one element visibly passing through another (reveal the front face only as items land); cause and effect drawing (box outline, then tick, second starting just before the first ends, both holding their end state with `forwards`/`both`).

Overlap the handoff slightly — the overlap is what makes a queue read as a single gesture.

## Step 3 — hang secondary motion on the right moment

Tie each supporting effect to a moment of the lead (start, impact, settle), not an eyeballed delay. A background pulse belongs to the click, not the earlier hover. Accent lines land in the final fifth of the lead's timeline, most important first, others about 40ms behind. On a repeated action, drop the buildup and play immediately.

## Step 4 — scale timing to the change

- Derive resize-fade duration from the distance and clamp it, so a tiny jump does not flicker and a big one does not snap.
- Give smaller elements extra bounce, otherwise they look inert; tune per state.
- Few states: hand-tune each transition. Formulas only when there are too many to tune.

## Step 5 — direction and exits

- Forward moves content left (new enters from the right); back reverses. Next and Back must not slide the same way.
- Exits read state when they start: pass direction through `custom` on both `AnimatePresence` and the child, or the leaver uses stale direction.
- Exits are simultaneous, shorter and simpler. Never reverse-stagger a close.
- An exit mirrors its entry axis; do not just fade.

## Interruption checks

Re-trigger mid-sequence (hover out halfway, double-click Next, switch menus while one opens). Rapid switching can leave two children mounted; give each a stable unique `key`. An idle loop resumes only after the reset animations finish (`await Promise.all`). Idle attention loops wait a couple of seconds before the first run, repeat rarely, and stop on interaction.

## Implementation

| Tool | Use for |
| --- | --- |
| CSS `--delay` per item, keyframe with `animation-fill-mode: both` | One-shot entrances; `both` stops late items flashing their end state first |
| Motion variants, `delayChildren: stagger(…)` | Groups whose enter and exit follow React state; `stagger` accepts `from` and `ease` for non-uniform delays |
| Motion `useAnimate` | Several elements across several events where you must await completion; heavy, avoid for a simple stagger |

```css
.stagger > * {
  animation: enter 600ms var(--ease-out) both;
  animation-delay: var(--delay, 0ms);
}
@keyframes enter { from { opacity: 0; transform: translateY(10px); } }
@media (prefers-reduced-motion: reduce) {
  .stagger > * { animation-name: fade; animation-delay: 0ms; }
  @keyframes fade { from { opacity: 0; } }
}
```

Reduced motion collapses the choreography: drop delays and travel, keep opacity, let the group appear together.

## Output

1. **Timeline**, one row per mover in start order: element, role, start, duration, motion, relationship. Complete once each inventoried element owns a row.
2. **Not moving**, up to 5 elements you stripped motion from, each with its reason (or "none").
3. **Feel check**: what code cannot show — does the stagger read as a wave, does the swap read as one object — and the exact moment to scrub on a recording.
