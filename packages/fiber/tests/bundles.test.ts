/**
 * @fileoverview Tests to verify R3F entry points work correctly
 *
 * These tests verify that each R3F entry point:
 * 1. Exports the correct build flags
 * 2. Exports core functions
 * 3. Entry-point specific features work
 *
 * NOTE: Jest tests run against SOURCE files via babel, not built bundles.
 * The babel config resolves #three to the default three/index.ts for all entry points.
 *
 * For actual bundle import verification (checking that legacy doesn't import three/webgpu),
 * use the verify-bundles.js script which analyzes the built output files:
 *   yarn build && yarn verify-bundles
 */

//* Default Entry Point Tests ==============================

describe('Entry Point: Default (@react-three/fiber)', () => {
  it('should export R3F_BUILD_LEGACY as false (WebGL is on /legacy)', async () => {
    const fiber = await import('@react-three/fiber')
    expect(fiber.R3F_BUILD_LEGACY).toBe(false)
  })

  it('should export R3F_BUILD_WEBGPU as true', async () => {
    const fiber = await import('@react-three/fiber')
    expect(fiber.R3F_BUILD_WEBGPU).toBe(true)
  })

  it('should export core functions', async () => {
    const fiber = await import('@react-three/fiber')
    expect(typeof fiber.createRoot).toBe('function')
    expect(typeof fiber.useThree).toBe('function')
    expect(typeof fiber.useFrame).toBe('function')
    expect(typeof fiber.extend).toBe('function')
  })

  it('should export useRenderTarget hook', async () => {
    const fiber = await import('@react-three/fiber')
    expect(typeof fiber.useRenderTarget).toBe('function')
  })

  it('no longer exports the TSL resource hooks (they live in @react-three/tsl)', async () => {
    const fiber: Record<string, unknown> = await import('@react-three/fiber')
    expect(fiber.useUniforms).toBeUndefined()
    expect(fiber.useUniform).toBeUndefined()
    expect(fiber.useRenderPipeline).toBeUndefined()
  })
})

//* Published Entries ==============================

describe('Published entries', () => {
  // `/webgpu` was removed before the first beta: `@react-three/fiber` renders with WebGPU
  it('are the root, /legacy and /extension', async () => {
    const pkg = (await import('../package.json')).default as { exports: Record<string, unknown> }
    expect(Object.keys(pkg.exports)).toEqual(['.', './legacy', './extension', './package.json'])
  })
})

//* Legacy Entry Point Tests ==============================

describe('Entry Point: Legacy (@react-three/fiber/legacy)', () => {
  // NOTE: In Jest, babel resolves #three to the default (three/index.ts)
  // So both flags are true. In the BUILT bundle, legacy.mjs will have:
  // R3F_BUILD_LEGACY=true, R3F_BUILD_WEBGPU=false
  // Verify with: yarn build && yarn verify-bundles

  it('should export R3F_BUILD_LEGACY as true', async () => {
    const legacy = await import('@react-three/fiber/legacy')
    expect(legacy.R3F_BUILD_LEGACY).toBe(true)
  })

  it('should export R3F_BUILD_WEBGPU as false (no WebGPU in legacy)', async () => {
    const legacy = await import('@react-three/fiber/legacy')
    // Legacy uses explicit path to three/legacy.ts which has WEBGPU=false
    expect(legacy.R3F_BUILD_WEBGPU).toBe(false)
  })

  it('should export core functions', async () => {
    const legacy = await import('@react-three/fiber/legacy')
    expect(typeof legacy.createRoot).toBe('function')
    expect(typeof legacy.useThree).toBe('function')
    expect(typeof legacy.useFrame).toBe('function')
    expect(typeof legacy.extend).toBe('function')
  })

  it('should export useRenderTarget hook', async () => {
    const legacy = await import('@react-three/fiber/legacy')
    expect(typeof legacy.useRenderTarget).toBe('function')
  })
})
