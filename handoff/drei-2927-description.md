mergeable=true state=unstable commits=9 +2790 -335 files=39

### Why

Refs #2588. `Text` is the last component still to port for 11.0.0-beta.1: the root entry and `/webgpu` export none, four stories have `null` where a label was, and the Text story is pinned to WebGL.

This PR adds a `Text` for WebGPU built on `@pmndrs/glyph`, and it renders correctly on both `WebGPURenderer` backends. It is a draft because glyph turned out to differ from what the issue assumes in ways that need your decision before this ships. The three that matter most:

1. **glyph does not draw on the classic `WebGLRenderer`** (its README: "Classic `WebGLRenderer` is not supported"; it emits TSL node materials only). It cannot replace troika in `/legacy`, so this is a platform-routed pair, not one component.
2. **Only fonts baked ahead of time work in production bundles.** A `.ttf`/`.otf` URL, and the default font, are baked in a worker that glyph loads from its own package files. Vite 5.4 and 8.4 production builds do not carry that worker and throw `Worker failed`; the text never appears. Pre-baked `.font.glb` fonts work everywhere I tried with no configuration.
3. **The only installable glyph is a canary.** `@pmndrs/glyph@0.1.0` (`latest`) declares `react >=19.0.0 <19.3`, and `npm install` next to React 19.3.1 fails with `ERESOLVE`. The pin is `0.2.0-canary-fed7a9ec-20261206`, which is mid-way through a breaking 0.2 cycle.

### What

#### Design

| Tree | File | Role |
| --- | --- | --- |
| `src/webgpu/UI/Text/` | `Text.tsx`, story, unit test, docs | New. glyph's `Text` behind troika's prop names. |
| `src/legacy/UI/Text/` | `Text.tsx` | Unchanged troika `Text`. |
| `src/core/UI/Text/` | `Text.tsx` | `export { Text } from '#drei-platform'`, as `Points` and `Outlines` do. |
| `src/utils/drei-platform*.ts` | | WebGL build → legacy, WebGPU build → webgpu. |

- Root, `/core` and `/webgpu` export the glyph `Text`; `/legacy` exports the troika one; `/native` exports neither (glyph loads Wasm and workers by URL). `TextProps` is each build's own, so a prop only one implementation has is a type error on the other.
- glyph is imported dynamically when the first `Text` mounts. A static import made every page that imports drei load glyph's modules; in this repo it tripled the WebGPU story suite's run time before I changed it.
- The wrapper maps units and semantics where they differ: `letterSpacing` from ems to local units, colours to linear RGBA, `textAlign` kept physical in right-to-left text (glyph aligns to start/end), percentages for outline lengths, `top-baseline`/`bottom-baseline` to glyph's first/last baseline.
- glyph's `Text` object has no geometry, so the wrapper gives it a `raycast` that tests the text's bounding rectangle, as troika does. Pointer events work.
- Stories with a `Text` now wait in a `play` function until the text is laid out (`.storybook/textProbe.ts`). Without it a story's test ends on the Suspense fallback.
- `vite.config.mts` gains a small plugin for Vitest only: its browser mode wraps dynamic imports in a global that glyph's bake workers do not have.

#### What I verified about `@pmndrs/glyph`

| Question | Finding |
| --- | --- |
| Entries | `/three`, `/react`, `/shaders/tsl` exist. There is no `/tsl` entry. `/three` is TSL-only. |
| `react` peer | 0.1.0: `<19.3`, breaks npm installs on React 19.3. Canary: `<20`. |
| `@react-three/fiber` peer | Canary: `>=9.7.0 <10 \|\| >=10.0.0-alpha.6 <11`; `10.0.0-beta.1` satisfies it. |
| `vue`, `@tresjs/core`, `typegpu`, `@typegpu/*`, `pixi.js`, `@pixi/3d` | All optional peers. A drei consumer installs nothing by hand. |
| `oxc-parser`, `oxc-resolver`, `oxc-walker` | Node-only (CLI). Not in a browser bundle that imports `Text` (0 occurrences), but installed: about 6 MB of native bindings. |
| `ajv`, `gltf-validator` | Not in the `Text` bundle either. |
| Default font | glyph has none. drei supplies Roboto's `.ttf` (troika's default is the `.woff` of the same file). |
| `.woff` / `.woff2` | Not read: `WOFF and WOFF2 must be decoded before baking`. drei throws a clearer error. |

#### Prop parity

For every prop of the troika `Text`: **same**, **different**, or **not supported** (absent from `TextProps` and a one-time `console.warn`).

