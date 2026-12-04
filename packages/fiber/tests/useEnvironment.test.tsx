import * as React from 'react'
import * as THREE from 'three'
import { vi } from 'vitest'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { HDRCubeTextureLoader } from 'three/examples/jsm/loaders/HDRCubeTextureLoader.js'
import { UltraHDRLoader } from 'three/examples/jsm/loaders/UltraHDRLoader.js'
import { createCanvas } from '../../test-renderer/src/createTestCanvas'
import { useEnvironment, useLoader, presetsObj } from '../src'
import { createRoot } from '../src/legacy'
import type { ReconcilerRoot } from '../src'
import { act } from './utils/act'

//* Harness ==============================
// Decoders are stubbed at the loader prototype (as in canvas.test.tsx): which decoder a source is
// routed to, the path, extensions, caching and Suspense all stay real.

type Root = ReconcilerRoot<HTMLCanvasElement>
const roots: Root[] = []
const toClear: Parameters<typeof useEnvironment.clear>[0][] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  for (const options of toClear.splice(0)) useEnvironment.clear(options)
  vi.restoreAllMocks()
})

function stub<T extends THREE.Texture>(Loader: { prototype: object }, make: () => T) {
  const loaded: { url: unknown; texture: T; path: string }[] = []
  const spy = vi.spyOn(Loader.prototype as any, 'load').mockImplementation(function (
    this: THREE.Loader,
    url: unknown,
    onLoad?: (texture: T) => void,
  ) {
    const texture = make()
    loaded.push({ url, texture, path: this.path })
    onLoad?.(texture)
    return texture
  } as any)
  return { spy, loaded }
}

const dataTexture = () => new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)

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

/** Render useEnvironment(options) in a root; resolves with what it returned (or threw). */
async function renderHook(options: Parameters<typeof useEnvironment>[0]) {
  const result: { texture?: THREE.Texture; error?: unknown; renders: number } = { renders: 0 }
  function Probe() {
    result.texture = useEnvironment(options)
    result.renders++
    return null
  }
  const root = createRoot(createCanvas())
  roots.push(root)
  await act(async () =>
    (await root.configure()).render(
      <Boundary onError={(e) => (result.error = e)}>
        <React.Suspense fallback={null}>
          <Probe />
        </React.Suspense>
      </Boundary>,
    ),
  )
  return result
}

//* Tests ==============================

