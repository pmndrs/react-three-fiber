---
'@react-three/fiber': patch
---

Stop calling a capturing parent twice per event. When a `group` captured the pointer and the pointer moved over one of its children, the group got the fresh hit through bubbling and then the intersection stored at capture time, so `onPointerMove` ran twice and the second call reported the `pointerdown` point. A capture intersection is now only added for targets no fresh hit already reaches.
