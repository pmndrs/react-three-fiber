import * as React from 'react'
import * as THREE from 'three'
import { vi } from 'vitest'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { createCanvas } from '../../test-renderer/src/createTestCanvas'
import * as fiber from '../src/index'
import * as legacy from '../src/legacy'
import { importers, readGLTFExtensions, __resetGLTFDecoders } from '../src/core/hooks/useGLTF'
import type { ReconcilerRoot, UseGLTFResult } from '../src'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { act } from './utils/act'

const { useGLTF } = legacy

//* Fixtures ==============================
// Built in-test: one triangle, its positions in a buffer that is either the GLB's BIN chunk or an
// external `.bin` file.

const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
const bin = positions.buffer.slice(0)

function gltfJson(extensionsUsed: string[] = [], buffer: { uri?: string } = {}) {
  return {
    asset: { version: '2.0' },
    ...(extensionsUsed.length ? { extensionsUsed } : {}),
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Triangle', mesh: 0 }],
    meshes: [{ name: 'TriangleMesh', primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ name: 'Red', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    buffers: [{ byteLength: bin.byteLength, ...buffer }],
  }
}

const pad4 = (n: number) => (n + 3) & ~3

/** A binary glTF: 12-byte header, a JSON chunk (space-padded) and a BIN chunk (zero-padded). */
function glb(json: object, binary: ArrayBuffer = bin): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = pad4(text.length)
  const binLength = pad4(binary.byteLength)
  const total = 12 + 8 + jsonLength + 8 + binLength
  const out = new ArrayBuffer(total)
  const view = new DataView(out)
  const bytes = new Uint8Array(out)
  view.setUint32(0, 0x46546c67, true) // 'glTF'
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true) // 'JSON'
  bytes.set(text, 20)
  bytes.fill(0x20, 20 + text.length, 20 + jsonLength)
  const binStart = 20 + jsonLength
  view.setUint32(binStart, binLength, true)
  view.setUint32(binStart + 4, 0x004e4942, true) // 'BIN\0'
  bytes.set(new Uint8Array(binary), binStart + 8)
  return out
}

const gltfText = (json: object) => new TextEncoder().encode(JSON.stringify(json)).buffer as ArrayBuffer

//* Network ==============================
// FileLoader fetches; each test serves its files by absolute URL. Anything else is a 404.

let files: Record<string, ArrayBuffer> = {}
const requested: string[] = []
const realFetch = globalThis.fetch

beforeEach(() => {
  files = {}
  requested.length = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('data:')) return realFetch(input)
    requested.push(url)
    const body = files[url]
    return body
      ? new Response(body.slice(0), { status: 200 })
      : new Response('nope', { status: 404, statusText: 'Not Found' })
  })
  // GLTFLoader's Draco extension preloads the decoder as soon as a file declares it. Its files are
  // not served here; which path it was given is what these tests check.
  vi.spyOn(DRACOLoader.prototype, 'preload').mockReturnThis()
})

//* Harness ==============================

type Root = ReconcilerRoot<HTMLCanvasElement>
const roots: Root[] = []
const cached: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  useGLTF.clear(cached.splice(0))
  __resetGLTFDecoders()
  vi.restoreAllMocks()
})

