---
'@react-three/fiber': patch
---

Fit a replacement camera to the current size. Swapping the root camera at an unchanged size (as `makeDefault` does) triggered no resize, so the new camera kept the aspect or frustum it was constructed with — a perspective camera built with `aspect: 0` stayed at 0. A non-manual camera that becomes the root camera is now fitted to the current size, as a resize would.
