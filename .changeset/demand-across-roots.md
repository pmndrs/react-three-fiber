---
'@react-three/fiber': patch
---

Keep a demand canvas rendering when another canvas requests a frame for it from `useFrame`. Previously, the request could be lost if the render loop had already visited that canvas.
