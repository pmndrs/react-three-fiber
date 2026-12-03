---
'@react-three/fiber': patch
---

Run every `useFrame` subscriber exactly once when a subscriber advances another root. The frame loop kept the current subscriber list in a module-level variable, so a `useFrame` that called `advance` on a second root replaced it mid-iteration: the first root's remaining subscribers were skipped or the second root's ran twice. The loop now keeps that list, and the root state it renders, in locals, which also stops it from retaining the last rendered root after that root unmounts, so a disposed canvas and renderer can be garbage collected.
