---
'@react-three/eslint-plugin': patch
---

`no-clone-in-loop` now reports only `.clone()` calls. It matched any identifier named `clone` under a member expression, so a frame loop that iterates `for (const clone of clones)` and writes `clone.position.set(...)` was reported even though nothing is cloned.