describe('useEnvironment', () => {
  // First: it needs the .exr decoder import still pending, which any earlier .exr load would settle
  it('clears a preload while its decoder import is pending', async () => {
    const calls: string[] = []
    const preload = vi.spyOn(useLoader, 'preload').mockImplementation(() => {
      calls.push('preload')
    })
    const clear = vi.spyOn(useLoader, 'clear').mockImplementation(() => {
      calls.push('clear')
    })

    try {
      useEnvironment.preload({ files: 'clear-race.exr' })
      useEnvironment.clear({ files: 'clear-race.exr' })

      await vi.waitFor(() => expect(clear).toHaveBeenCalledTimes(1))
      expect(calls).toEqual(['preload', 'clear'])
      expect(clear.mock.calls[0][0]).toBe(preload.mock.calls[0][0])
      expect(clear.mock.calls[0][1]).toBe('clear-race.exr')
    } finally {
      preload.mockRestore()
      clear.mockRestore()
    }
  })

  describe('routing a source to its decoder', () => {
    it.each([
      ['a .hdr file', 'route.hdr', HDRLoader],
      ['an upper-case .HDR extension', 'route-upper.HDR', HDRLoader],
      ['a .exr file', 'route.exr', EXRLoader],
      ['an EXR data URI', 'data:application/exr;base64,AAAA', EXRLoader],
      ['an HDR data URI', 'data:application/hdr;base64,AAAA', HDRLoader],
      ['a path with a query string', 'route.hdr?v=2', HDRLoader],
      ['a path with a hash', 'route.exr#rev', EXRLoader],
    ])('loads %s as linear HDR, equirect-mapped', async (_, file, Loader) => {
      const decoder = stub(Loader, dataTexture)
      toClear.push({ files: file })
      const { texture } = await renderHook({ files: file })

      expect(decoder.spy).toHaveBeenCalledTimes(1)
      expect(decoder.loaded[0].url).toBe(file)
      expect(texture).toBe(decoder.loaded[0].texture)
      expect(texture!.mapping).toBe(THREE.EquirectangularReflectionMapping)
      expect(texture!.colorSpace).toBe('srgb-linear')
    })

    it.each([
      ['a .png file', 'route.png'],
      ['a PNG data URI', 'data:image/png;base64,AAAA'],
      ['a .avif file', 'route.avif'],
    ])('loads %s as an sRGB equirect image', async (_, file) => {
      const image = stub(THREE.TextureLoader, () => new THREE.Texture())
      toClear.push({ files: file })
      const { texture } = await renderHook({ files: file })

      expect(image.spy).toHaveBeenCalledTimes(1)
      expect(texture).toBe(image.loaded[0].texture)
      expect(texture!.mapping).toBe(THREE.EquirectangularReflectionMapping)
      expect(texture!.colorSpace).toBe('srgb')
    })

    it('loads six LDR faces as one sRGB cube texture', async () => {
      const faces = ['c-px.png', 'c-nx.png', 'c-py.png', 'c-ny.png', 'c-pz.png', 'c-nz.png']
      const cube = stub(THREE.CubeTextureLoader, () => new THREE.CubeTexture())
      toClear.push({ files: faces })
      const { texture } = await renderHook({ files: faces })

      expect(cube.spy).toHaveBeenCalledTimes(1)
      expect(cube.loaded[0].url).toEqual(faces)
      expect(texture).toBe(cube.loaded[0].texture)
      expect(texture!.mapping).toBe(THREE.CubeReflectionMapping)
      expect(texture!.colorSpace).toBe('srgb')
    })

    it('loads six .hdr faces through the HDR cube loader, as linear HDR', async () => {
      const faces = ['h-px.hdr', 'h-nx.hdr', 'h-py.hdr', 'h-ny.hdr', 'h-pz.hdr', 'h-nz.hdr']
      // HDRCubeTextureLoader returns a CubeTexture, not a DataTexture: linear comes from the format
      const cube = stub(HDRCubeTextureLoader, () => new THREE.CubeTexture())
      toClear.push({ files: faces })
      const { texture } = await renderHook({ files: faces })

      expect(cube.loaded[0].url).toEqual(faces)
      expect(texture!.mapping).toBe(THREE.CubeReflectionMapping)
      expect(texture!.colorSpace).toBe('srgb-linear')
    })

    it('loads the default cube faces when given no source', async () => {
      const cube = stub(THREE.CubeTextureLoader, () => new THREE.CubeTexture())
      toClear.push({})
      await renderHook({})

      expect(cube.loaded[0].url).toEqual(['/px.png', '/nx.png', '/py.png', '/ny.png', '/pz.png', '/nz.png'])
    })

    it('throws for an extension it cannot decode', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { error } = await renderHook({ files: 'scene.glb' })
      expect(String(error)).toContain('Unrecognized file extension: scene.glb')
      expect(() => useEnvironment.preload({ files: 'scene.glb' })).toThrow('Unrecognized file extension')
      expect(() => useEnvironment.clear({ files: 'scene.glb' })).toThrow('Unrecognized file extension')
    })
  })

  describe('options', () => {
    it('an explicit colorSpace overrides the one the format implies', async () => {
      stub(HDRLoader, dataTexture)
      toClear.push({ files: 'colorspace.hdr' })
      const { texture } = await renderHook({ files: 'colorspace.hdr', colorSpace: 'srgb' })

      expect(texture!.colorSpace).toBe('srgb')
    })

    it('sets the loader path and hands the loader to `extensions` before loading', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      const extensions = vi.fn((loader: THREE.Loader) => {
        // Runs before load: what it configures is what the load sees
        expect(decoder.spy).not.toHaveBeenCalled()
        loader.setRequestHeader({ 'x-test': '1' })
      })
      toClear.push({ files: 'with-path.hdr' })
      await renderHook({ files: 'with-path.hdr', path: '/assets/', extensions })

      expect(extensions).toHaveBeenCalled()
      expect(extensions.mock.calls[0][0]).toBeInstanceOf(HDRLoader)
      expect(decoder.loaded[0].path).toBe('/assets/')
    })

    it('a preset loads its file from the preset CDN, ignoring files and path', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      toClear.push({ preset: 'forest' })
      await renderHook({ preset: 'forest', files: 'ignored.exr', path: '/ignored/' })

      expect(decoder.loaded[0].url).toBe(presetsObj.forest)
      expect(decoder.loaded[0].path).toMatch(/^https:\/\/.*\/hdri\/$/)
    })

    it('rejects an unknown preset, naming the valid ones', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { error } = await renderHook({ preset: 'mars' as any })
      expect(String(error)).toContain('Preset must be one of: ' + Object.keys(presetsObj).join(', '))
      expect(() => useEnvironment.preload({ preset: 'mars' as any })).toThrow('Preset must be one of')
      expect(() => useEnvironment.clear({ preset: 'mars' as any })).toThrow('Preset must be one of')
    })
  })

  describe('cache', () => {
    it('shares one load between consumers of the same file', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      toClear.push({ files: 'shared.hdr' })
      const a = await renderHook({ files: 'shared.hdr' })
      const b = await renderHook({ files: 'shared.hdr' })

      expect(decoder.spy).toHaveBeenCalledTimes(1)
      expect(a.texture).toBe(b.texture)
    })

    it('preload warms the cache, with the same path and extensions, so the hook does not load again', async () => {
      const decoder = stub(EXRLoader, dataTexture)
      const extensions = vi.fn()
      toClear.push({ files: 'preloaded.exr' })
      useEnvironment.preload({ files: 'preloaded.exr', path: '/hdri/', extensions })

      await vi.waitFor(() => expect(decoder.spy).toHaveBeenCalledTimes(1))
      expect(decoder.loaded[0].path).toBe('/hdri/')
      expect(extensions).toHaveBeenCalledWith(expect.any(EXRLoader))

      const { texture } = await renderHook({ files: 'preloaded.exr', path: '/hdri/' })
      expect(decoder.spy).toHaveBeenCalledTimes(1)
      expect(texture).toBe(decoder.loaded[0].texture)
    })

    it('preload resolves a preset to its file', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      toClear.push({ preset: 'dawn' })
      useEnvironment.preload({ preset: 'dawn' })

      await vi.waitFor(() => expect(decoder.spy).toHaveBeenCalledTimes(1))
      expect(decoder.loaded[0].url).toBe(presetsObj.dawn)
    })

    it('clear drops the cached texture so the next use loads it again', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      toClear.push({ files: 'cleared.hdr' })
      const first = await renderHook({ files: 'cleared.hdr' })

      useEnvironment.clear({ files: 'cleared.hdr' })
      const second = await renderHook({ files: 'cleared.hdr' })

      expect(decoder.spy).toHaveBeenCalledTimes(2)
      expect(second.texture).not.toBe(first.texture)
    })

    it('clear resolves a preset to the same cache entry the hook used', async () => {
      const decoder = stub(HDRLoader, dataTexture)
      await renderHook({ preset: 'night' })
      useEnvironment.clear({ preset: 'night' })
      await renderHook({ preset: 'night' })
      useEnvironment.clear({ preset: 'night' })

      expect(decoder.spy).toHaveBeenCalledTimes(2)
    })

    it('clear for a format whose decoder never loaded is a no-op', () => {
      const clear = vi.spyOn(useLoader, 'clear')
      // Nothing before this test asks for the .jpg decoder: the .jpg tests come last in this file,
      // and the module is fresh per file
      expect(() => useEnvironment.clear({ files: 'data:image/jpeg;base64,never' })).not.toThrow()
      expect(clear).not.toHaveBeenCalled()
    })
  })

  describe('.jpg', () => {
    // The .jpg decoder fetches the bytes once with FileLoader, then lets UltraHDRLoader validate
    // them: a gain map decodes as linear HDR, anything else decodes from the same bytes as an image.
    function stubFetch() {
      const requests: { url: string; path: string; headers: Record<string, string> }[] = []
      vi.spyOn(THREE.FileLoader.prototype, 'load').mockImplementation(function (
        this: THREE.FileLoader,
        url: string,
        onLoad?: (data: ArrayBuffer) => void,
      ) {
        requests.push({ url, path: this.path, headers: this.requestHeader })
        onLoad?.(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)
      } as any)
      return requests
    }

    function stubObjectURLs() {
      const revoked: string[] = []
      const statics = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
      Object.assign(URL, {
        createObjectURL: () => 'blob:jpeg',
        revokeObjectURL: (url: string) => revoked.push(url),
      })
      return { revoked, restore: () => Object.assign(URL, statics) }
    }

    it('an Ultra HDR file decodes to linear HDR data, fetched with the loader settings', async () => {
      const requests = stubFetch()
      vi.spyOn(UltraHDRLoader.prototype, 'parse').mockImplementation(((
        _buffer: ArrayBuffer,
        onLoad: (texData: object) => void,
      ) => {
        onLoad({ data: new Uint16Array(4), width: 1, height: 1, type: THREE.HalfFloatType })
      }) as any)
      const image = vi.spyOn(THREE.ImageLoader.prototype, 'load')
      toClear.push({ files: 'gainmap.jpg' })
      const { texture } = await renderHook({
        files: 'gainmap.jpg',
        path: '/jpg/',
        extensions: (loader) => loader.setRequestHeader({ 'x-test': '1' }),
      })

      expect(requests).toEqual([{ url: 'gainmap.jpg', path: '/jpg/', headers: { 'x-test': '1' } }])
      expect(image).not.toHaveBeenCalled()
      expect((texture as THREE.DataTexture).isDataTexture).toBe(true)
      expect(texture!.type).toBe(THREE.HalfFloatType)
      expect(texture!.flipY).toBe(true)
      expect(texture!.mapping).toBe(THREE.EquirectangularReflectionMapping)
      expect(texture!.colorSpace).toBe('srgb-linear')
    })

    it.each([
      ['a .jpg file', 'plain.jpg'],
      ['a .jpeg file', 'plain.jpeg'],
      ['a JPEG data URI', 'data:image/jpeg;base64,plain'],
    ])('%s without a gain map decodes as an sRGB image from the bytes already fetched', async (_, file) => {
      const requests = stubFetch()
      const img = document.createElement('img')
      const image = vi.spyOn(THREE.ImageLoader.prototype, 'load').mockImplementation(((
        url: string,
        onLoad?: (image: HTMLImageElement) => void,
      ) => {
        onLoad?.(img)
      }) as any)
      const urls = stubObjectURLs()

      try {
        toClear.push({ files: file })
        const { texture } = await renderHook({ files: file })

        // One fetch; the image decodes from a blob of those bytes, which is then released
        expect(requests).toHaveLength(1)
        expect(image.mock.calls[0][0]).toBe('blob:jpeg')
        expect(urls.revoked).toEqual(['blob:jpeg'])
        expect(texture!.image).toBe(img)
        expect((texture as THREE.DataTexture).isDataTexture).toBeUndefined()
        expect(texture!.mapping).toBe(THREE.EquirectangularReflectionMapping)
        expect(texture!.colorSpace).toBe('srgb')
      } finally {
        urls.restore()
      }
    })

    it('surfaces a decode failure as an error and still releases the blob URL', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(THREE.FileLoader.prototype, 'load').mockImplementation(((
        _url: string,
        onLoad?: (data: ArrayBuffer) => void,
      ) => {
        onLoad?.(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)
      }) as any)
      const failure = new Error('decode failed')
      vi.spyOn(THREE.ImageLoader.prototype, 'load').mockImplementation(((
        _url: string,
        _onLoad: unknown,
        _onProgress: unknown,
        onError?: (error: unknown) => void,
      ) => {
        onError?.(failure)
      }) as any)
      const revokeObjectURL = vi.fn()
      const statics = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
      Object.assign(URL, { createObjectURL: () => 'blob:broken', revokeObjectURL })

      try {
        toClear.push({ files: './broken.jpg' })
        const { error, texture } = await renderHook({ files: './broken.jpg' })

        expect(texture).toBeUndefined()
        // useLoader names the URL and keeps the decoder's own error as the cause.
        expect((error as Error).message).toBe('Could not load ./broken.jpg: decode failed')
        expect((error as Error & { cause?: unknown }).cause).toBe(failure)
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:broken')
      } finally {
        Object.assign(URL, statics)
      }
    })
  })
})