class Boundary extends React.Component<{ onError: (e: unknown) => void; children: React.ReactNode }> {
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

/** Render `use()` in a root of the given entry; resolves with what it returned (or threw). */
async function render<T>(use: () => T, entry: typeof legacy | typeof fiber = legacy) {
  const result: { value?: T; error?: any; renders: number; root?: Root } = { renders: 0 }
  function Probe() {
    result.value = use()
    result.renders++
    return null
  }
  const root = entry.createRoot(createCanvas({ mode: entry === legacy ? 'webgl' : 'webgpu' })) as Root
  roots.push(root)
  result.root = root
  await act(async () =>
    (await root.configure({ frameloop: 'never' })).render(
      <Boundary onError={(e) => (result.error = e)}>
        <React.Suspense fallback={null}>
          <Probe />
        </React.Suspense>
      </Boundary>,
    ),
  )
  return result
}

function serve(url: string, data: ArrayBuffer) {
  files[url] = data
  cached.push(url)
  return url
}

// The mocked WebGL context exposes no compressed-texture extensions for detectSupport to query.
// What matters here is that it is called, with the root's renderer, before parsing.
const stubDetectSupport = (KTX2: typeof import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader) =>
  vi.spyOn(KTX2.prototype, 'detectSupport').mockImplementation(function (this: any) {
    return this
  })

const spyImporters = () => ({
  gltf: vi.spyOn(importers, 'gltf'),
  draco: vi.spyOn(importers, 'draco'),
  meshopt: vi.spyOn(importers, 'meshopt'),
  ktx2: vi.spyOn(importers, 'ktx2'),
})

//* Tests ==============================

describe('readGLTFExtensions', () => {
  it('reads extensionsUsed from a .glb JSON chunk', () => {
    const data = glb(gltfJson(['KHR_draco_mesh_compression', 'KHR_materials_unlit']))
    expect(readGLTFExtensions(data)).toEqual({ extensionsUsed: ['KHR_draco_mesh_compression', 'KHR_materials_unlit'] })
  })

  it('reads extensionsUsed from .gltf JSON text and hands back the parsed JSON', () => {
    const json = gltfJson(['EXT_meshopt_compression'])
    const result = readGLTFExtensions(gltfText(json))
    expect(result.extensionsUsed).toEqual(['EXT_meshopt_compression'])
    expect(result.json).toEqual(json)
    expect(readGLTFExtensions(JSON.stringify(json)).extensionsUsed).toEqual(['EXT_meshopt_compression'])
  })

  it('finds none in a file without extensionsUsed, or one it cannot read', () => {
    expect(readGLTFExtensions(glb(gltfJson())).extensionsUsed).toEqual([])
    expect(readGLTFExtensions(new TextEncoder().encode('not json').buffer as ArrayBuffer).extensionsUsed).toEqual([])
    // A truncated GLB header
    expect(readGLTFExtensions(glb(gltfJson(['KHR_texture_basisu'])).slice(0, 16)).extensionsUsed).toEqual([])
  })
})

describe('useGLTF', () => {
  it('loads a .glb and names its nodes and materials', async () => {
    const url = serve('https://example.com/models/triangle.glb', glb(gltfJson()))
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeUndefined()
    const gltf = result.value as UseGLTFResult
    expect(gltf.scene).toBeInstanceOf(THREE.Object3D)
    expect(gltf.nodes.Triangle).toBeInstanceOf(THREE.Mesh)
    expect(gltf.materials.Red).toBeInstanceOf(THREE.Material)
    expect((gltf.nodes.Triangle as THREE.Mesh).geometry.attributes.position.count).toBe(3)
  })

  it('works on the root (WebGPU) entry too', async () => {
    const url = serve('https://example.com/models/webgpu.glb', glb(gltfJson()))
    const result = await render(() => fiber.useGLTF(url), fiber)
    expect(result.error).toBeUndefined()
    expect(result.value!.nodes.Triangle).toBeInstanceOf(THREE.Mesh)
    // One hook, one cache: the export is the same function on both entries
    expect(fiber.useGLTF).toBe(legacy.useGLTF)
  })

  it('resolves a .gltf’s external .bin against the file’s own directory', async () => {
    serve('https://example.com/models/sub/external.bin', bin)
    const url = serve('https://example.com/models/sub/external.gltf', gltfText(gltfJson([], { uri: 'external.bin' })))
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeUndefined()
    expect(requested).toEqual([url, 'https://example.com/models/sub/external.bin'])
    expect((result.value!.nodes.Triangle as THREE.Mesh).geometry.attributes.position.array).toEqual(positions)
  })

  it('resolves resources against the loader path set in extendLoader, as GLTFLoader.load does', async () => {
    serve('https://cdn.example.com/assets/models/a.bin', bin)
    serve('https://cdn.example.com/assets/models/a.gltf', gltfText(gltfJson([], { uri: 'a.bin' })))
    const result = await render(() =>
      useGLTF('models/a.gltf', { extendLoader: (loader) => loader.setPath('https://cdn.example.com/assets/') }),
    )
    cached.push('models/a.gltf')

    expect(result.error).toBeUndefined()
    expect(requested).toEqual([
      'https://cdn.example.com/assets/models/a.gltf',
      'https://cdn.example.com/assets/models/a.bin',
    ])
  })

  it('imports GLTFLoader on use and no decoder for an uncompressed file', async () => {
    const spies = spyImporters()
    const url = serve('https://example.com/models/plain.glb', glb(gltfJson()))
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeUndefined()
    expect(spies.gltf).toHaveBeenCalled()
    expect(spies.draco).not.toHaveBeenCalled()
    expect(spies.meshopt).not.toHaveBeenCalled()
    expect(spies.ktx2).not.toHaveBeenCalled()
  })

  it('attaches a DRACOLoader only when the file declares KHR_draco_mesh_compression', async () => {
    const spies = spyImporters()
    const url = serve('https://example.com/models/draco.glb', glb(gltfJson(['KHR_draco_mesh_compression'])))
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeUndefined()
    expect(spies.draco).toHaveBeenCalledTimes(1)
    expect(spies.meshopt).not.toHaveBeenCalled()
    expect(spies.ktx2).not.toHaveBeenCalled()
    const draco = (result.value!.parser as any).extensions.KHR_draco_mesh_compression.dracoLoader
    expect(draco.decoderPaths.wasm).toBe('https://www.gstatic.com/draco/versioned/decoders/1.5.5/draco_decoder.wasm')
  })

  it('attaches the MeshoptDecoder for EXT_ and KHR_meshopt_compression', async () => {
    const spies = spyImporters()
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
    const ext = serve('https://example.com/models/ext.glb', glb(gltfJson(['EXT_meshopt_compression'])))
    const khr = serve('https://example.com/models/khr.gltf', gltfText(gltfJson(['KHR_meshopt_compression'])))
    // The .gltf has no buffer uri: give it the triangle inline
    files[khr] = gltfText(
      gltfJson(['KHR_meshopt_compression'], {
        uri: `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`,
      }),
    )
    const result = await render(() => useGLTF([ext, khr]))

    expect(result.error).toBeUndefined()
    expect(spies.meshopt).toHaveBeenCalledTimes(2)
    expect(spies.draco).not.toHaveBeenCalled()
    for (const gltf of result.value!) expect((gltf.parser as any).options.meshoptDecoder).toBe(MeshoptDecoder)
  })

  it('attaches a KTX2Loader for KHR_texture_basisu, with detectSupport on the root renderer', async () => {
    const spies = spyImporters()
    const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js')
    const detect = stubDetectSupport(KTX2Loader)
    const url = serve('https://example.com/models/basis.glb', glb(gltfJson(['KHR_texture_basisu'])))
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeUndefined()
    expect(spies.ktx2).toHaveBeenCalledTimes(1)
    const ktx2 = (result.value!.parser as any).options.ktx2Loader
    expect(ktx2).toBeInstanceOf(KTX2Loader)
    expect(ktx2.transcoderPath).toBe(
      `https://cdn.jsdelivr.net/npm/three@0.${parseInt(THREE.REVISION, 10)}.0/examples/jsm/libs/basis/`,
    )
    expect(detect).toHaveBeenCalledTimes(1)
    expect((detect.mock.calls[0][0] as any).isWebGLRenderer).toBe(true)
  })

  it('takes decoder paths from setDecoderPath and per call, and keeps decoders set in extendLoader', async () => {
    stubDetectSupport((await import('three/examples/jsm/loaders/KTX2Loader.js')).KTX2Loader)
    const both = glb(gltfJson(['KHR_draco_mesh_compression', 'KHR_texture_basisu']))
    useGLTF.setDecoderPath({ draco: '/draco/', basis: '/basis/' })
    const a = await render(() => useGLTF(serve('https://example.com/a.glb', both)))
    const parserA = a.value!.parser as any
    expect(parserA.extensions.KHR_draco_mesh_compression.dracoLoader.decoderPaths.wasm).toBe(
      '/draco/draco_decoder.wasm',
    )
    expect(parserA.options.ktx2Loader.transcoderPath).toBe('/basis/')

    // drei's form: a string is the Draco path
    useGLTF.setDecoderPath('/draco-2/')
    const b = await render(() => useGLTF(serve('https://example.com/b.glb', both), { ktx2: '/own-basis/' }))
    const parserB = b.value!.parser as any
    expect(parserB.extensions.KHR_draco_mesh_compression.dracoLoader.decoderPaths.wasm).toBe(
      '/draco-2/draco_decoder.wasm',
    )
    expect(parserB.options.ktx2Loader.transcoderPath).toBe('/own-basis/')

    const mine = new DRACOLoader().setDecoderPath('/mine/')
    const c = await render(() =>
      useGLTF(serve('https://example.com/c.glb', both), { extendLoader: (loader) => loader.setDRACOLoader(mine) }),
    )
    expect((c.value!.parser as any).extensions.KHR_draco_mesh_compression.dracoLoader).toBe(mine)
  })

  it('keeps drei’s positional signature: useDraco = false attaches no DRACOLoader', async () => {
    const spies = spyImporters()
    const url = serve('https://example.com/models/no-draco.glb', glb(gltfJson(['KHR_draco_mesh_compression'])))
    const extendLoader = vi.fn()
    const result = await render(() => useGLTF(url, false, true, extendLoader))

    expect(extendLoader).toHaveBeenCalledTimes(1)
    expect(spies.draco).not.toHaveBeenCalled()
    // three itself refuses a Draco file without a decoder; the error names the URL
    expect(result.error.message).toBe(`Could not load ${url}: THREE.GLTFLoader: No DRACOLoader instance provided.`)
  })

  it('names the URL in a failed load and keeps the cause', async () => {
    const url = 'https://example.com/models/missing.glb'
    cached.push(url)
    const result = await render(() => useGLTF(url))

    expect(result.error).toBeInstanceOf(Error)
    expect(result.error.message).toMatch(/^Could not load https:\/\/example\.com\/models\/missing\.glb: .*404/)
    expect(result.error.cause).toBeDefined()
    expect(result.error.cause.response?.status).toBe(404)
  })

  it('caches per URL: a second use shares the result without fetching again', async () => {
    const url = serve('https://example.com/models/shared.glb', glb(gltfJson()))
    const a = await render(() => useGLTF(url))
    const b = await render(() => useGLTF(url))
    expect(b.value).toBe(a.value)
    expect(requested.filter((r) => r === url)).toHaveLength(1)
  })

  it('keeps the array identity stable across re-renders', async () => {
    const urls = [
      serve('https://example.com/models/s1.glb', glb(gltfJson())),
      serve('https://example.com/models/s2.glb', glb(gltfJson())),
    ]
    const seen = new Set<unknown>()
    let rerender!: () => void
    const result = await render(() => {
      const [, setCount] = React.useState(0)
      rerender = () => setCount((count) => count + 1)
      const value = useGLTF(urls)
      seen.add(value)
      return value
    })
    const renders = result.renders
    await act(async () => rerender())
    expect(result.renders).toBeGreaterThan(renders)
    expect(result.value).toHaveLength(2)
    expect(seen.size).toBe(1)
  })

  it('preload fills the cache before any Canvas, and clear empties it', async () => {
    const url = serve('https://example.com/models/preloaded.glb', glb(gltfJson()))
    useGLTF.preload(url)
    const a = await render(() => useGLTF(url))
    expect(a.error).toBeUndefined()
    expect(requested.filter((r) => r === url)).toHaveLength(1)

    useGLTF.clear(url)
    const b = await render(() => useGLTF(url))
    expect(b.value).not.toBe(a.value)
    expect(requested.filter((r) => r === url)).toHaveLength(2)
  })

  it('a preload of a KTX2 model waits for a useGLTF to supply the renderer', async () => {
    const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js')
    const detect = stubDetectSupport(KTX2Loader)
    const url = serve('https://example.com/models/preload-basis.glb', glb(gltfJson(['KHR_texture_basisu'])))
    useGLTF.preload(url)
    const result = await render(() => useGLTF(url))
    expect(result.error).toBeUndefined()
    expect(detect).toHaveBeenCalledTimes(1)
    expect(requested.filter((r) => r === url)).toHaveLength(1)
  })
})

//* Types ==============================
// Checked by `pnpm typecheck` (the repo tsconfig includes the tests); never called.

/**
 * gltfjsx's generated shape (6.5): `GLTF & { nodes, materials, animations }`, cast from the hook's
 * result. gltfjsx imports `GLTF` from three-stdlib, whose parser types do not match three's; with
 * three's own `GLTF` (as here) the cast compiles.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function useTypeAssertions() {
  type GLTFResult = GLTF & {
    nodes: { Triangle: THREE.Mesh }
    materials: { Red: THREE.MeshStandardMaterial }
    animations: (THREE.AnimationClip & { name: 'Spin' })[]
  }
  const { nodes, materials } = useGLTF('/model.glb') as GLTFResult
  const geometry: THREE.BufferGeometry = nodes.Triangle.geometry
  const color: THREE.Color = materials.Red.color

  // Untyped use: named maps and three's GLTF fields
  const gltf = useGLTF('/model.glb')
  const object: THREE.Object3D = gltf.nodes.anything
  const clips: THREE.AnimationClip[] = gltf.animations
  const mesh: THREE.Mesh | undefined = gltf.meshes?.anything
  const many: UseGLTFResult[] = useGLTF(['/a.glb', '/b.glb'])

  // Both signatures, preload and the decoder paths
  useGLTF('/model.glb', {
    draco: '/draco/',
    meshopt: false,
    ktx2: false,
    extendLoader: (loader) => loader.setPath('/'),
  })
  useGLTF('/model.glb', true, true, (loader) => loader.setResourcePath('/'))
  useGLTF.preload('/model.glb', { ktx2: '/basis/' })
  useGLTF.preload(['/a.glb'], '/draco/')
  useGLTF.setDecoderPath('/draco/')
  useGLTF.setDecoderPath({ draco: '/draco/', basis: '/basis/' })
  useGLTF.clear(['/a.glb'])
  // @ts-expect-error options and positional arguments do not mix
  useGLTF('/model.glb', {}, true)

  return [geometry, color, object, clips, mesh, many]
}
