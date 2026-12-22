import type { Transition } from 'motion/react';

// One motion vocabulary for the kinetic primitives (motion/react side). Mirror of the Expo tokens in
// apps/leclap-expo/src/styles/motion.ts: same names, same values, so web and mobile feel like one hand
// made them. Durations are in SECONDS here (motion/react's unit; Expo counts ms); the CSS side reads
// the `--dur-*` tokens in index.css. No spring literal lives anywhere else in the builder.
export const kineticMotion = {
  duration: {
    // Progress ticks and value read-outs.
    instant: 0.12,
    // State and colour changes, panel content swaps, chevrons.
    fast: 0.2,
    // Overlay and backdrop fades, small entrances.
    base: 0.28,
    // Page-level entrances only.
    slow: 0.38,
    // The compile ring and side-panel entrance.
    ring: 0.36,
  },
  // Delay between successive words in a KineticHeading reveal (seconds).
  stagger: 0.06,
  // The CSS curves as motion/react cubic-bezier tuples (Expo: Easing.bezier with the same points).
  ease: {
    // --ease-out-expo: the default UI transition.
    outExpo: [0.16, 1, 0.3, 1],
    // --ease-smooth: colour and opacity cross-fades.
    smooth: [0.4, 0, 0.2, 1],
    // Exits: about 0.6 to 0.8x the entrance, accelerating out of the way.
    in: [0.4, 0, 1, 1],
  },
  spring: {
    // Every press. Damping ratio ≈ 0.98: critically damped, so the dip settles without a wobble and a
    // second press can take over mid-flight.
    tap: { type: 'spring', stiffness: 500, damping: 34, mass: 0.6 } satisfies Transition,
    // Bottom sheets coming in, and the snap-back after a drag that did not dismiss. Ratio ≈ 0.89.
    sheet: { type: 'spring', stiffness: 320, damping: 32, mass: 1 } satisfies Transition,
    // FLIP and layout moves after a drag (cards making room, a card landing). Ratio ≈ 0.79: the drag
    // carried momentum, so a hint of settle is earned here and nowhere else.
    reorder: { type: 'spring', stiffness: 700, damping: 42, mass: 1 } satisfies Transition,
    // Entrances driven by motion/react.
    enter: { type: 'spring', stiffness: 180, damping: 20, mass: 0.8 } satisfies Transition,
    // Scrubbing the playhead.
    playhead: { type: 'spring', stiffness: 120, damping: 25, mass: 1 } satisfies Transition,
  },
} as const;
