# Road to beta: handoff (8 Dec 2026)

This branch (`claude/wizardly-mccarthy-s5mbuz`) exists only to carry these notes between sessions. **Never merge it**: `AGENTS.md` keeps working notes out of the release lines. Delete the branch when the beta work is closed up.

To resume, start a session on this repo and say: "read `handoff/HANDOFF.md` on branch `claude/wizardly-mccarthy-s5mbuz` and pick up from there". The session needs `pmndrs/react-three-fiber` and `pmndrs/drei`; `pmndrs/native` and `pmndrs/glyph` can be attached when needed.

Files next to this one:

- `road-to-beta.html`: the status board as last published (https://claude.ai/artifact/JkpnH7Tg1Pha3pFpxhZFcY, version 50). A new session should republish it to that URL and keep it current.
- `drei-issue-triage.md`: full triage of drei's open issues. The still-open subset is published as pmndrs/drei#2926.
- `drei-stub-survey.md`: survey of components that had no WebGPU implementation (mostly resolved since).
- `drei-2927-description.md`: the Text-on-glyph PR description, with the prop-parity table and findings.

## How the maintainer wants to work

- Chat stays short and is for discussion. Status lives on the board artifact; do not repeat it in chat.
- Sub-agents for surveys and mechanical coding; the orchestrating session reviews every diff and does the hard parts.
- Pushing is allowed wherever needed. **Publishing is not**: moving `alpha`/`beta`/`rc` branches publishes to npm and needs an explicit go-ahead each time.
- AI-generated contributor PRs get a quality and security review; where the need is sound but the execution poor, rewrite it and credit the author.
- Always check a PR's state before pushing to its branch. Resolve conflicts by merging the base in, never by force-push. drei squash-merges.
- Only `gh api` REST works in the cloud sessions. Creating releases and deleting refs are blocked. `v10` is not r3f's default branch, so "Fixes #N" never auto-closes: close issues by hand.

## Where things stand

### react-three-fiber

- `v10` is published as `10.0.0-beta.1`. `master` is v9, `9.8.2` published.
- Open PRs: #4079 `useGLTF` in core (branch `claude/use-gltf-core`, merged up with `v10`, **parked by the maintainer for beta.2**); #4082 and #4084 are docs PRs from others, not reviewed here.
- To do:
  - `9.8.3` from `master` (fixes are merged, release not cut).
  - Activate the release-branch ruleset. Deliberately deferred to close-up because it blocks agent pushes.
  - `[R3F] Error disposing renderer [TypeError: Invalid unregisterToken ('undefined')]` shows at teardown in drei's story suite on the WebGPU backend. Not investigated.
  - beta.2: return to #4079 when the maintainer says so.

### drei

- `v11-working` is the v11 line. npm `alpha` is still `11.0.0-alpha.8`. Decision: **no alpha.9; go straight to `11.0.0-beta.1`**.
- The `beta` branch is stale (last commit 2022, `4856d50f`). Publishing beta.1 means force-moving it to `v11-working`. Ask first.
- The peer range is already `@react-three/fiber >=10.0.0-beta.1` (#2925).
- Open PRs: #2927 Text on glyph (draft, see below); #2915 a docs draft against `master`; #2266 reopened by the maintainer for posterity, superseded by #2920, do not merge.
- **Text is the one thing holding beta.1.** Draft pmndrs/drei#2927 (branch `claude/v11-text-glyph`) is complete with green CI. Direction confirmed by the maintainer: `@pmndrs/glyph` is the `Text` of the WebGPU path (root and `/webgpu`), troika stays on `/legacy`. It is held as a draft because glyph is still moving and the maintainer does not consider the beta ready yet. Before it can leave draft:
  - glyph needs a release that installs next to React 19.3 (0.1.0 caps React below 19.3; the PR pins `0.2.0-canary-fed7a9ec-20261206`). Move the pin to that release.
  - glyph's bake worker is missing from Vite production builds, so `.ttf`/`.otf` URLs and the default font only work in dev. Pre-baked `.font.glb` fonts work. Re-test after glyph changes.
  - If the `.font.glb` format changes, rebake the story fonts in `.storybook/public/fonts`.
  - Open decision: make `font` required on WebGPU (recommended) or keep the Roboto default that fails silently in production.
  - The diff of #2927 has not had a second review; only its description was read.
- Issues: #2926 is the triage snapshot (52 open). #2818 looks closable (Points, Outlines, Splat, Preload all handled); #2803 is down to Text. Neither has been closed. #2381, #2382, #2448 are stale and want a retest request.
- After beta: docs generator skips `legacy` and `webgpu` (#2812); `/native` index regeneration (about 30 pending changes); `Flow` not disposed in `CurveModifier`.

### Testing notes worth keeping

- drei on a real WebGPU backend without hardware: `DREI_WEBGPU_FLAGS="--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --enable-features=Vulkan" DREI_STRICT_GPU=1` in front of `yarn test:stories` or the `browser` vitest project (documented in drei's `CLAUDE.md`). Without it the suites run `WebGPURenderer` on its WebGL2 fallback.
- Last strict pass on three 0.187: 239 of 243 stories, no shader or validation errors. The four failures are the "Render state" stories of `RenderTexture` and `RenderCubeTexture` (`mapAsync: A valid external Instance reference no longer exists`), unexplained; the same readback passes in the browser project.
- In the sandbox a WebGPU device is lost shortly after first presenting to a canvas, so page screenshots of WebGPU canvases are blank. Read pixels from a render target instead.
- **Nothing has been checked on real GPU hardware.** Wanted before stable: TransformControls gizmo, Outlines `screenspace`, SpotLight with `useDepthBuffer`, ContactShadows away from the origin, and the glyph Text.

### Later, not started

- pmndrs/native: port of r3f #4057; pmndrs/native#15 (multi-touch, carried over from r3f #4056). The maintainer wants native done after r3f beta.1, which is now out.
- Beta demo page, announcement post draft, examples repos.

## Standing opinions from the maintainer

- React Compiler-style PRs: low use, high impact, not wanted.
- Native waits for the r3f beta (done), then proceeds.
