---
'@react-three/fiber': patch
---

Preserve frames requested with `invalidate()` from `addAfterEffect` or `addTail` when a demand canvas finishes rendering. Previously, the loop could go idle with a frame still pending until another interaction.
