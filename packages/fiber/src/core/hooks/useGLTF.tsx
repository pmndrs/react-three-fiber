// Part of the shared core chunk every entry imports. It holds no value import from three: an app
// that never calls useGLTF tree-shakes it away, and one that does downloads GLTFLoader and the
// decoders on demand (`pnpm verify-treeshake` checks both).
import { suspend, preload, clear } from 'suspend-react'
import { buildGraph } from '../utils'
import { whenThree } from '../three'
import { useStore } from './useStore'
import { loadError, useStableResults } from './loading'

import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import type { ObjectMap, R3FRenderer, ThreeCore } from '#types'

//* Types ==============================

/**
 * What `useGLTF` returns: three's GLTF result plus the named `nodes`, `materials` and `meshes`.
 *
 * `meshes` is always filled at runtime but typed optional, so gltfjsx's generated
 * `useGLTF(url) as GLTFResult` (a `GLTF & { nodes, materials }` without `meshes`) still compiles:
 * a cast needs one side assignable to the other, and a required `meshes` rules out both.
 */
export type UseGLTFResult = GLTF & Omit<ObjectMap, 'meshes'> & Partial<Pick<ObjectMap, 'meshes'>>

export interface UseGLTFOptions {
  /**
   * Attach a DRACOLoader when the file declares `KHR_draco_mesh_compression`. A string is the decoder
   * path to use for this load instead of the global one. `false` never attaches one.
   * @default true
   */
  draco?: boolean | string
  /** Attach three's MeshoptDecoder when the file declares `EXT_meshopt_compression`/`KHR_meshopt_compression`. @default true */
  meshopt?: boolean
  /**
   * Attach a KTX2Loader when the file declares `KHR_texture_basisu`. A string is the Basis transcoder
   * path to use for this load instead of the global one. `false` never attaches one.
   * @default true
   */
  ktx2?: boolean | string
  /**
   * Configure the GLTFLoader before it loads: `setPath`, `setResourcePath`, `setRequestHeader`,
   * `register(plugin)`, your own decoders. A decoder set here is kept, never replaced.
   */
  extendLoader?: (loader: GLTFLoader) => void
}

/** Where the Draco decoder and the Basis transcoder (KTX2) are fetched from. */
export interface GLTFDecoderPaths {
  /** Directory with `draco_wasm_wrapper.js` + `draco_decoder.wasm` (and `draco_decoder.js`). */
  draco?: string
  /** Directory with `basis_transcoder.js` + `basis_transcoder.wasm`. */
  basis?: string
}

type Path = string | string[]
type ResultFor<T extends Path> = T extends any[] ? UseGLTFResult[] : UseGLTFResult

//* Decoders ==============================
// Nothing here is imported until a file asks for it. GLTFLoader itself is loaded on the first
// useGLTF; each decoder only when a file declares the extension that needs it in `extensionsUsed`.
// They are three's own addons, so the decoders always match the installed GLTFLoader.

const DRACO = 'KHR_draco_mesh_compression'
const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression']
const BASISU = 'KHR_texture_basisu'

// drei's default, so a model drei already decoded hits the same browser cache.
const DRACO_CDN = 'https://www.gstatic.com/draco/versioned/decoders/1.5.5/'
// The Basis transcoder must match the KTX2Loader that drives it, so the default is the copy that
// ships with the installed three, pinned to its release: `0.<REVISION>.0` on jsDelivr.
const basisCdn = (three: ThreeCore) =>
  `https://cdn.jsdelivr.net/npm/three@0.${parseInt(three.REVISION, 10)}.0/examples/jsm/libs/basis/`

const decoderPaths: GLTFDecoderPaths = {}

/** @internal The dynamic imports, one place, so tests can see which ran. */
export const importers = {
  gltf: () => import('three/examples/jsm/loaders/GLTFLoader.js').then((m) => m.GLTFLoader),
  draco: () => import('three/examples/jsm/loaders/DRACOLoader.js').then((m) => m.DRACOLoader),
  ktx2: () => import('three/examples/jsm/loaders/KTX2Loader.js').then((m) => m.KTX2Loader),
  meshopt: () => import('three/examples/jsm/libs/meshopt_decoder.module.js').then((m) => m.MeshoptDecoder),
}

