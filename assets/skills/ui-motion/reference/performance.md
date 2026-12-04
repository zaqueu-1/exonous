# Animation performance — find why frames drop

Diagnostic only: make every frame finish in time. Easing and duration are in `reference/web.md`; whether motion should exist is in `reference/review.md` and `reference/remove.md`; React Native threading is in `reference/expo.md`.

## Posture

A fast laptop hides almost every cause here. Target mid-range phones; a 120Hz panel cuts the budget in half. Two failure modes, first worse: declaring "smooth on my machine", and sprinkling `will-change` as a first move. Usually jank comes from animating an expensive property or from a congested main thread — `will-change` fixes neither.

## Hard rules

1. Default to `transform` and `opacity`; anything else needs a reason.
2. Every fix names the cause it addresses. "Added `will-change`, feels better" is not a diagnosis.
3. Say which findings came from reading code and which still need a device recording.
4. Never `transition: all`; list properties.
5. Acceleration is something the browser may grant; the properties you animate are yours to choose. Spend effort on the second.

## Symptom → first move

| Symptom | Try |
| --- | --- |
| Stutter while growing or moving something | Animate `transform`/`opacity`, not `width`/`height`/`top`/`margin` |
| Choppy shadow | `filter: drop-shadow()` or a pre-rendered shadow layer; measure per browser |
| Jank only during navigation, fetch or hydration | Run it as a CSS animation or WAAPI so the main thread cannot starve it |
| React hand-rolled loop loses frames | Skip state; write `ref.current.style` |
| Drag worsens as the list grows | Stop driving an inherited CSS variable; set `transform` on the element |
| Blur transition lags (Safari worst) | Keep animated `blur()` under 20px |
| Unrelated properties animate | Replace `transition: all` |
| 1px shift when motion starts or ends | `will-change: transform`, once you can see it |

## Budget

60fps allows 16.7ms a frame, 120fps about 8ms. One layout pass on a heavy page can cost 100ms, a dozen dropped frames at once. Two levers: what you animate (cost per frame) and where it runs (whether other work can block it).

## What you animate

| Tier | Properties | Cost |
| --- | --- | --- |
| Composite | `transform`, `opacity` | Cheapest; layer is moved or blended only |
| Paint + composite | `box-shadow`, `border-radius`, colors | Repaint each frame, no re-measure |
| Layout + paint + composite | `width`, `height`, `padding`, `margin`, `top`, `left`, `border-width` | Re-measures neighbours; most expensive |

| Instead of | Use |
| --- | --- |
| Growing via `width`/`height`/`padding` | `scale()` when it gives the same look |
| Moving via `top`/`left`/`margin` | `translate()` |
| `display` or `visibility` swaps | `opacity`, then `visibility: hidden` at the end so it stops catching clicks |
| Animated `box-shadow` | Fade a second layer carrying the final shadow |

A small absolutely positioned element can animate a layout property without visible cost, but only the composite version cannot regress on a weaker device. Animating a sidebar's `margin-left` also relayouts everything beside it each frame.

## Where it runs

- JS driven by `requestAnimationFrame` (GSAP, Motion layout animations, values driven per frame by drag or `useTransform`) always shares the main thread.
- CSS transitions, CSS keyframes and WAAPI can be handed to the compositor, so they keep going while scripts run. `transform` and `opacity` are the dependable cases; `filter`, `clip-path` and `background-color` are less consistent across browsers.
- Handoff is best-effort; when a browser refuses it varies from release to release. That is no reason to avoid `translateY(100%)` for elements of unknown size; correctness first.
- Motion's `x`/`y`/`scale` shorthands versus a full `transform` string: what runs off the main thread depends on the installed version, so read that version's docs and profile before swapping notation (see `reference/web.md`).

Watch for motion that plays while the page is busy: route transitions, tab indicators during navigation, anything alongside data loading. Moving such an animation from a JS layout animation to CSS is a common cure.

Do not conclude "avoid JS animation". Springs, shared layout, exit animations and momentum need a library. Divide the work: plain CSS handles simple effects and whatever runs while the page is busy; a library handles interruptible, gesture-driven motion.

## React: do not animate through state

Libraries animate outside the render cycle. The trap is a hand-rolled loop calling `setState` per frame; the re-render alone blows the budget.

```jsx
setY(nextY);                                    // re-render every frame
ref.current.style.transform = `translateY(${nextY}px)`;  // none
```

Search `requestAnimationFrame`, `pointermove`, `scroll` and drag handlers for state writes.

## Traps that look right

- **Inherited CSS variable.** Writing a drag distance to a variable on a parent restyles every descendant per frame, so cost rises with content even though only `transform` changes. Set `transform` on the moving element.
- **Blur.** Large animated blur is expensive, especially in Safari. A crossfade softens fine with just 2–5px.

## `will-change`

A mid-animation CPU-to-GPU handoff can nudge an element by a pixel. `will-change: transform` on that element avoids the handoff. Add it only after you see the shift or measure dropped frames: any element with a running `transform` or `opacity` animation gets promoted anyway, and each promoted layer costs GPU memory. Never on `*` or big containers. It earns its place on an expensive paint such as a large blurred element; keep that layer small.

## Workflow

1. **Inventory.** Table of element, driver, properties, when it plays. Expand `transition: all` and shorthands into what they animate.
2. **Diagnose**, in order of frequency: which properties (layout first, then shadow and radius); does jank coincide with a busy page; per-frame re-renders; worsening with content size; animated CSS variables or shorthand notation; blur above 20px; only then `will-change`.
3. **Confirm with a recording**, not feel: DevTools Performance for long tasks and dropped frames, Animations panel to slow playback, remote debugging on an actual mid-range phone. Desktop CPU throttling only simulates slow processing; GPU weakness and tight memory stay invisible.
4. **Report**, worst first (layout before paint, busy-thread before idle):

```
[Element] file.tsx:42
Cause:   which cause above
Before:  transition: all 200ms
After:   transition: transform 200ms with scale(0.97)
Verified: from code | needs device recording
```

Then stop; apply fixes only when asked.