| Prop | glyph `Text` | Why |
| --- | --- | --- |
| `children` (string, number) | same | |
| `children` (a material) | different | Ignored with a warning; use `material`. |
| `color`, `fontSize`, `fillOpacity` | same | Tested from pixels (`fillOpacity` from a screenshot). |
| `maxWidth` | same | Tested. Lines break by Unicode rules. |
| `lineHeight`, `letterSpacing` | same | Tested: multiples of `fontSize`. |
| `textAlign`, `direction` | same | Tested for `ltr` and `rtl`. Under `direction="auto"` the wrapper guesses the direction from the first letter. |
| `whiteSpace` | same | `'normal'`, `'nowrap'`. |
| `anchorX`, `anchorY` keywords | same | Tested, same defaults. |
| `anchorX`, `anchorY` numbers, percentages | not supported | glyph anchors by keyword only. Falls back to centre with a warning. |
| `font` `.ttf`/`.otf` | different | Baked in the browser: 2.5–6 s here, and broken in production bundles. Warns. |
| `font` `.woff` | not supported | Throws. |
| `font` unset | different | Roboto, baked in the browser, same caveats. |
| `outlineWidth`, `outlineColor`, `outlineOpacity` | same up to 5% of `fontSize` | Past that an MSDF atlas has no distances and each glyph's quad fills with the outline colour (measured; first screenshot showed white boxes). Wider values are reduced with a warning. |
| `outlineOffsetX`, `outlineOffsetY` | different | glyph's hard shadow, not an offset outline. |
| `outlineBlur` | not supported | Hard edges only. |
| `strokeWidth`, `strokeColor`, `strokeOpacity` | not supported | No inner stroke. `fillOpacity={0}` plus an outline draws hollow letters. |
| `characters` | not supported | No per-glyph loading to pre-warm. |
| `clipRect`, `depthOffset`, `overflowWrap` | not supported | |
| `fontWeight`, `fontStyle` | not supported | Pass that font file. |
| `sdfGlyphSize`, `glyphGeometryDetail`, `debugSDF` | not supported | `useMsdf(url, { emSize })` and pass the font. |
| `material` / mesh props | different | A glyph text material from `defineTextMaterial`. The text is not a `Mesh`. |
| `onSync` | different | Called with the text object when layout is known or changes. |
| `ref` | different | glyph's `Text`, an `Object3D` with `measure()`, `glyphs()`, `boundingBox`. |
| `position`, `rotation`, pointer events | same | Raycast tested. |

The same table is in `devDocs/MIGRATION_V10_TO_V11.md`.

#### troika

Kept, unchanged, as the `Text` of `/legacy`. Replacing it outright is not possible while glyph has no `WebGLRenderer` path, and renaming it would break every `/legacy` user for nothing. To reverse: remove the two `Text` lines from `src/utils/drei-platform*.ts` and `src/core/UI/Text/`. `troika-three-text` stays a dependency.

#### Cost

| | Before | After |
| --- | --- | --- |
| `dist/index.mjs` | 535,126 B | 544,121 B |
| `dist/webgpu/index.mjs` | 498,080 B | 507,113 B |
| `dist/legacy`, `/native`, `/external`, `/experimental` | unchanged | unchanged |
| esbuild, minified, `import { Text }` only (three, react, fiber external) | 204 kB / 71 kB gzip from `/legacy` (troika) | 747 kB / 225 kB gzip from root, 550 kB of it glyph |
| Same, `import { Billboard }` from root | 193 kB / 62 kB gzip | 193 kB / 62 kB gzip (no glyph) |
| `node_modules` | | +25 MB, 15 packages (glyph is 17 MB) |
| Fetched at runtime | | `text-shaper.wasm` 1.3 MB (520 kB gzip); when baking in the browser also 1.75 MB more Wasm |
| A font | `.woff` as is | Basic Latin MSDF `.font.glb`: 2.19 MB (480 kB gzip) |

With code splitting the glyph code is in async chunks and the entry chunk of an app importing only `Text` is 60 kB minified.

Consumer install, tested with a packed `dist/`: `npm i react@19.3.1 react-dom@19.3.1 three@0.187.0 @react-three/fiber@10.0.0-beta.1 drei.tgz` succeeds with no flags. Vite 5–7 additionally need `optimizeDeps: { exclude: ['@pmndrs/glyph'] }` in dev, or the Wasm request returns `index.html`; Vite 8.4 needs nothing.

The stories add 4.5 MB of baked fonts to `.storybook/public/fonts` (Inter Latin, and the Arabic glyphs of the RTL story), with their OFL licences.

#### Checks

| Check | Result |
| --- | --- |
| `yarn test` | Pass: lint, both typechecks, examples typecheck, prettier, components (145, none to port), bundles, canary (33). |
| `yarn build` | Pass. Seven entries. `dist/package.json` has no `file:` or `link:`. Root has only a dynamic `import('@pmndrs/glyph/react')`; `/legacy` and `/native` have none. |
| `test/browser/Text.test.tsx`, WebGL2 backend | 20 pass. |
| Same with `DREI_WEBGPU_FLAGS … DREI_STRICT_GPU=1` | 20 pass on the WebGPU backend (Dawn on SwiftShader), with a listener that fails the test on any uncaptured GPU error. |
| Mutation check | Broke each prop mapping in turn (colour, fontSize, anchors, maxWidth, lineHeight, letterSpacing, outline, onSync, raycast, warning). Each time the test for that prop failed. Some took neighbours with them: a fixed fontSize also fails the tests that measure sizes, and dropping colour fails every pixel test, since they all look for red ink. Done on the first version of the component, before the later refinements. |
| `src/webgpu/UI/Text/Text.test.ts` | 10 pass (raycast, font URL kinds). Not wired into `yarn test`, like the other co-located tests. |
| `yarn test:stories` | 163 files, 340 tests pass. |
| `yarn test:stories:legacy` | 163 files, 340 tests pass. |
| Text and label stories with `DREI_WEBGPU_FLAGS … DREI_STRICT_GPU=1` | 36 tests pass, but the run exits 1 with unhandled `createBuffer` errors. See below. |