// One decoder instance per path: each owns a worker pool and loads its WASM once.
const dracoLoaders = new Map<string, Promise<DRACOLoader>>()
const ktx2Loaders = new Map<string, Promise<KTX2Loader>>()

function once<T>(cache: Map<string, Promise<T>>, key: string, create: () => Promise<T>): Promise<T> {
  let pending = cache.get(key)
  if (!pending) {
    pending = create()
    // Let a later load retry a failed import
    pending.catch(() => cache.delete(key))
    cache.set(key, pending)
  }
  return pending
}

const getDracoLoader = (path: string) =>
  once(dracoLoaders, path, () => importers.draco().then((Draco) => new Draco().setDecoderPath(path)))

const getKTX2Loader = (path: string) =>
  once(ktx2Loaders, path, () => importers.ktx2().then((KTX2) => new KTX2().setTranscoderPath(path)))

/** @internal Test-only: forget the decoder instances so the next load imports afresh. */
export function __resetGLTFDecoders(): void {
  dracoLoaders.clear()
  ktx2Loaders.clear()
  delete decoderPaths.draco
  delete decoderPaths.basis
}

//* Renderer ==============================
// A KTX2Loader picks its transcode target from the renderer's compressed-format support. useGLTF
// passes its root's renderer. A preload has none: when its file needs KTX2 it waits for the next
// useGLTF to render, which is the component that will use it. Nothing is held between renders,
// so a disposed renderer is never kept alive here.

const rendererWaiters: ((renderer: R3FRenderer) => void)[] = []
const noteRenderer = (renderer: R3FRenderer) => {
  for (const waiter of rendererWaiters.splice(0)) waiter(renderer)
}
const nextRenderer = () => new Promise<R3FRenderer>((resolve) => rendererWaiters.push(resolve))

//* Detection ==============================

const GLB_MAGIC = 0x46546c67 // 'glTF'
const GLB_CHUNK_JSON = 0x4e4f534a // 'JSON'

/**
 * Read a glTF's JSON without the loader, to see which extensions it uses. A `.glb` is a 12-byte
 * header (magic, version, length) and then chunks; the first is the JSON (length, type, bytes).
 * Anything else is JSON text. Returns `json` when the input was JSON text, so the loader is handed
 * the parsed object rather than parsing it again. Malformed input yields no extensions: the loader
 * then reports the real error.
 *
 * @internal Exported for tests.
 */
export function readGLTFExtensions(data: ArrayBuffer | string): { extensionsUsed: string[]; json?: object } {
  let json: any
  try {
    if (typeof data === 'string') {
      json = JSON.parse(data)
    } else {
      const view = new DataView(data)
      if (data.byteLength >= 12 && view.getUint32(0, true) === GLB_MAGIC) {
        if (data.byteLength < 20 || view.getUint32(16, true) !== GLB_CHUNK_JSON) return { extensionsUsed: [] }
        const length = Math.min(view.getUint32(12, true), data.byteLength - 20)
        const parsed = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)))
        // The binary container stays with the loader: its BIN chunk holds the buffers
        return { extensionsUsed: extensionsOf(parsed) }
      }
      json = JSON.parse(new TextDecoder().decode(data))
    }
  } catch {
    return { extensionsUsed: [] }
  }
  return { extensionsUsed: extensionsOf(json), json: json && typeof json === 'object' ? json : undefined }
}

const extensionsOf = (json: any): string[] =>
  Array.isArray(json?.extensionsUsed) ? json.extensionsUsed.filter((name: unknown) => typeof name === 'string') : []

//* Loading ==============================

const GLTF_CACHE = Symbol('r3f-gltf')

function toOptions(
  optionsOrDraco?: UseGLTFOptions | boolean | string,
  meshopt?: boolean,
  extendLoader?: (loader: GLTFLoader) => void,
): UseGLTFOptions {
  if (optionsOrDraco !== null && typeof optionsOrDraco === 'object') return optionsOrDraco
  return { draco: optionsOrDraco, meshopt, extendLoader }
}

