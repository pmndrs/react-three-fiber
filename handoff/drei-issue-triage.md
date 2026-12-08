# pmndrs/drei open-issue triage, for 11.0.0-beta.1

Read-only pass over all 85 open issues. Nothing was commented, closed, labelled or edited on GitHub.

- Code read: `origin/v11-working` at `c9883c4c` (merge of #2916), in a detached worktree.
- Published state: npm `alpha` is `11.0.0-alpha.8` (tag `v11.0.0-alpha.8`, 2026-12-03). Its `exports` has the seven entries and its peers are `@react-three/fiber >=10.0.0-alpha.6`.
- "Unpublished" means merged to `v11-working` after alpha.8: #2909 (`797f28d3`), #2910 (`7faed441`), #2911 (`6c072a2d`), #2916 (`c9883c4c`).
- To check publication I diffed file content at `v11.0.0-alpha.N` tags with `git show` or `git grep`. I did not rely on `git tag --contains`, because the `alpha` branch has duplicated squash history.
- Nothing was run (no tests, no builds, no GPU). Every "FIXED" is a code reading plus the commit and changelog, not a run.
- File and line numbers are for `c9883c4c`.

Counts: FIXED 12, DONE 7, OBSOLETE 1, DUPLICATE 0, NOT-DREI 1, STALE-UNCLEAR 3, OPEN-BETA 8, OPEN-LATER 53. Total 85.

---

## FIXED (12)

Seven are fixed but unpublished, so they ship with beta.1. Five are already in an alpha.

### Fixed, unpublished (merged after alpha.8)

**#2905 MeshTransmissionMaterial imports from three/src**
- Reason: the WebGPU material now imports `PhysicalLightingModel` from `three/webgpu`.
- Evidence: `src/webgpu/Materials/MeshTransmissionMaterial/MeshTransmissionMaterial.tsx:16` is `import { MeshPhysicalNodeMaterial, PhysicalLightingModel } from 'three/webgpu'`. A grep for `three/src` in `src/` finds only a comment in `BakeShadows.tsx`. Commit `7faed441` (#2910, "MeshTransmissionMaterial import (#2906)"). Changelog: "MeshTransmissionMaterial no longer bundles a second copy of three's nodes (#2905)".
- Unpublished.
- Closing comment: "Thanks for the bundle-size measurement. The WebGPU `MeshTransmissionMaterial` now imports `PhysicalLightingModel` from `three/webgpu` instead of `three/src/...`, so it no longer drags in a second copy of the node code. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2897 webgpu `<Line>` leaks memory on three 0.185-0.186**
- Reason: `Line` now disposes the replaced geometry and material in separate effects. The "let GC handle it" comment is gone.
- Evidence: `src/webgpu/Geometry/Line/Line.tsx:112-115` has the comment "leaving them to GC leaks (#2897)", then `useEffect(() => () => lineGeom.dispose(), [lineGeom])` and `useEffect(() => () => lineMaterial.dispose(), [lineMaterial])`. The legacy `Line` got the same change. Commit `7faed441` (#2910, "replaces #2898 and #2893; fixes #2897 and #2771").
- Unpublished.
- Not run: I did not measure on three 0.185.1. The reporter's repro would be the check.
- Closing comment: "Thanks for the detailed table and repro. The WebGPU `Line` now disposes the geometry it replaces when `points` change, and the material when it's replaced or on unmount, so three 0.185/0.186 no longer retain them. This is on `v11-working` and ships in 11.0.0-beta.1; if you still see growth on 0.185.1 with the beta, please reopen with the repro."

**#2884 RenderCubeTexture/RenderTexture show an empty buffer under `frameloop="demand"` or `frames={1}`**
- Reason: the capture counter is a ref, and the buffer just written is the one displayed. `RenderTexture` no longer ping-pongs.
- Evidence:
  - `src/core/Portal/RenderCubeTexture/RenderCubeTexture.tsx:322-345`: `const count = React.useRef(0)`, then `displayTextureRef.current = writeFbo.texture` with the comment "Showing the other buffer lagged a frame: with frames={1} or frameloop="demand" the only capture was never displayed (#2884)".
  - `src/core/Portal/RenderTexture/RenderTexture.tsx:5` ("One target, no ping-pong") and `:160` (`count` is a ref).
  - The legacy `RenderCubeTexture` uses a ref counter too (`:144`).
  - Stories added: `RenderCubeTexture.stories.tsx:65` ("Render state: frames={1}") and `:72` (`frameloop="demand"`).
  - Commit `797f28d3` (#2909).
- Unpublished.
- Closing comment: "Fixed. `RenderCubeTexture` and `RenderTexture` now display the capture that was just written, so `frames={1}` and `frameloop="demand"` show the right image, and a finite `frames` no longer restarts when the component re-renders. Stories cover both cases. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2876 `setRenderTarget(null)` after offscreen passes drops the caller's render target**
- Reason: all listed sites now save and restore the bound target, cube face and mip level through `withRenderTarget`.
- Evidence: `src/utils/renderState.ts` (new). `withRenderTarget` is used in `useDepthBuffer` (core and webgpu), `Caustics`, `MeshPortalMaterial`, `MeshTransmissionMaterial`, `AccumulativeShadows`, `ContactShadows`, `MeshReflectorMaterial`, `RenderTexture` and the legacy twins. The only remaining `setRenderTarget(null)` in `src` is `src/legacy/Materials/MeshPortalMaterial/MeshPortalMaterial.tsx:545`. It has a comment, and its only caller, the SDF layout effect, restores with `withRenderTarget`, which is the "say why" option the issue allowed. `.storybook/renderStateProbe.tsx` is a probe that binds a cube target before each update job and fails if it is gone before the root render. Commit `797f28d3` (#2909).
- Unpublished.
- Closing comment: "Fixed. The offscreen passes in `useDepthBuffer`, `Caustics`, `MeshPortalMaterial`, `MeshTransmissionMaterial`, `AccumulativeShadows`, `ContactShadows`, `MeshReflectorMaterial` and `RenderTexture` (legacy and WebGPU) now restore the render target, cube face and mip level that were bound instead of resetting to the canvas. A probe story checks it. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2867 Html: React 19 StrictMode "Attempted to synchronously unmount a root"**
- Reason: the root teardown is deferred out of the commit and cancelled when StrictMode replays the effect.
- Evidence: `src/core/UI/Html/Html.tsx:266-284`. A `pendingUnmount` ref plus `setTimeout(() => currentRoot.unmount(), 0)`, cleared when the effect re-runs. `test/browser/Html.test.tsx:112` fails the test on the message `synchronously unmount a root`. Commit `7faed441` (#2910, "Html defers DOM root teardown outside React commits (#2895)").
- Unpublished.
- Closing comment: "Fixed. `Html` now defers unmounting its DOM root until React has finished committing, and cancels the pending unmount when StrictMode replays the effect, so the warning is gone. A browser test covers StrictMode, remounts and portal moves. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2842 Environment gainmap loading throws on WebGPU**
- Reason: `useEnvironment` takes `GainMapLoader` and `HDRJPGLoader` from `#drei-platform`, which resolves to `@monogrid/gainmap-js/webgpu` in the WebGPU builds.
- Evidence:
  - `src/core/Staging/useEnvironment/useEnvironment.tsx:14`.
  - `src/utils/drei-platform-webgpu.ts:34` (`from '@monogrid/gainmap-js/webgpu'`) versus `drei-platform.ts:36` (the WebGL one).
  - `package.json` has `"@monogrid/gainmap-js": "^3.2.0"`.
  - The installed 3.7.4 in the clone's `node_modules` has a `./webgpu` export and `decode.webgpu.js`.
  - Commit `7faed441` (#2910, "Gainmap files load with the WebGPU loaders (#2860)").
- Unpublished.
- Closing comment: "Fixed. On WebGPU builds `Environment` now uses `@monogrid/gainmap-js/webgpu` loaders (minimum 3.2.0), so gainmap `.jpg` files no longer hit `readRenderTargetPixels is not a function`. `/legacy` keeps the WebGL loaders. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2783 `<Html />` positioning drifts at odd canvas sizes**
- Reason: in transform mode the half sizes now come from the wrapper size, so the translate and the perspective origin agree.
- Evidence: `src/core/UI/Html/Html.tsx:387-405` (`widthHalf = elWidth / 2`) and `transformOrigin: '0 0'` at `:298` and `:317`. `test/browser/Html.test.tsx:171` is "a transformed label stays on its projected position when the canvas width is odd" at 301x301. Commit `c9883c4c` (#2916). Changelog: "Html transform stays on its projected position at odd canvas sizes (#2783)".
- Unpublished.
- Closing comment: "Fixed. The outer translate and the wrapper's perspective origin were rounded separately; both now derive from the wrapper size, so odd canvas widths and heights no longer shift a `transform` Html. Thanks @kchong0702 for the analysis in #2913. A browser test at 301x301 covers it. It's merged on `v11-working` and ships in 11.0.0-beta.1."

**#2275 GizmoViewcube side selection ends at a weird angle**
- Reason: the tween now snaps to the exact target rotation on its last frame. The changelog shows the symptom (view rotated by up to 88.6 degrees at the poles) came from the residual offset.
- Evidence: `src/core/Gizmos/gizmo/GizmoHelper.tsx:150-160` has `q1.copy(q2); applyTweenRotation(delta)` with a comment about the orbit pole. Commit `7faed441` (#2910, "GizmoHelper tween lands exactly on target (#2763)").
- Unpublished.
- Uncertain: I read the code and the commit's own measurement, not a repro. The reporter's note about damping is not explicitly addressed. Ask for a retest on beta.1.
- Closing comment: "The top and bottom views ended at an odd angle because the camera tween stopped slightly short of the target, right on the orbit pole, so `OrbitControls` re-derived a random azimuth. The last tween frame now lands exactly on the target (#2763), which is merged on `v11-working` and ships in 11.0.0-beta.1. Please retest on the beta and reopen if you still see it."

### Fixed, already published

**#2871 Components still read the deprecated `state.gl`**
- Reason: no non-legacy source reads `state.gl` any more, and neither does legacy.
- Evidence: a word-boundary grep for `gl` in `src/**/*.ts(x)` outside stories and tests finds only `Splat.tsx`'s own `shared.gl` field and `gl?:` props on `BlurPass`. `useTexture.tsx:35` and `AdaptiveDpr.tsx:16` use `state.renderer`. Commit `5a417afe` (#2878, "also moved deprecated `state.gl` reads to `state.renderer`", 97 `src/` files).
- Published in 11.0.0-alpha.8. The reporter checked alpha.7 / `fbd5b12`.
- Closing comment: "Fixed in 11.0.0-alpha.8. r3f alpha.6 support (#2878) moved every `state.gl` read in `core`, `webgpu`, `external` and `experimental` to `state.renderer`, including `useTexture`, `Clouds` and `AdaptiveDpr`, so a WebGPU `Canvas` no longer needs the `set({ gl: renderer })` workaround."

**#2578 `KeyboardControls` `onChange` keeps a stale closure**
- Reason: `onChange` is in the effect's deps.
- Evidence: `src/core/Controls/KeyboardControls/KeyboardControls.tsx:161` is `}, [domElement, key, onChange])`. Commit `108e0216` (#2678). Checked at tags: alpha.5 has `[domElement, key]`, alpha.6, 7 and 8 have `[domElement, key, onChange]`.
- Published since 11.0.0-alpha.6.
- Closing comment: "Fixed in 11.0.0-alpha.6. `onChange` is now part of the effect's dependency list, so the callback you pass is always the latest one."

**#2656 `useVideoTexture()` pulls in 1.3MB HLS code**
- Reason: `hls.js` is now a type-only import plus a dynamic `import('hls.js')` used only for HLS sources.
- Evidence: `src/core/Textures/VideoTexture/VideoTexture.tsx:7` is `import type Hls from 'hls.js'`, and `:14-16` is `_HLSModule ??= await import('hls.js')`. At `v11.0.0-alpha.1` line 7 was still the static value import `import { type default as Hls, Events } from 'hls.js'`; the type-only form first appears in alpha.6 (commit `ab23b230`). The local `dist/index.mjs` also shows only the dynamic import.
- Published since alpha.6.
- Caveat: the maintainer's idea of a separate `useHLSTexture` is optional follow-up. It should be a new issue, not a reason to keep this one.
- Closing comment: "In v11 `hls.js` is only imported as a type at module level and loaded with a dynamic `import()` when an `.m3u8` source is used, so it is no longer in the initial bundle for people who don't stream HLS (11.0.0-alpha.6 and later). If you still see it in your entry chunk with the latest alpha, please reopen with a build report."

**#2407 CameraControls events not supported by the wrapper**
- Reason: the wrapper exposes `onSleep`, `onRest`, `onWake`, `onUpdate`, `onTransitionStart`, `onControlStart`, `onControl` and `onControlEnd`.
- Evidence: `src/external/Controls/CameraControls/CameraControls.tsx:30-49` (props) and `:186-215` (`addEventListener('rest' | 'sleep' | 'wake' | 'update' | ...)`). Present at tags alpha.1, alpha.5 and alpha.8.
- Published since alpha.1.
- Closing comment: "v11's `CameraControls` wrapper exposes the full event set: `onSleep`, `onRest`, `onWake`, `onUpdate`, `onTransitionStart`, `onControlStart`, `onControl` and `onControlEnd`, alongside the deprecated OrbitControls-style `onStart`/`onEnd`/`onChange`. Available since 11.0.0-alpha.1."

---

## DONE (7)

**#2889 Cut 11.0.0-alpha.8**
- Reason: alpha.8 is published with the checklist's properties.
- Evidence: `npm view @react-three/drei dist-tags` gives `alpha: 11.0.0-alpha.8`. `npm view @react-three/drei@11.0.0-alpha.8 exports` has `. ./core ./legacy ./native ./webgpu ./external ./experimental`, which is all seven. Peers are `@react-three/fiber >=10.0.0-alpha.6`, `react >=19.0 <19.4`, `three >=0.185`. The GitHub release `v11.0.0-alpha.8` is dated 2026-12-03.
- Caveat: the "Known red checks" (Chromatic quota, Vercel corepack) are not re-verified here. #2916's title says Yarn was committed for Vercel.
- Closing comment: "11.0.0-alpha.8 was published on 2026-12-03 with all seven entries and the r3f alpha.6 peer range. The contributor PRs listed here were landed or closed (#2874 followed in #2911), so I'm closing this checklist; the beta cut is tracked separately."

**#2875 Storybook and headless story run use WebGL aliases with the WebGPU renderer**
- Reason: Storybook and Vitest now pick the alias set per build.
- Evidence: `.storybook/main.mts:15-28` (`DREI_RENDERER`, `'#three': 'three/webgpu'` for the WebGPU build). `tsconfig.webgpu.json` exists and `yarn typecheck` runs both configs. `yarn test:stories` and `yarn test:stories:legacy` are in `package.json:90-91`. The "Platform target" assertion story is at `src/core/Portal/Fbo/Fbo.stories.tsx:88`. Commit `94d9b9f5` (#2881).
- Published in 11.0.0-alpha.8.
- Closing comment: "Fixed in 11.0.0-alpha.8. Storybook and the headless story run now choose the platform aliases per build (`DREI_RENDERER=webgpu|legacy`, default WebGPU), `yarn typecheck` checks core under both alias sets, and a `Portals/Fbo > Platform target` story fails if they drift. Thanks @Karine91 for spotting it."

**#2844 Bump Playwright and remove the WebGPU error allowlist**
- Reason: Playwright is `^1.63.0` and the allowlist is gone.
- Evidence: `package.json:127` is `"@playwright/test": "^1.63.0"`. `.storybook/gpuErrors.ts` no longer contains `KNOWN_ENVIRONMENTAL_GPU_ERRORS`. Commit `7faed441` (#2910, "Playwright upgrade, WebGPU error allowlist removed (#2866)").
- Unpublished (test tooling only).
- Closing comment: "Done in #2866 (landed on `v11-working` via #2910). Playwright is now `^1.63.0`, so its Chromium parses three's mipmap WGSL, and the `KNOWN_ENVIRONMENTAL_GPU_ERRORS` allowlist is removed: with `DREI_STRICT_GPU=1` any uncaptured WebGPU error fails the story."

**#2843 16 legacy stories run WebGL-only components on the WebGPU renderer**
- Reason: every `src/legacy` story file either pins `limitedTo="legacy"` or goes through `PlatformSwitch`.
- Evidence: a per-file check of `src/legacy/**/*.stories.tsx` shows each has `limitedTo` or `PlatformSwitch`. Examples: `Stars`, `ShadowAlpha`, `AccumulativeShadows`, `ContactShadows`, `Image`, `shaderMaterial` and `Text` are `limitedTo`. `MeshDistortMaterial`, `MeshWobbleMaterial` and `SpotLight` use `parameters.limitedTo` on the direct-import stories. The others are `PlatformSwitch`-only. Commit `7faed441` (#2910, "WebGL-only legacy stories limited to the legacy renderer (#2879)").
- Unpublished (story tooling only).
- Uncertain: this is a per-file grep, not a per-story audit. The changelog says seven files had unguarded stories. The issue's "16" was counted per story.
- Closing comment: "Done in #2879 (landed on `v11-working` via #2910): the legacy stories that import GLSL or `onBeforeCompile` components directly are now pinned with `limitedTo="legacy"` and the `legacyOnly` tag, and the rest go through `PlatformSwitch` so both implementations are exercised."

**#2801 Stories for the 9 converted WebGPU components that have none**
- Reason: all nine have stories.
- Evidence: `ContactShadows`, `ConvolutionMaterial`, `DiscardMaterial`, `GradientTexture`, `Image`, `Outlines`, `Trail`, `Wireframe` and `WireframeMaterial` each have a `*.stories.tsx` under `src/webgpu/...`. Merge commit `730ee98a` (#2801). `component-status.json` now reports `webgpuExercised: 29` of 30. The remaining gap, `SpotLightMaterial`, was moved to #2663.
- Published in 11.0.0-alpha.8.
- Closing comment: "All nine stories (15 in total) landed and ship in 11.0.0-alpha.8. The three bugs they found were filed separately (#2813, #2814, #2815). Stories for the not-yet-finished components live in their own issues, so this one is complete."

**#2639 Missing KTX2 support for GLTF loading**
- Reason: `useGLTF` takes `{ ktx2: true | '<path>' }` and uses one shared KTX2Loader.
- Evidence:
  - `src/core/Loaders/useGLTF/useGLTF.tsx:21-33` (`ktx2` option), `:156` (loader extensions) and `:189` (`useGLTF.preload` queues via `KTX2LoaderService.onReady` until a renderer is registered).
  - `src/utils/KTX2LoaderService.ts` (singleton, deferred `detectSupport`, HMR-safe).
  - Commit `ab23b230` (#2667).
  - Content check: `KTX2LoaderService` is absent from `useGLTF.tsx` at alpha.5 and present at alpha.7 and alpha.8.
- Published since alpha.7.
- Closing comment: "Shipped in 11.0.0-alpha.7. `useGLTF(path, { ktx2: true })` (or a transcoder path string) uses a single shared `KTX2Loader`, so there's no 'multiple active loaders' warning, and `useGLTF.preload(path, { ktx2: true })` works before the Canvas mounts: it queues until a renderer registers and then runs `detectSupport`."

**#2601 Remove CodeSandbox CI**
- Reason: the CodeSandbox CI configuration was removed.
- Evidence: commit `6a89ee37` (2026-08-05, "chore(ci): remove CodeSandbox configuration") deleted `.codesandbox/ci.json`. There is no `.codesandbox` in `origin/master` or in the `v11.0.0-alpha.6` and `v11.0.0-alpha.8` trees. `.github/workflows/` has only chromatic, docs, pkg-size and release.
- Published (tree-level).
- Closing comment: "Done. The CodeSandbox CI configuration was removed (`6a89ee37`), and the repo's own CI covers build and tests."

---

## OBSOLETE (1)

**#2709 `SayCheese` ignores `pauseAt` (hardcoded 5s)**
- Reason: the component no longer exists on v11 and the issue is storybook-only tooling.
- Evidence: `git grep -il saycheese` finds nothing in `.storybook` or `src` at `v11.0.0-alpha.6`, `alpha.7`, `alpha.8` or `v11-working`. The freeze logic is now `SchedulerPause` in `.storybook/Setup.tsx` (frame-counted, commit `87919546` #2885, in alpha.8). It has no timer.
- Caveat: PR #2710 is still open against `master`, where `SayCheese` may still exist. I did not check master's `Setup.tsx`.
- Closing comment: "`SayCheese` no longer exists on v11. Storybook's animation freeze was replaced by a frame-counted `SchedulerPause` (#2885), which has no hardcoded timeout, and this was only ever Storybook/Chromatic tooling. Closing as obsolete; thanks for the report."

---

## DUPLICATE (0)

None found. #2745 describes itself as the third iteration of #1588 / #708 / #171 (closed), but it is still valid, so it stays open as the canonical report (see OPEN-BETA).

---

## NOT-DREI (1)

**#2761 OrbitControls with react native**
- Reason: the freeze comes from r3f's React Native `Canvas` pointer bridge, and `OrbitControls` is not exported from drei's native entry in v11.
- Evidence:
  - The detailed diagnosis in the comment by goncharov-artur: RN `PanResponder` delivers two `pointerdown`s but only one release, so `three-stdlib`'s pointer array goes stale and the `default: STATE.NONE` branch kills the controls. The fix is in `@react-three/fiber`'s native `Canvas`. I did not re-verify it against r3f's source.
  - `src/native/index.ts:5-20` lists `OrbitControls` among the excluded components ("requires DOM pointer events not available on React Native"). v11 also dropped `three-stdlib`.
- Closing comment: "Thanks for the report, and thanks @goncharov-artur for the trace. The two-finger freeze comes from how `@react-three/fiber`'s native `Canvas` maps React Native touches to pointer events (two `pointerdown`s, one release), not from drei, so it needs to be fixed there. drei's `/native` entry doesn't export `OrbitControls` in v11. As a workaround, drive dolly with a `react-native-gesture-handler` pinch calling `controls.dollyIn()`/`dollyOut()`. Closing here; please file it on the r3f repo if you want it tracked."

---

## STALE-UNCLEAR (3)

For these I would ask for a repro on the beta rather than close silently.

**#2381 useGLTF with createPortal causes "maximum update depth"**
- Reason: reported on three 169 / r3f 8.17 / drei 9.114; the reporter wasn't sure it was drei vs r3f; no maintainer response.
- Checked: v11's `useGLTF` is a thin `useLoader` wrapper (`useGLTF.tsx:156`) with no state of its own, so a loop would most likely come from r3f `createPortal` + suspense. I did not run the sandbox.
- Suggested comment: "This was reported against r3f 8 / drei 9. v11's `useGLTF` is a plain `useLoader` wrapper, so if this still happens on r3f 10 it likely belongs in the r3f repo. Could you retest with 11.0.0-beta.1 and, if it still loops, open it on `react-three-fiber` with a minimal repro?"

**#2382 MeshRefractionMaterial shader error / context loss on some devices**
- Reason: hardware-specific. The first error is `getShaderPrecisionFormat` returning null, which means a lost or failed WebGL context (an Intel HD D3D9 / iOS Safari crash report), and users linked it to BVH building. No repro on a known device.
- Checked: the report is against drei 9.122 / three 0.174. A WebGPU `MeshRefractionMaterial` exists on v11 and is unverified on a GPU (#2662). The one workaround in the thread is a serialized `three-mesh-bvh`.
- Suggested comment: ask for a retest on the beta (WebGL via `/legacy` and WebGPU via `/webgpu`) and device details.

**#2448 MeshTransmissionMaterial causes render failure in VR**
- Reason: three 175 / r3f 9 / XR. I cannot test without a headset. The maintainer's comment: "incredibly difficult to debug", may just document that it's not supported in XR.
- Checked: nothing in the legacy or WebGPU `MeshTransmissionMaterial` mentions XR. Both render the scene into their own target.
- Suggested comment: ask for a retest with v11 and `@react-three/xr`, or turn it into a docs note.

---

## OPEN-BETA (8)

These are valid on v11-working and either broken on the v11 surface or a beta-quality gap. Sizes: S = under a day, M = a few days, L = a week or more.

**#2818 Four root-exported components are classified agnostic but are WebGL-only** (size M-L, human-only for the shaders)
- Valid: the audit guard exists (`bef94037`, in alpha.8), but the components themselves are unchanged.
  - `core/Helpers/PointMaterial/PointMaterial.tsx:12-13` still patches `onBeforeCompile` and reads `renderer.capabilities`.
  - `experimental/Effects/Outlines/Outlines.tsx:3,9,61` is still a GLSL `shaderMaterial` writing `gl_FragColor`, and it is what the root entry exports.
  - `external/Geometry/Splat` is still GLSL with `gl: WebGLRenderer` (`Splat.tsx:36,249`).
  - `component-overrides.json` marks PointMaterial, Outlines and Splat as `todo`.
- In flight: PR #2907 (targets `v11-working`, "Points and PointMaterial on WebGPU (#2818)", 25 files, mergeable_state dirty). It covers Points/PointMaterial only.
- Need: a TSL `PointMaterial` (#2907), a decision on Outlines (the root entry needs a TSL version or a clear error), and a written `wont-port` plus runtime error for Splat. Preload (item 4) is already done (#2809).

**#2803 Don't ship broken: stub every WebGPU component that doesn't work** (size M)
- Valid: the shared stub helper does not exist (`src/utils/` has no such file; no `warnOnce` stub in `src`). The five `wont-port` reasons (`Effects`, `AsciiRenderer`, `shaderMaterial`, `useBoxProjectedEnv`, `ShadowAlpha`) still live only in `component-overrides.json`. `devDocs/MIGRATION_V10_TO_V11.md` mentions `Stars` but has no stub list. `SoftShadows.stub.tsx` was deleted (#2664).
- Need: decide the beta policy for PointMaterial, Outlines, Splat and Text (broken or absent on the default WebGPU entry), then add the helper and the migration-guide list.
- Beta relevance: the maintainer's own acceptance criterion is "no component reachable from /webgpu renders incorrectly".

**#2812 The docs generator skips src/legacy and src/webgpu** (size M)
- Valid: `scripts/docs-config.js:31` is still `export const tiers = ['core', 'web', 'external', 'experimental']`. Only a collision guard landed (#2894, unpublished): "This is a safeguard only; renderer-specific discovery and the shared-page model remain unchanged." `component-status.json` shows 48 of 144 components documented.
- Need: pick one of the three page models in the issue (the issue prefers one page per component with both renderers) and implement it. Milestone is "beta.1 - Surface & Docs".

**#2588 Update Text for WebGPU Support** (size L, or a documented gap)
- Valid: `Text` is only in `src/legacy/UI` (the root `src/index.ts` exports `core`, `external` and `experimental`, none of which has it). `/webgpu` does not export `Text`. `component-overrides.json` marks `Text` as `todo`, tracked via `@pmndrs/glyph` (not yet a dependency in `package.json`).
- Need: integrate `@pmndrs/glyph`, or ship beta.1 with `Text` documented as legacy-only and WebGPU users pointed to `troika-three-text` / `glyph` directly.

**#2745 TrackballControls do not work with `frameloop="demand"`** (size S)
- Valid: `src/core/Controls/TrackballControls/TrackballControls.tsx:47` runs `controls.update()` only inside a frame, and `:59` only invalidates in a `change` handler. In three 0.185.1's `TrackballControls.js` `change` is dispatched only from `update()` (lines 358, 370 and 404) and `update()` is called only from `handleResize()`. So no pointer input can start the chain. The v11 component still uses three's core `TrackballControls`, so the old stdlib diagnosis still applies.
- In flight: PR #2756 (master) fixes it. It will need porting to the v11 path.
- Need: call `invalidate()` from the pointer events (or `update()` and invalidate on `pointermove`) and add a demand-mode story.

**#2374 GizmoHelper ViewCube camera drifts when the target isn't at the origin** (size S)
- Valid: `src/core/Gizmos/gizmo/GizmoHelper.tsx` assigns `focusPoint.current` from `onTarget` or the controls target at `:108-112`, but then uses the module-level `target` (`:34`, `new Vector3()`, never written) for `radius.current = mainCamera.position.distanceTo(target)` (`:113`) and `targetPosition...add(target)` (`:119`). So the radius is measured to the world origin and the tween drifts for any target elsewhere.
- Need: use `focusPoint.current` at `:113` and `:119` (and add a story with an off-origin target).

**#2251 SpriteAnimator shows nothing with `textureImageURL` alone** (size S)
- Valid: `src/core/Helpers/SpriteAnimator/SpriteAnimator.tsx:315` runs `loadJsonAndTexture(textureImageURL, textureDataURL)` only `if (textureImageURL && textureDataURL)`. The image-only path (reporter's snippet and the later comment "the `textureImageURL` prop does nothing") never loads. `useSpriteLoader`'s `loadJsonAndTexture` takes an optional `jsonUrl` and has a no-JSON path using `numberOfFrames`. The guard came in with the static-images PR (`bc966ecf`, #2141), as the reporter suspected. The stories only exercise the image-plus-JSON path (`SpriteAnimator.stories.tsx:92`).
- Need: relax the guard to `textureImageURL` and add an image-only story. Not run.

**#2899 Wrong calculation of `fitHeightDistance` in Bounds** (size S)
- Valid: `src/core/Staging/Bounds/Bounds.tsx:135` is still `maxSize / (2 * Math.atan((Math.PI * perspCam.fov) / 360))`. `Math.atan` should be `Math.tan`. The same code is in alpha.1 through alpha.8.
- In flight: PR #2900 (master) is a one-line `atan` to `tan` change.
- Note: the comment in the issue points out the change tightens the framing of existing scenes (box depth is not accounted for). Document it in the changelog, or add the depth term.

---

## OPEN-LATER (53)

Format: number, title, status and evidence. Sizes in brackets where useful.

### WebGPU parity and verification (need a real GPU or shader authorship)

**#2665 Bake Shadows**
- The WebGPU port is in alpha.7/8 (`7ea0e191`) and has a story. It is still unverified on hardware: `Setup` sets `frameloop: 'never'` under test, so the freeze logic never runs there.
- The maintainer's own comment (2026-09-07): "Stays open until someone opens the story on real hardware and sees the shadow stop updating."
- The bot's "resolved in 11.0.0-alpha.7" comment is misleading (the maintainer says so). The label `released on @alpha` is the same.
- [S: one manual check]

**#2660 MeshDiscardMaterial has no WebGPU implementation**
- The premise is now false: `src/webgpu/Materials/MeshDiscardMaterial/MeshDiscardMaterial.tsx` exists, is exported (`src/webgpu/Materials/index.ts:11`) and has a story (alpha.8, `2d9f7f5b`).
- Left open for the same reason as #2665 (maintainer: "Stays open until verified").
- Stale detail: `src/native/index.ts` does not list `MeshDiscardMaterial` (`yarn generate:native`).
- [S]

**#2659 Accumulative Shadows**
- The WebGPU version exists, plus a story (`AccumulativeShadows.stories.tsx`) and exported context types. Whether it is correct on a real GPU is unverified; the maintainer's "something isn't right" was never resolved.
- [M, human-only]

**#2661 MeshReflectorMaterial**
- The WebGPU version samples blur in the shader (`MeshReflectorMaterialClass.tsx:103-111`, `blurRadius` uniform), so the "no blur at all" claim in the comment is not exactly true. `hasBlur` is still computed and unused (`MeshReflectorMaterial.tsx:83`).
- There is no co-located WebGPU story, and the legacy "I think I broke legacy too" is unverified.
- [M, human-only]

**#2662 MeshRefractionMaterial**
- The WebGPU material exists and is rendered only via the legacy `PlatformSwitch` story. It needs a parity story and a visual check on a GPU.
- [M, human-only]

**#2663 SpotlightMaterial**
- The WebGPU `SpotLightMaterial` is the one WebGPU component not exercised by any story (`component-status.json`: `exercised: false`).
- [M, human-only]

**#2664 SoftShadows**
- The WebGPU implementation is live (`SoftShadows.tsx` + `PCSSShadowNode.ts`) and is rendered only through the legacy story's `PlatformSwitch`. It needs its own story and a visual check.
- [S-M]

**#2654 Transmission Material in TSL**
- Not at parity by construction: `MeshTransmissionMaterial.tsx:309` ("TODO: Copy iridescence setup if needed for visual parity") and `:347` ("TODO: Port simplex noise if visual parity with legacy is critical"). No co-located story.
- [L, human-only]

**#2810 WebGPU Caustics defines `computeRefractedRay` and never calls it**
- The helper is dead code (`Caustics.tsx:218`, only the definition). But the premise "the effect doesn't refract / `ior` is inert" is wrong: `refract(lightDir, normalN, 1/ior)` is inlined at `:291-294`, and `backsideIOR` is applied on the back-face pass (`:570`, `:580`).
- Left: delete the dead helper (S), and a visual parity check against legacy on a GPU (M, human-only).
- Suggest retitling the issue.

**#2658 Remaining WebGPU/TSL Components**
- Umbrella. Still referenced from `component-overrides.json` for `Text`. Leave open until its children (#2588, #2818, #2654, #2661-#2664) close.

### Verification issues for the "agnostic but drives its own render calls" set

**#2825 Verify useDepthBuffer: core and webgpu implementations both exist**
- Done: `state.gl` is gone and the render target is restored (`withRenderTarget`).
- Open:
  - The root entry (WebGPU build) serves the *core* implementation. `/webgpu` serves the TSL ping-pong one.
  - The core one has `let count = 0` in the hook body (`src/core/Helpers/useDepthBuffer/useDepthBuffer.ts:19`), so a finite `frames` restarts on re-render (same bug class as #2884).
  - No story of its own.
- Nobody has verified that the core hook produces correct depth on WebGPU.
- [M]

**#2824 Verify Fisheye**
- `state.gl` is replaced (`Fisheye.tsx:98` now uses `renderer.render(sphere.current, orthoC)`), and `RenderCubeTexture` is fixed (#2884). Whether WebGPU accepts an `Object3D` render root and cube capture correctly is unverified. A story exists, and `Fisheye.test.ts` is a placeholder.
- [S-M]

**#2822 Verify RenderTexture: save/restore on WebGPU**
- The save/restore round trip is done and has a probe story (`RenderTexture.stories.tsx:114-133`).
- One acceptance item remains: `RenderTexture.tsx:180` still casts `fbo as THREE.WebGLRenderTarget`, which the issue said should go through `#drei-platform` or the union type. Near-closable if you consider the cast cosmetic.
- [S]

**#2821 Verify View: per-view scissor and render loop on WebGPU**
- `View.tsx:178-212` is unchanged apart from `renderer`. Per-view scissor and `clear()` on WebGPU is unverified. `let frameCount = 0` in the `Container` body (`View.tsx:180`) means a finite `frames` restarts on re-render, same bug class as #2884.
- [M]

**#2820 Verify Hud: double render and autoClear on WebGPU**
- `Hud.tsx:11-30` is unchanged: still `let oldCLear` in the body, still the double render with `autoClear` toggled. It runs in `after: 'render'`. Unverified on WebGPU.
- [S-M]

### Infrastructure and tracking

**#2817 Story suite runs real WebGPU and discards validation errors**
- The gate exists but is opt-in: `.storybook/vitest.setup.ts:24` only fails stories when `DREI_STRICT_GPU=1`. The allowlist is gone (#2844 done) and gainmap is fixed (#2842), but no default run or CI workflow turns it on. The changelog says a full strict run of the final code was never completed.
- Need: one green strict run, then make it default or run it in CI.
- [S-M]

**#2802 All 64 co-located test files are empty placeholders**
- 62 `TODO: Add tests` placeholders remain (`grep -rl "TODO: Add tests" src`). `vitest.config.ts` runs only 3 explicit `src/utils` tests plus the canary tests, so the placeholders are still not run.
- Need: delete them or write real tests.
- [L]

**#2804 Triage all 51 open PRs**
- The queue is now 18 open PRs (2696 2710 2726 2748 2749 2750 2751 2752 2756 2757 2758 2849 2882 2896 2900 2907 2912 2915). The maintainer closed 2714, 2755, 2767 and 2266 plus the dependabot PRs today (2026-12-06).
- No verdict labels exist on any remaining PR.
- Could be closed with a note once the remaining 18 are handled individually.

**#2683 Audit components for stories**
- Derived data: `component-status.json` now says 107 of 144 components have a story (was 96 of 143) and 15 WebGPU components have their own story.
- Keep as a rolling tracker, or close it and point to `node scripts/audit-components.js --summary`.

**#2680 Audit Examples, create pmndrs/examples for any missing**
- Needs a list diff against the examples repo. Nothing in this repo shows it done.

**#2621 Replace CSBs in docs with pmndrs/examples**
- Mostly done: Mask docs have none. Four `codesandbox.io` links remain: `docs/misc/html.mdx:112`, `docs/abstractions/instances.mdx:123`, `docs/performances/instances.mdx:105` and the logo link in `docs/getting-started/introduction.mdx:12`.
- [S]

**#2580 Management: Cleanup/Plan for discussions**
- A process decision, not verifiable from code. Leave to the maintainer.

**#2880 Docs: four in-page anchors point at IDs that do not exist**
- Half fixed on v11-working. Still broken: `docs/misc/trail-use-trail.mdx:8` (`#trail`), `docs/misc/use-surface-sampler.mdx:7` (`#sampler`) and `docs/getting-started/introduction.mdx:25` (`CONTRIBUTING.md`, now at `devDocs/CONTRIBUTING.md`). `bb-anchor.mdx` and `example.mdx` no longer have the bad links.
- PR #2882 (master) has the fixes. [S]

**#2739 Stencil mask examples aren't helpful**
- In v11 the old CSB/aquarium links are gone from `docs/portals/mask.mdx`, and `Mask.tsx:50-75` warns when the stencil buffer is off ("Pass gl={{ stencil: true }} to Canvas"). The docs page still doesn't say stencil is required.
- PR #2915 (master, draft) adds the docs note.
- Closable once that note lands in v11. [S]

### Valid bugs (not beta-blocking)

**#2768 useTexture's record-form return value is a new object every render**
- Valid: `useTexture.tsx:62-70` still memoizes on `[input, textures]`, so an inline `{ map: ... }` object invalidates the memo every render. `useKTX2.tsx:69-71` builds the object with no memo at all. `onLoad` also still receives the unmapped array (`useTexture.tsx:38-40`, PR #2696).
- PR #2849 (master) has the fix. [S]

**#2766 PivotControls `depthTest={false}` breaks occlusion between its rotation arcs**
- Valid in code: one scalar `renderOrder` (default 500, `index.tsx:153`) goes to every part, including the three rotators (`AxisRotator.tsx:276`). Not run. [S-M]

**#2712 useVideoTexture: cached video element not cleaned up on unmount**
- Valid: `VideoTexture.tsx:108-118` only destroys the HLS instance. PR #2714 was closed today because its cleanup also ran on source change and StrictMode double-mount and stopped a playing video. A StrictMode-safe version is still needed. [S-M]

**#2702 Html does not update visibility when `occlude` changes**
- Valid: the occlusion check in `Html.tsx:342-348` is still gated on camera or position change only. PR #2757 (master) fixes it. [S]

**#2352 White background on Html with `occlude="blending"`**
- Probably the default (white) material on the occlusion plane (`Html.tsx:473`, `{material}` is empty by default) plus an opaque scene background; the docs recommend passing `material` (`docs/misc/html.mdx:80-90`) but the blending example doesn't. Not verified. [S-M, docs or default]

**#2355 MeshReflectorMaterial wrong reflections on a GLB plane exported from Blender**
- Valid: the legacy material still assumes `normal.set(0, 0, 1)` (`legacy/Materials/MeshReflectorMaterial/MeshReflectorMaterial.tsx:85`). The maintainer agreed (2026-02-08). [S-M]

**#2170 Select `onChange` not firing for single selection**
- Valid: `Select.tsx:70` calls `onChange` only `if (downed)` (box-drag), while the prop doc says "Callback for selection changes". PR #2726 (master) changes it. The intended semantics need a call. [S]

**#2137 Svg overwrites render order from props**
- Valid: `Svg.tsx:64-91` assigns `renderOrder={renderOrder++}` to every fill and stroke mesh, ignoring any user value. The maintainer asked for an example in Jan 2026; the code makes the cause clear. [S]

**#2402 GizmoHelper Hud takes over the render loop, breaking EffectComposer (legacy)**
- Still the same design: `Hud.tsx` re-renders the default scene to the canvas after the render phase (`renderPriority === 1`). The maintainer said it "probably won't be getting a fix" for WebGL. Related to #2820. Not re-tested. [M]

**#2684 useGLTF MeshOpt tree-shaking**
- The "three-stdlib is behind" part is resolved (v11 imports three's own `meshopt_decoder.module.js`, `useGLTF.tsx:5`). It is still a static import regardless of `meshopt: false`, about 30 kB. A lazy import is possible. [S]

**#314 useProgress warning: cannot update a component while rendering a different component**
- Valid: `useProgress.tsx:14-45` sets zustand state from `DefaultLoadingManager` callbacks, which fire during render of the loading component. The maintainer's plan (Dec 2025) needs r3f `useLoader` manifest support. A dev-only warning, the oldest open issue. [M]

**#2585 useGltf error boundary catchable errors**
- Not implemented: `useGLTF` has no `setError` path. Depends on r3f v10 `setError`. [S-M]

**#2094 Allow Text3D to use TTFLoader**
- Not on v11. The bot's "resolved in 9.117.0" is misleading: the change (#2095) was reverted (`f8e5653f`, 2024-11-19). `useFont.tsx` only uses `FontLoader`. [S-M]

### Enhancements and feature requests

**#2800 Instances: drive the instance buffer from a single `useFrame`**
- `Instances.tsx:174-195` still derives `count` from children and rewrites every slot each frame. RFC. [M]

**#2789 Add horizontal plane geometry helper**
- No such helper. Small; could also be declined, since `geometry.rotateX` is a one-liner. [S]

**#2741 Experimental visual-only HtmlTexture helper**
- Needs a browser flag (`canvas-draw-element`). Experimental. [M]

**#2681 Raycast Helper**
- Not implemented. PR #2266 (draft) was closed today (2026-12-06). [M]

**#2628 Split Depth Component**
- An idea (a `<LayeredScene />`), no code. [M]

**#2620 RoomEnvironment**, **#2619 RectArea Light**
- Neither exists in `src` or `docs`. #2619 has no WebGPU consideration. [S each]

**#2337 TransformControls is missing `maxX`/`minX`... props**
- Not working, despite the types. `ThreeElement<typeof TransformControlsImpl>` includes `minX`/`maxX`, but `TransformControls.tsx:176` spreads `...props` onto the wrapping `<group ref={group}>`, not the controls primitive, so they are silently ignored. Milestone v11.1. [S]

**#2308 Add API to Select to change SelectionBox behavior**
- `Select.tsx:150` still hard-codes `event.shiftKey`. [S]

**#2280 Nested scroll support in ScrollControls**
- Not implemented. [L]

**#2269 `FaceControls[faceIndex]`**, **#2257 `FaceControls[orbit]`**
- Neither prop exists (`FaceControls.tsx`). v11.1. [M each]

**#2249 Modified rotations in PresentationControls**
- `polar` and `azimuth` min/max ranges already exist (`PresentationControls.tsx:15-16, 56-57`); auto-rotation does not. Ask the reporter what is still missing. [S]

**#2254 forwardRef**
- 102 files still use `forwardRef` (81 outside legacy). Mechanical, but it touches the public `ForwardRefComponent` types. [L]

**#2245 Document the `suspend` badge**, **#2235 More JSDoc -> intellisense**
- Docs and JSDoc passes; no explanation of `suspense` in `docs/getting-started`. [S, M]

---

## Notes for the maintainer

**Surprises:**
1. **#2374 is a real, easy bug.** The module-level `target` in `GizmoHelper.tsx:34` is never assigned, so the ViewCube radius is always measured to the origin.
2. **#2251 is a real regression that still exists.** The `textureImageURL && textureDataURL` guard from #2141 (Oct 2024) breaks image-only sprites.
3. **#2337's props are typed but silently ignored** (spread onto a `<group>`).
4. **#2810's premise is wrong.** `ior` and `backsideIOR` are used; only a dead helper remains.
5. **#2094's "resolved" bot comment is false.** The feature was reverted days later.
6. **#2660 and #2665 carry bot "resolved in alpha.7" comments the maintainer already disowned.** The implementations are real and in alpha.8, but still unverified on a GPU.
7. **PRs are being closed right now.** Five PRs (2714, 2755, 2767, 2266 and 2858) were closed on 2026-12-06, so PR numbers cited above may change state.
8. **Several issues were fixed by master-targeted contributor PRs that never landed on master.** They are in my OPEN lists as "PR exists": #2756, #2757, #2849, #2900, #2726, #2882, #2915, #2907.

**Could not conclude:**
- Whether #2382 and #2448 still fail on current devices (hardware).
- Whether #2275 is fully fixed by the tween snap (I believe so; needs the reporter).
- Whether the core `useDepthBuffer` works on WebGPU (#2825).
- Whether the story suite passes in strict mode (#2817). I ran nothing.
