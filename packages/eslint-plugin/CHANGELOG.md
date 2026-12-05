# @react-three/eslint-plugin

## Unreleased

## 1.0.0-beta.1

### Patch Changes

- `no-removed-imports` reports `@react-three/fiber/webgpu` and `@react-three/test-renderer/webgpu`
  as removed rather than deprecated; the message id is now `webgpuRemoved` (was
  `webgpuDeprecated`).

## 1.0.0-alpha.6

### Major Changes

- `configs.recommended` and `configs.all` are flat configs, and the default export is the plugin
  object for `eslint.config.js`. eslintrc users switch to `plugin:@react-three/legacy-recommended` /
  `plugin:@react-three/legacy-all`. `eslint` moved to `peerDependencies`
  (`^8.57.0 || ^9.0.0 || ^10.0.0`).

### Minor Changes

- New rules `no-fast-state` (state setters and store setters called in the frame loop) and
  `prefer-useloader` (loaders called in effects instead of `useLoader` / `useTexture`), both in
  `recommended`. The frame loop rules now see every per-frame callback: `useFrame` through an alias
  or namespace, callbacks passed by reference, and `addEffect`, `addAfterEffect`,
  `setRenderOverride` and the scheduler's `register`.

- New rule `prefer-local-nodes-deps`, in `recommended`. It flags a `useLocalNodes` call with an
  inline creator and no dependency array, which rebuilds the node graph on every render. When the
  creator reads values from the component, it names them and points to a uniform first; otherwise
  it suggests `[]`.

- New `migration` config (`configs.migration`, eslintrc `plugin:@react-three/legacy-migration`) for
  upgrading from v9, most of it autofixable: `no-deprecated-gl`, `no-frame-clock`,
  `no-numeric-frame-priority`, `no-removed-canvas-props`, `no-onupdate-prop`, `no-removed-imports`,
  `no-deprecated-loop-globals` and `prefer-canvas-background`.

- New rules in `recommended`: `no-unstable-args`, `no-inline-node-props`,
  `no-deferred-resource-read`, `no-creator-side-effects`, `no-invalid-dispose`, `no-nested-fromref`
  and `canvas-entry-compat`. `no-fast-state` also checks `onPointerMove` and `onWheel` handlers, and
  `prefer-local-nodes-deps` checks creators passed by reference.

- Rule doc links point at the `v10` branch, where the rule docs live until v10 merges to `master`.

## 1.0.0-alpha.5

### Patch Changes

- `no-clone-in-loop` only flags `.clone()` calls. Its selector matched any identifier named
  `clone` inside a `useFrame` body, so a loop variable named `clone` used as `clone.position`
  was reported with no clone() invocation anywhere.

## 1.0.0-alpha.4

### Patch Changes

- No rule changes. Released alongside `@react-three/fiber@10.0.0-alpha.4` to keep the prerelease
  train aligned. See [Fiber's changelog](../fiber/CHANGELOG.md) and the
  [full Alpha 4 notes](../../CHANGELOG-ALPHA.md#1000-alpha4).

## 1.0.0-alpha.3

### Patch Changes

- No rule changes. Released alongside `@react-three/fiber@10.0.0-alpha.3` to keep the alpha line in
  step; see [that package's changelog](../fiber/CHANGELOG.md) for what changed, and
  [`CHANGELOG-ALPHA.md`](../../CHANGELOG-ALPHA.md#1000-alpha3) for full detail.

  Note this package is versioned on its **own 1.x line**, not fiber's 10.x — matching alpha numbers
  denote the same release train, not the same version.

- Changelog restructured: the alpha.2 entries had been collapsed into a single run-on bullet.

## 1.0.0-alpha.2

### Major Changes

- 1692803: Aggregate alpha.2 changeset, applied across all four published packages. The entries
  below are `@react-three/fiber` changes — see that package's changelog for the authoritative list.

  **Features**
  - Canvas Size Control: `width`/`height` props on Canvas for explicit resolution control;
    `setSize()` gains a square shorthand and reset; imperative `setSize(w, h)` takes ownership
    until `setSize()` resets it
  - ScopedStore for type-safe uniform/node access: `createScopedStore<T>()` removes manual casting
    in creator functions; new `ScopedStoreType<T>` and `CreatorState` exports
  - HMR support for TSL hooks: Canvas detects Vite/webpack HMR and rebuilds nodes/uniforms; new
    `hmr` prop, `rebuildNodes()` and `rebuildUniforms()` utils

  **Bug Fixes**
  - `useNodes()` / `useUniforms()` reader modes not updating when the store changes
  - `usePostProcessing` callbacks not re-running after HMR
  - Absolute Windows paths in bundled type declarations (`FiberRoot` now defined locally)
  - eslint-plugin codegen not awaiting prettier format

  **Maintenance**
  - Migrated to ESLint 9 flat config
  - Updated Vite to v7, Prettier to v3, Husky to v9, lint-staged to v16
  - Converted `verify-bundles.js` to ES modules

## 0.2.0-alpha.1

### Patch Changes

- Aggregate changes merged since the last release.

## 0.2.0-alpha.0

### Minor Changes

- ## R3F v10 - WebGPU Support & React 19

  ### Breaking Changes
  - **React 19 required** - Minimum React version is now 19.0
  - **Three.js 0.181+ required** - Minimum Three.js version is now 0.181.2
  - **New entry points** - Bundle structure reorganized with dedicated WebGPU support

  ### New Features
  - **WebGPU Renderer Support** - New `@react-three/fiber/webgpu` entry point with full WebGPU and TSL (Three.js Shading Language) support
  - **Legacy Entry Point** - `@react-three/fiber/legacy` for WebGL-only environments
  - **Improved Frame Loop** - Enhanced `useFrame` with better priority scheduling and `runOnce` support
  - **Build System Migration** - Moved from Preconstruct to Unbuild for better per-entry-point optimization

  ### Entry Points

  ```js
  // Default - WebGL + WebGPU support
  import { Canvas } from '@react-three/fiber'

  // WebGPU only - smaller bundle, TSL support
  import { Canvas } from '@react-three/fiber/webgpu'

  // Legacy WebGL only - maximum compatibility
  import { Canvas } from '@react-three/fiber/legacy'
  ```

  See the full migration guide in the documentation.

## 0.1.2

### Patch Changes

- 6c907263: fix(eslint-plugin): include type declare files

## 0.1.0

### Minor Changes

- 75521d21: Initial release of the eslint plugin containing two rules, `no-clone-in-loop` and `no-new-in-loop`.