/** The directory relative resources (`.bin`, textures) resolve against; as GLTFLoader.load does it. */
function resourcePathFor(three: ThreeCore, loader: GLTFLoader, url: string): string {
  if (loader.resourcePath !== '') return loader.resourcePath
  const base = three.LoaderUtils.extractUrlBase(url)
  return loader.path !== '' ? three.LoaderUtils.resolveURL(base, loader.path) : base
}

function fetchFile(three: ThreeCore, loader: GLTFLoader, url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const file = new three.FileLoader(loader.manager)
    file.setPath(loader.path)
    file.setResponseType('arraybuffer')
    file.setRequestHeader(loader.requestHeader)
    file.setWithCredentials(loader.withCredentials)
    file.load(url, (data) => resolve(data as ArrayBuffer), undefined, reject)
  })
}

async function attachDecoders(
  three: ThreeCore,
  loader: GLTFLoader,
  extensionsUsed: string[],
  options: UseGLTFOptions,
  getRenderer: () => R3FRenderer | Promise<R3FRenderer>,
): Promise<void> {
  const used = new Set(extensionsUsed)
  const pending: Promise<unknown>[] = []

  if (used.has(DRACO) && options.draco !== false && !loader.dracoLoader) {
    const path = typeof options.draco === 'string' ? options.draco : (decoderPaths.draco ?? DRACO_CDN)
    pending.push(getDracoLoader(path).then((draco) => loader.setDRACOLoader(draco)))
  }

  if (MESHOPT.some((name) => used.has(name)) && options.meshopt !== false && !loader.meshoptDecoder) {
    pending.push(importers.meshopt().then((decoder) => loader.setMeshoptDecoder(decoder)))
  }

  if (used.has(BASISU) && options.ktx2 !== false && !loader.ktx2Loader) {
    const path = typeof options.ktx2 === 'string' ? options.ktx2 : (decoderPaths.basis ?? basisCdn(three))
    pending.push(
      Promise.all([getKTX2Loader(path), getRenderer()]).then(([ktx2, renderer]) => {
        // Synchronous on both renderers in three r185+: a WebGPURenderer reads its features, which
        // an R3F root has already initialised (renderer.init()) before anything renders.
        ktx2.detectSupport(renderer as Parameters<KTX2Loader['detectSupport']>[0])
        loader.setKTX2Loader(ktx2)
      }),
    )
  }

  await Promise.all(pending)
}

async function loadGLTF(
  url: string,
  options: UseGLTFOptions,
  getRenderer: () => R3FRenderer | Promise<R3FRenderer>,
): Promise<UseGLTFResult> {
  let loader: GLTFLoader | undefined
  try {
    const [three, GLTFLoaderClass] = await Promise.all([whenThree(), importers.gltf()])
    loader = new GLTFLoaderClass()
    options.extendLoader?.(loader)
    // As GLTFLoader.load does: one extra manager item, ended once parsing is done, so a
    // LoadingManager's onLoad (drei's useProgress) does not fire between the fetch and the parse.
    loader.manager.itemStart(url)

    const data = await fetchFile(three, loader, url)
    const { extensionsUsed, json } = readGLTFExtensions(data)
    await attachDecoders(three, loader, extensionsUsed, options, getRenderer)
    const gltf = (await loader.parseAsync(
      (json ?? data) as ArrayBuffer,
      resourcePathFor(three, loader, url),
    )) as UseGLTFResult
    Object.assign(gltf, buildGraph(gltf.scene))

    loader.manager.itemEnd(url)
    return gltf
  } catch (error: any) {
    if (loader) {
      loader.manager.itemError(url)
      loader.manager.itemEnd(url)
    }
    // Keep aborts recognisable to `err.name === 'AbortError'` checks
    throw error?.name === 'AbortError' ? error : loadError(url, error)
  }
}

//* Hook ==============================
// `useGLTF` is assembled with a pure-annotated Object.assign rather than `useGLTF.preload = ...`
// statements: esbuild keeps a top-level property assignment (a side effect) and with it the whole
// module and its lazy chunks, in every app, called or not. Rollup/Vite drop either form.

