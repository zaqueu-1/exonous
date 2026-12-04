# Gestures — drag, swipe, sheets, hold

While a finger is down the UI is the finger; once it lifts, physics takes over. Every rule below follows from that split. Native recipes: `reference/expo.md`; spring and projection math: `native-ui/reference/apple.md`.

## Build or reuse

A correct sheet needs momentum, overlay opacity tied to progress, velocity-aware dismissal, focus trapping and Escape handling. For drawers and bottom sheets default to [Base UI Drawer](https://base-ui.com/react/components/drawer) (`@base-ui/react/drawer`: swipe dismissal, snap points, focus handling). If the project already ships another drawer library, keep it. Hand-roll only what no library covers (custom swipe cards, bespoke drags). See `reference/ui-libraries.md`.

## Two phases

```
Pointer down?
├── yes → TRACK: position = pointer. No easing, duration or spring.
└── no  → RELEASE: a spring seeded with release velocity, or a CSS
          transition for CSS-only parts. Never a keyframe.
```

### Track

- 1:1 means 1:1. Drive position from a motion value or direct `transform` writes; a spring while tracking makes the element lag the finger.
- Write `transform` on the dragged element itself. Updating an inherited CSS variable on a parent restyles every descendant per move and gets slower as content grows.
- No React state per pointer event; use motion values or direct style writes.
- Rubber-band at limits (Motion `dragElastic` near 0.2) instead of stopping dead.

### Release

- Finish with a spring that starts at the gesture's velocity, so a fast fling and a slow nudge land differently.
- Dismiss on distance **or** velocity: past roughly half the travel, or a short fast flick. Read both from `onDragEnd` (`info.offset`, `info.velocity`); distance alone ignores flicks.
- Bounce belongs only after a drag, where force was applied (0.1–0.3). The same surface closed by a button gets none.
- A rejected gesture snaps back quickly; a slow return looks like the UI arguing.

## Stay interruptible

The user can catch a sheet mid-close and drag it back. Springs keep their velocity when retargeted; keyframes restart from zero and cannot be caught. Nothing a gesture can touch uses `@keyframes`: transitions or springs only.

## Linked values

Derive companions from drag progress instead of animating them separately, so they cannot drift apart when the gesture reverses.

```jsx
const y = useMotionValue(0);
const overlayOpacity = useTransform(y, [0, drawerHeight], [1, 0]);

<motion.div
  drag="y"
  style={{ y }}
  dragConstraints={{ top: 0 }}
  dragElastic={0.2}
  dragMomentum={false}
  onDragEnd={(e, info) => {
    if (info.offset.y > threshold || info.velocity.y > 500) dismiss();
    else animate(y, 0, { type: 'spring', duration: 0.5, bounce: 0.2, velocity: info.velocity.y });
  }}
/>
```

`dragMomentum` is on by default, right for a flung card. Turn it off when your own `onDragEnd` spring takes over, as above.

## CSS-only sheets

An unstyled drawer leaves motion to you: `cubic-bezier(0.32, 0.72, 0, 1)` over 500ms (the `--ease-drawer` token) on a full-width edge-attached sheet. A small floating drawer that does not touch an edge reads better near 200ms with a lighter curve such as `cubic-bezier(0.165, 0.84, 0.44, 1)`.

- Open, resize and content crossfade share one timing family.
- Turn the transition off while the finger is down: `.popup[data-swiping] { transition: none; }`.
- Mark interactive children `data-base-ui-swipe-ignore` so pressing them does not start a drag (values `x` or `y` ignore only that axis, for example a horizontally scrolling chip row inside a vertical sheet). Vaul's equivalent is `data-vaul-no-drag`.

## Spatial consistency

An element dismisses along the axis it entered on: a toast that rises from the bottom swipes away downward. Enter and exit sharing a vector makes the gesture discoverable without instruction.

## Hold gestures are asymmetric

Hold-to-confirm visualises elapsed time, so the hold phase uses `linear`; any other curve misreports how much is left. Release before completion snaps back fast with ease-out. Slow deliberate phase, instant cancel; symmetric timing is a bug.

## Touch checklist

- Test on a real phone over the LAN IP; trackpad simulation hides touch behaviour, and a 120Hz screen shows roughness 60Hz hides.
- Targets at least 44×44px; widen small ones with an invisible `::before` hit area, not layout.
- `touch-action` matching the drag axis (`pan-x` for a vertical drag) so native scroll does not fight it.
- Hover effects behind `@media (hover: hover) and (pointer: fine)`.

## Reduced motion

Tracking stays: the user produces that motion. Remove momentum flings, bounce and decorative extras; settle with a short opacity or position change.

## When it still feels wrong

A spring that feels off usually wants more damping. A gesture that stutters is a performance problem: check the Track rules, then `reference/performance.md`. For a feeling you cannot name, record it and step through frames.
