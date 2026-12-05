/**
 * useGLTF on the root entry, against a real WebGPU device (Tier 3).
 *
 * The jsdom suite covers detection, decoders, caching and errors with a mocked context. This checks
 * what it cannot: a model GLTFLoader built (plain three materials, not node materials) draws under
 * WebGPURenderer, and KTX2Loader.detectSupport accepts R3F's initialised WebGPURenderer.
 */
import * as React from 'react'
import { useGLTF } from '@react-three/fiber'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'

import { GREEN, centrePixel, cleanup, expectColor, mount, pixelAt } from './harness'

afterEach(cleanup)

// three's FileLoader reports progress with a DOM ProgressEvent, which this DOM-less environment
// lacks. Browsers have it; the fields FileLoader sets are all it needs here.
if (typeof globalThis.ProgressEvent === 'undefined') {
  globalThis.ProgressEvent = class ProgressEvent extends Event {
    lengthComputable: boolean
    loaded: number
    total: number
    constructor(type: string, init: ProgressEventInit = {}) {
      super(type, init)
      this.lengthComputable = init.lengthComputable ?? false
      this.loaded = init.loaded ?? 0
      this.total = init.total ?? 0
    }
  } as unknown as typeof globalThis.ProgressEvent
}

/** A 2x2 quad at z=0 (fills the harness camera), with an unlit green material, as a data: URI GLB. */
function quadGLB(extensionsUsed: string[] = []): string {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0])
  const json = {
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_materials_unlit', ...extensionsUsed],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Quad', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [
      {
        name: 'Green',
        pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 1] },
        extensions: { KHR_materials_unlit: {} },
      },
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
    buffers: [{ byteLength: positions.byteLength }],
  }
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = (text.length + 3) & ~3
  const total = 12 + 8 + jsonLength + 8 + positions.byteLength
  const bytes = new Uint8Array(total)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(text, 20)
  bytes.fill(0x20, 20 + text.length, 20 + jsonLength)
  view.setUint32(20 + jsonLength, positions.byteLength, true)
  view.setUint32(24 + jsonLength, 0x004e4942, true)
  bytes.set(new Uint8Array(positions.buffer), 28 + jsonLength)
  return `data:model/gltf-binary;base64,${Buffer.from(bytes).toString('base64')}`
}

class Boundary extends React.Component<{ onError: (error: unknown) => void; children: React.ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** Mount `useGLTF(url)` and wait until the model has committed (or failed to load). */
async function mountModel(url: string) {
  const status: { loaded: boolean; error?: unknown } = { loaded: false }
  function Model() {
    const { scene } = useGLTF(url)
    React.useEffect(() => void (status.loaded = true), [])
    return <primitive object={scene} />
  }
  const handle = await mount(
    <Boundary onError={(error) => (status.error = error)}>
      <React.Suspense fallback={null}>
        <Model />
      </React.Suspense>
    </Boundary>,
  )
  // Each act flushes React's queue, so the retry after the load commits. An act awaiting the commit
  // itself would never flush it.
  for (let i = 0; i < 100 && !status.loaded && !status.error; i++) {
    await React.act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  if (status.error) throw status.error
  expect(status.loaded).toBe(true)
  return handle
}

describe('useGLTF on WebGPU', () => {
  it('draws a loaded model', async () => {
    const url = quadGLB()
    const { canvas, frame } = await mountModel(url)
    frame()

    expectColor(await centrePixel(canvas), GREEN)
    expectColor(pixelAt(await canvas.readPixels(), 1, 1), GREEN)
    useGLTF.clear(url)
  })

  it('attaches a KTX2Loader whose detectSupport reads the WebGPURenderer', async () => {
    const detect = vi.spyOn(KTX2Loader.prototype, 'detectSupport')
    const url = quadGLB(['KHR_texture_basisu'])
    const { canvas, frame, state } = await mountModel(url)
    frame()

    expect(detect).toHaveBeenCalledWith(state().renderer)
    const config = (detect.mock.contexts[0] as unknown as { workerConfig: Record<string, boolean> }).workerConfig
    // Whatever the device supports, every format was asked about
    expect(Object.keys(config).sort()).toEqual(
      [
        'astcHDRSupported',
        'astcSupported',
        'bptcSupported',
        'dxtSupported',
        'etc1Supported',
        'etc2Supported',
        'pvrtcSupported',
      ].sort(),
    )
    expectColor(await centrePixel(canvas), GREEN)
    useGLTF.clear(url)
    detect.mockRestore()
  })
})
