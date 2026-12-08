# drei v11-working: WebGPU stub survey (#2803, #2818, #2588)

Static read only, at origin/v11-working bda1a599 (fetched). NOTHING WAS RUN: no build, typecheck, tests, Storybook or GPU.
Three in node_modules is 0.185.1; claims about three internals were read from its source there.

## Findings: root-reachable (core + external + experimental) and /webgpu

| # | Component | Offending construct | WebGPU impl exists? | Breakage in | Action |
|---|-----------|--------------------|---------------------|-------------|--------|
| 1 | Outlines (root) | src/experimental/Effects/Outlines/Outlines.tsx:3,9 (`shaderMaterial` from @legacy), GLSL at :17-63 (`gl_Position` :49/:53, `gl_FragColor` :61) | Yes: `Outlines` in src/webgpu/Effects/Outlines (TSL, MeshBasicNodeMaterial). `#drei-platform` already maps it (drei-platform-webgpu.ts:23). #2813 (throws on construct) is CLOSED. | component | (a) Make the root export resolve through `#drei-platform` (or have experimental/Effects/Outlines re-export `Outlines` from `#drei-platform`). Check the two prop surfaces match. /webgpu entry already ships the TSL one. |
| 2 | Splat (root, external) | src/external/Geometry/Splat/Splat.tsx:13,78 shaderMaterial, GLSL :86-179, `gl: WebGLRenderer` :36,249, `gl.getContext()` :312,:512, `gl.properties.get` :494,:592,:607, `gl.resetState()` :622 | No | component | (c) Stub. NB: Splat.tsx:666 already throws "Splat requires WebGLRenderer. Import Canvas from @react-three/fiber/legacy" but only at load time inside the component, after the module-level shaderMaterial import. Cleaner: gate on runtime check up front with a message naming /legacy. Decision wont-port vs port is open (#2818). |
| 3 | PointMaterial (root, core) | src/core/Helpers/PointMaterial/PointMaterial.tsx:12-13 `onBeforeCompile` + `renderer.capabilities`, GLSL :22-28 | No | component | Out of scope: PR #2907 (also covers Points). Just note. |
| 4 | Points (root, core) | src/core/Geometry/Points/Points.tsx: no GLSL, but 1px points on WebGPU | No | component | PR #2907. |
| 5 | CurveModifier (root, core) | src/core/Geometry/CurveModifier/CurveModifier.tsx:4 imports `Flow` from `three/examples/jsm/modifiers/CurveModifier.js` (GLSL, patches via onBeforeCompile) | Upstream TSL twin exists: node_modules/three/examples/jsm/modifiers/CurveModifierGPU.js exports `Flow` (line 170) | component (story also builds a `LineLoop`, stories.tsx:2,60) | (a)-style: add `#three-addons` entries `Flow` (WebGL: CurveModifier.js, WebGPU: CurveModifierGPU.js) and import from the alias; verify the GPU Flow API matches (`updateCurve`, `moveAlongCurve`, `uniforms.pathOffset`) before promising it. Fallback (c). Story: replace LineLoop with Line (Renderer.js:3124-3126 throws "LineLoop not supported"). The LineLoop itself is only in the story, not the component. |
| 6 | Instances | Component clean: only MeshBasicMaterial raycast helper (Instances.tsx:54), no GLSL. Story Instances.stories.tsx:2,84-134 uses `ShaderMaterial` + `gl_Position`/`gl_FragColor` | n/a | story only | (d) Fix story (TSL material under WebGPU, or `legacyOnly`). docs.mdx:113 also shows `<shaderMaterial>` (docs only). |
| 7 | ScreenQuad | Component clean (plain Mesh, ScreenQuad.tsx). JSDoc :25 shows `<shaderMaterial>`; story ScreenQuad.stories.tsx:9,25-41 uses legacy shaderMaterial + GLSL | n/a | story only | (d) Fix story / PlatformSwitch; update JSDoc example. |
| 8 | Points story | Points.stories.tsx:8,47-69 legacy shaderMaterial GLSL | n/a | story only | (d) (covered by #2907). |
| 9 | Environment (a story variant) | Environment.tsx clean (CubeRenderTarget via `#drei-platform`; gainmap loaders aliased by platform). Stories St1-St4 have no shader code. I cannot tell which variant failed: likely EnvironmentSt4 (gainmap .jpg, `HDRJPGLoader` from `@monogrid/gainmap-js/webgpu`) or St2 (cube PNG faces) | n/a | Unknown | Needs a run to identify. Not a grep-level component defect. |
| 10 | Mask | Mask.tsx:65-69 `getContext()` but guarded by `'backend' in renderer` branch at :55 first | n/a | OK | None. |
| 11 | Preload | Handles the `compile` promise (Preload.tsx:56-77); #2809 CLOSED | n/a | OK | None. |
| 12 | Html | `gl.camera` hazard #2819 CLOSED; not WebGPU-specific | n/a | OK | None. |
| 13 | useTexture | `'initTexture' in renderer` guard (useTexture.tsx:44-77) | n/a | OK | None. |
| 14 | StatsGl | src/core/Performance/StatsGl/StatsGl.tsx:5,19 `stats.init(renderer)`; depends on the stats-gl version's WebGPU support | n/a | Unknown | Could not determine; needs a run. |
| 15 | MarchingCubes | uses three's MarchingCubes.js; material is user-supplied; no GLSL in drei | n/a | probably OK | Not verified. |

Plain `getContext('2d')` hits (GizmoViewcube/Viewport, Shadow, TrailTexture, useSpriteLoader) are canvas 2D, not WebGL: fine.

Things that look like they should be on the list but are not:
- `Effects`, `AsciiRenderer`, `shaderMaterial`, `useBoxProjectedEnv`, `ShadowAlpha`, `Stars`, `SoftShadows` (WebGL one), `Text` live only under src/legacy. They are NOT reachable from root or /webgpu, so nothing renders wrongly; a "stub" would only produce a TS/undefined-import error rather than a message. Task 3 of #2803 (runtime stubs for these five) therefore needs a decision: add stubs to /webgpu (then they become reachable) or leave absent.
- #2803's SoftShadows.stub.tsx does not exist at this ref. src/webgpu/Staging/SoftShadows has PCSSShadowNode.ts + SoftShadows.tsx (a real TSL implementation), so SoftShadows is not a stub candidate on /webgpu.
- Everything under src/webgpu: grep for gl_/ShaderMaterial/onBeforeCompile/WebGLRenderer finds only comments. No offending code. (BakeShadows #2665 already reimplemented.)
- component-status.json `shaderRisk` flags on webgpu items are comment matches; the only non-implemented agnostic risks it lists are PointMaterial and Splat. `agnosticButNot` total = 0, but the audit missed Outlines? No: component-overrides.json lists Outlines, PointMaterial, Splat as `todo` (human-only) with reasons; Text is `todo`; Stars and the five wont-port ones are `wont-port`. CurveModifier is NOT in the audit (its GLSL is inside three's addon, so grep cannot see it).

## The five requested checks

- **Hud** (core/Portal/Hud/Hud.tsx:11-31; #drei-platform maps it to core on WebGPU). `autoClear` toggle + `renderer.clearDepth()` (exists, Renderer.js:2361) + a second `renderer.render`. Looks API-compatible. Risks: default scene rendered twice per frame (also true on WebGL); autoClear=false pass relies on WebGPU loadOp Load of the canvas; `clearDepth()` while canvas is bound. No code-level blocker found. Needs a run (#2820 open).
- **View** (core/Portal/View/View.tsx:108-160,195-210). Handles top/bottom origin via `isWebGPURenderer` (:15,:144). Real risk: explicit `renderer.clear(true,true)` at :207 and `clear()` :159 under a scissor. In three 0.185 `WebGPUBackend.clear` (WebGPUBackend.js:1425) shows no scissor handling, so the clear is probably full-target and would wipe other views. Not verified at runtime (#2821 open). Fix idea: drop the explicit clear and rely on autoClear with the scissor, or render a background quad.
- **RenderTexture** (core/Portal/RenderTexture/RenderTexture.tsx:60-100,160-190). Uses `RenderTarget` from `#drei-platform` and `withRenderTarget` save/restore (utils/renderState.ts). The `as THREE.WebGLRenderTarget` at :180 is a type-only cast (false under WebGPU, harmless at runtime). `flipY = isLegacy` set for WebGPU. `samples` passes to RenderTarget (WebGPU supports MSAA). Looks OK; #2822 open, needs a run. Feedback loop caveat documented in the header.
- **Fisheye** (core/Portal/Fisheye/Fisheye.tsx:84-86). `renderer.render(sphere.current, orthoC)` passes a Mesh as root: WebGPU Renderer handles non-Scene roots (Renderer.js:906,1542 fall back to an internal `_scene`), so it is fine. Cube path goes via RenderCubeTexture (uses THREE.CubeCamera + `flip`, RenderCubeTexture.tsx:115-139), which is the #2764 area; I did not trace it fully. #2824 open; needs a run.
- **useDepthBuffer** (core/Helpers/useDepthBuffer/useDepthBuffer.ts vs webgpu/Helpers/useDepthBuffer/useDepthBuffer.ts). Two implementations; root (core, WebGPU alias) gets the single-target version: renders scene into an FBO whose DepthTexture is later sampled (no ping-pong, no `depthCapture` phase, uses `UnsignedShortType` where the webgpu one uses FloatType). The webgpu version's header says WebGPU forbids sampling a texture that is also an attachment in the same scope. Only a risk if consumers sample it in the same pass. Also a small bug in core: `let count = 0` (line 20) resets every render, so `frames` never limits. Action: (a)-style route root to the webgpu implementation (`#drei-platform` has no entry for it) or document. #2825 open.

## Helper / detection

- No shared warn/stub helper exists in src/utils (utils list: KTX2LoaderService, calculateScaleFactor, constants, damp, deprecated.ts, drei-platform*, generic, renderState, roundEven, three-addons*, ts-utils, useEffectfulState, withUniforms). `warnOnce` is referenced by #2803 but grep finds no definition in src. Only ad-hoc `console.warn` (Stats.tsx:25, useGLTF.tsx:46, Mask.tsx:73, Facemesh). src/utils/deprecated.ts exists but I did not read it; may be reusable.
- Detecting the renderer at runtime: existing code uses `'backend' in renderer` (Mask.tsx:55) and `(def as any).isWebGPURenderer` (View.tsx:15), and `isLegacy` from `useThree()` (RenderTexture.tsx:64,87). The r3f docs in AGENTS.md also name `state.internal.support.kind` (`'webgl' | 'webgpu'`); I did not verify it is in the installed r3f types.
- Smallest proposed API (src/utils/unsupported.ts):
  `export function unsupportedOnWebGPU(name: string, reason: string, useInstead: string, issue?: number): never` (throws `drei: <Name> does not work on WebGPURenderer. <reason> Use <useInstead>. (#issue)`) plus `warnOnce(key, msg)` backed by a module-level Set, and a hook `useRendererKind(): 'webgl' | 'webgpu'` reading `useThree(s => s.isLegacy ? 'webgl' : 'webgpu')` (or `'isWebGPURenderer' in renderer`). Components with a module-scope shaderMaterial (Splat, Outlines) still evaluate it at import, which is harmless on WebGPU; throw inside render.
- Spec says stub must keep real types: wrap as `export const Splat = (props: SplatProps) => { useGuard(); return <Real {...props}/> }` with the real implementation lazy-imported so GLSL never loads on WebGPU.

## Could not determine
- Which Environment story variant fails (needs a run).
- StatsGl on WebGPU; Fisheye cube path; View clear-under-scissor; Hud pass behaviour; RenderTexture MSAA.
- Whether CurveModifierGPU's `Flow` is a drop-in for the WebGL one.
- Whether `state.internal.support.kind` is typed in the installed r3f.