/** drei's positional signature: `(path, useDraco, useMeshopt, extendLoader)`. */
type PositionalArgs = [useDraco?: boolean | string, useMeshopt?: boolean, extendLoader?: (loader: GLTFLoader) => void]

function useGLTFImpl<T extends Path>(path: T, options?: UseGLTFOptions): ResultFor<T>
function useGLTFImpl<T extends Path>(path: T, ...positional: PositionalArgs): ResultFor<T>
function useGLTFImpl<T extends Path>(
  path: T,
  optionsOrDraco?: UseGLTFOptions | boolean | string,
  useMeshopt?: boolean,
  extendLoader?: (loader: GLTFLoader) => void,
): ResultFor<T> {
  const store = useStore()
  const renderer = store.getState().internal.actualRenderer
  if (renderer) noteRenderer(renderer)

  const options = toOptions(optionsOrDraco, useMeshopt, extendLoader)
  const getRenderer = () => store.getState().internal.actualRenderer ?? nextRenderer()
  const urls = (Array.isArray(path) ? path : [path]) as string[]
  const results = urls.map((url) => suspend(() => loadGLTF(url, options, getRenderer), [GLTF_CACHE, url]))

  const stable = useStableResults(results)
  return (Array.isArray(path) ? stable : stable[0]) as ResultFor<T>
}

function preloadGLTF(path: Path, options?: UseGLTFOptions): void
function preloadGLTF(path: Path, ...positional: PositionalArgs): void
function preloadGLTF(
  path: Path,
  optionsOrDraco?: UseGLTFOptions | boolean | string,
  useMeshopt?: boolean,
  extendLoader?: (loader: GLTFLoader) => void,
): void {
  const options = toOptions(optionsOrDraco, useMeshopt, extendLoader)
  for (const url of Array.isArray(path) ? path : [path]) {
    preload(() => loadGLTF(url, options, nextRenderer), [GLTF_CACHE, url])
  }
}

/**
 * Loads a glTF/GLB model with three's GLTFLoader, with Suspense. The result carries `nodes`,
 * `materials` and `meshes` by name, and is cached per URL.
 *
 * GLTFLoader is loaded on first use. The Draco, Meshopt and KTX2 decoders are loaded only for files
 * that declare the matching extension, from the paths `useGLTF.setDecoderPath` sets.
 *
 * Note: this hook's caller must be wrapped with `React.Suspense`
 *
 * @example
 * ```jsx
 * const { scene, nodes, materials } = useGLTF('/model.glb')
 * const [a, b] = useGLTF(['/a.glb', '/b.glb'])
 * useGLTF('/model.glb', { extendLoader: (loader) => loader.setRequestHeader({ Authorization: token }) })
 * useGLTF('/model.glb', '/draco/') // drei's (path, useDraco, useMeshopt, extendLoader) also works
 * ```
 */
export const useGLTF = /* @__PURE__ */ Object.assign(useGLTFImpl, {
  /** Starts loading model(s) into the cache, so a later `useGLTF` does not wait. Safe outside a Canvas. */
  preload: preloadGLTF,

  /** Removes model(s) from the cache; the next `useGLTF` loads them again. Does not dispose anything. */
  clear: (path: Path): void => {
    for (const url of Array.isArray(path) ? path : [path]) clear([GLTF_CACHE, url])
  },

  /**
   * Where the decoders are fetched from, for every later load. To self-host, copy
   * `three/examples/jsm/libs/draco/gltf/` and `three/examples/jsm/libs/basis/` to your public folder.
   * A string sets the Draco path only (drei's signature).
   *
   * Defaults: Draco from gstatic (1.5.5, as drei), Basis from jsDelivr at the installed three's release.
   *
   * @example useGLTF.setDecoderPath({ draco: '/draco/', basis: '/basis/' })
   */
  setDecoderPath: (paths: string | GLTFDecoderPaths): void => {
    if (typeof paths === 'string') decoderPaths.draco = paths
    else Object.assign(decoderPaths, paths)
  },
})
