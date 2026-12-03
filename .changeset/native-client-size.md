---
'@react-three/fiber': patch
---

Native: report the canvas `clientWidth`/`clientHeight` in points instead of drawing buffer pixels. Touch locations are in points, so controls such as `OrbitControls` and `MapControls`, which divide touch deltas by the client size, panned and rotated `PixelRatio` times too slowly. Apps that compensated by raising `rotateSpeed` or `panSpeed` on those controls will now see them move `PixelRatio` times faster and should remove the workaround.
