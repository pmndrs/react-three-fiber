---
'@react-three/fiber': patch
---

Mount the scene as soon as an async renderer is ready. `Canvas` waited for an async `gl` factory, such as a `WebGPURenderer` that awaits `init()`, inside a Suspense boundary with a `null` fallback, so react-dom held the retry for its 300ms fallback throttle and `onCreated` and the scene arrived up to 300ms after the renderer resolved. `Canvas` now re-renders from the renderer's promise with no boundary (#4063). Ports the fix from v10.