The pixel tests cover `color`, `fontSize`, `anchorX`/`anchorY`, `maxWidth`, `lineHeight`, `letterSpacing`, `textAlign`, `outlineWidth`, `onSync` and pointer rays, on the troika `Text` with `WebGLRenderer` and the glyph `Text` with `WebGPURenderer`.

**Story suites are flaky on this machine, on the base branch too.** Two runs of `yarn test:stories` on untouched `v11-working` gave 315/315 in 76 s, then 5 timeouts in 290 s. This branch gave clean runs and runs with timeouts in unrelated stories (MarchingCubes, Helper, Line). The Text and label stories passed every time once glyph was loaded lazily.

#### Screenshots (not attached)

WebGPU-alias Storybook, `WebGPURenderer` on its WebGL2 backend:
- Default: red Inter text, wrapped at `maxWidth`, left-aligned, turning on the turntable.
- Outline: red letters with a clean white outline at 5%. At the story's original 2 units (17%) the first run drew white boxes around every glyph, which is what led to the limit.
- Transparent with stroke: hollow white-outlined letters (`fillOpacity={0}` plus outline, standing in for troika's stroke).
- Text Shadow: red text with a hard red shadow down-right; no blur.
- Text Rtl: shaped Arabic with the embedded Latin run, right-aligned.
- Hud: green "HUD OVERLAY - ISOLATED SCENE" under the crosshair. Billboard: "box" and "cone" in white with a black outline. DetectGPU: the info line. useContextBridge: "Click a color".
- Text (WebGPU): the anchor grid with a cross at each origin; four paragraphs aligned left, centre, right, justified; outline, hollow, shadow and translucent-outline samples; the default font story in Roboto.

Legacy-alias Storybook, `WebGLRenderer`: the troika Default (Raleway), Text Shadow (blurred), Text Rtl and Hud label, as before.

#### What I could not verify

- **Stories on a real WebGPU backend.** In this sandbox a WebGPU device is lost about 30 ms after it first presents to a canvas, and anything that creates a GPU buffer afterwards throws `createBuffer failed … mappedAtCreation`. I reproduced that with plain three.js: no drei, no glyph, no React. Text appears after an async font load, so every Text story hits it. The render-target path does not lose the device, which is why the browser tests are the real-WebGPU evidence. Page screenshots of WebGPU canvases come out blank here for the same reason, including for an untouched story.
- **No GPU hardware.** Everything ran on SwiftShader.
- **Bundlers other than Vite and esbuild.** webpack, Next, Parcel untested. esbuild leaves glyph's `new URL('…wasm', import.meta.url)` as is, so the Wasm must be copied by hand.
- **Shadow offsets beyond the glyph quad**, `fillOpacity` between 0 and 1, and `outlineOpacity` were looked at in screenshots only, not measured.
- **Why the bake worker fails in Vite builds.** I believe Vite copies it as an asset instead of bundling it, because glyph builds the URL away from the `new Worker(...)` call, but I did not confirm it.
- glyph logs React's "A component was suspended by an uncached promise" when two Texts mount together. They still render; I did not trace it.

### Decisions for you

1. **Is glyph ready to be a drei dependency for beta.1?** It works, but on a canary pin, at +550 kB, with production font loading limited to pre-baked fonts. The alternative is to ship beta.1 with `Text` WebGL-only and land this when glyph 0.2 is released.
2. **Default font.** I kept one (Roboto, baked in the browser, with a console warning) so `<Text>hello</Text>` shows something in development. It silently fails in a production bundle. The stricter option is to make `font` required on WebGPU. I lean towards requiring it; I kept the default because the task asked for parity and it is one line to change.
3. **`.woff`.** Not supported, throws. WOFF1 is simple to decode in drei if you want existing font URLs to keep working, but fonts decoded that way would not use glyph's bake cache.
4. **Canary pin.** `0.2.0-canary-fed7a9ec-20261206`, exact, because `latest` cannot be installed next to React 19.3. Baked `.font.glb` files may need rebaking when glyph changes its format.
5. **Outline limit of 5%**, and `outlineOffset*` mapped to glyph's hard shadow rather than dropped.
6. **Numeric anchors** are unsupported rather than emulated with a wrapping group.
7. **`docs/abstractions/text.mdx`** is tracked but ignored by `.gitignore` and not produced by the generator (the `UI` category is unmapped). I updated it by hand.
8. **4.5 MB of baked fonts** in `.storybook/public/fonts`. The RTL font alone is 2.35 MB.

### Checklist

- [x] Documentation updated
- [x] Storybook entry added
- [ ] Ready to be merged

---
_Generated by [Claude Code](https://claude.ai/code)_
