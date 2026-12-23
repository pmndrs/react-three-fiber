---
'@react-three/fiber': patch
---

Let portals follow parent state they inherit when it changes after they mount. A portal kept its first copy of the parent's `camera`, `controls` and other fields, so after a default camera was set, `useThree` and `useFrame` inside the portal still returned the old one and pointer events were raycast from it. Fields passed through the `state` option or set from inside the portal are still never overwritten. Ports the fix from v10.
