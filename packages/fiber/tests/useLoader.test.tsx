import * as React from 'react'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import * as THREE from 'three'

import { createRoot, useLoader, ObjectMap, extend } from '../src'

describe('useLoader', () => {
  let root: ReturnType<typeof createRoot> = null!

  beforeEach(() => {
    root = createRoot(document.createElement('canvas'))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('can handle useLoader hook', async () => {
    const MockMesh = new THREE.Mesh()
    MockMesh.name = 'Scene'

    interface GLTF {
      scene: THREE.Object3D
    }
    class GLTFLoader extends THREE.Loader<GLTF, string> {
      load(url: string, onLoad: (gltf: GLTF) => void): void {
        onLoad({ scene: MockMesh })
      }
    }

    let gltf!: GLTF & ObjectMap
    const Component = () => {
      gltf = useLoader(GLTFLoader, '/suzanne.glb')
      return <primitive object={gltf.scene} />
    }

    const store = await act(async () => root.render(<Component />))
    const { scene } = store.getState()

    // Camera is at [0], rendered content starts at [1]
    expect(scene.children[1]).toBe(MockMesh)
    expect(gltf.scene).toBe(MockMesh)
    expect(gltf.nodes.Scene).toBe(MockMesh)
  })

  it('can handle useLoader hook with an array of strings', async () => {
    // Use unique URLs to avoid any cache collision with other tests
    const URL_MESH = '/array-test-mesh.glb'
    const URL_GROUP = '/array-test-group.glb'

    const MockMesh = new THREE.Mesh()
    const MockGroup = new THREE.Group()
    const mat1 = new THREE.MeshBasicMaterial()
    mat1.name = 'Mat 1'
    const mesh1 = new THREE.Mesh(new THREE.BoxGeometry(2, 2), mat1)
    mesh1.name = 'Mesh 1'
    const mat2 = new THREE.MeshBasicMaterial()
    mat2.name = 'Mat 2'
    const mesh2 = new THREE.Mesh(new THREE.BoxGeometry(2, 2), mat2)
    mesh2.name = 'Mesh 2'
    MockGroup.add(mesh1, mesh2)

    // Use URL-based mock instead of mockImplementationOnce since
    // individual suspend calls may re-render and call load multiple times
    class ArrayTestLoader extends THREE.Loader {
      load = vi.fn((url: string, onLoad: (result: any) => void) => {
        if (url === URL_MESH) onLoad(MockMesh)
        else if (url === URL_GROUP) onLoad(MockGroup)
      })
    }

    const extensions = vi.fn()

    const Component = () => {
      const [mockMesh, mockScene] = useLoader(ArrayTestLoader, [URL_MESH, URL_GROUP], extensions)

      return (
        <>
          <primitive object={mockMesh as THREE.Mesh} />
          <primitive object={mockScene as THREE.Scene} />
        </>
      )
    }

    const store = await act(async () => root.render(<Component />))
    const { scene } = store.getState()

    // Camera is at [0], rendered content starts at [1]
    expect(scene.children[1]).toBe(MockMesh)
    expect(scene.children[2]).toBe(MockGroup)
    // Extensions called once per URL (may be called more due to re-renders, but at least 2)
    expect(extensions.mock.calls.length).toBeGreaterThanOrEqual(2)

    // Clean up cache
    useLoader.clear(ArrayTestLoader, [URL_MESH, URL_GROUP])
  })

  it('can handle useLoader with an existing loader instance', async () => {
    class Loader extends THREE.Loader<null, string> {
      load(_url: string, onLoad: (result: null) => void): void {
        onLoad(null)
      }
    }

    const loader = new Loader()
    let proto!: Loader

    function Test(): null {
      return useLoader(loader, '', (loader) => (proto = loader))
    }
    await act(async () => root.render(<Test />))

    expect(proto).toBe(loader)
  })

  it('can handle useLoader with a loader extension', async () => {
    class Loader extends THREE.Loader<null, string> {
      load(_url: string, onLoad: (result: null) => void): void {
        onLoad(null)
      }
    }

    let proto!: Loader

    function Test(): null {
      return useLoader(Loader, '', (loader) => (proto = loader))
    }
    await act(async () => root.render(<Test />))

    expect(proto).toBeInstanceOf(Loader)
  })

  it('useLoader.preload with array caches each URL individually', async () => {
    const loadCalls: string[] = []

    class TestLoader extends THREE.Loader<string, string> {
      load(url: string, onLoad: (result: string) => void): void {
        loadCalls.push(url)
        onLoad(`loaded:${url}`)
      }
    }

    const URL_A = '/model-a.glb'
    const URL_B = '/model-b.glb'

    // Preload with an array - this should cache each URL individually
    useLoader.preload(TestLoader, [URL_A, URL_B])

    // Wait for preload promises to resolve
    await new Promise((resolve) => setTimeout(resolve, 10))

    // Clear load tracking to isolate the useLoader calls
    const preloadCallCount = loadCalls.length
    expect(preloadCallCount).toBe(2) // Both URLs should have been loaded

    // Now use useLoader with individual URLs - should hit cache, not reload
    let resultA: string | undefined
    let resultB: string | undefined

    const ComponentA = () => {
      resultA = useLoader(TestLoader, URL_A)
      return null
    }

    const ComponentB = () => {
      resultB = useLoader(TestLoader, URL_B)
      return null
    }

    await act(async () => root.render(<ComponentA />))
    await act(async () => root.render(<ComponentB />))

    // The loader should NOT have been called again - cache should have been hit
    expect(loadCalls.length).toBe(2) // Still just the 2 preload calls
    expect(resultA).toBe(`loaded:${URL_A}`)
    expect(resultB).toBe(`loaded:${URL_B}`)

    // Clean up cache for other tests
    useLoader.clear(TestLoader, [URL_A, URL_B])
  })

  // #3711: a custom cacheKey lets URLs that change per request (signed/auth URLs) reuse the
  // same cached asset instead of reloading.
  it('reuses the cache across changing input URLs when a stable cacheKey is given', async () => {
    const loadCalls: string[] = []
    class TestLoader extends THREE.Loader<string, string> {
      load(url: string, onLoad: (result: string) => void): void {
        loadCalls.push(url)
        onLoad(`loaded:${url}`)
      }
    }

    const CACHE_KEY = '/model.glb'
    const SIGNED_A = '/model.glb?token=aaa'
    const SIGNED_B = '/model.glb?token=bbb'

    let result: string | undefined
    const Comp = ({ url }: { url: string }) => {
      result = useLoader(TestLoader, url, undefined, undefined, CACHE_KEY)
      return null
    }

    await act(async () => root.render(<Comp url={SIGNED_A} />))
    expect(loadCalls).toEqual([SIGNED_A])
    expect(result).toBe(`loaded:${SIGNED_A}`)

    // A different signed URL but the SAME cache key → served from cache, no reload.
    await act(async () => root.render(<Comp url={SIGNED_B} />))
    expect(loadCalls).toEqual([SIGNED_A])
    expect(result).toBe(`loaded:${SIGNED_A}`)

    useLoader.clear(TestLoader, SIGNED_A, CACHE_KEY)
  })

  it('preload and clear honor a custom cacheKey', async () => {
    const loadCalls: string[] = []
    class TestLoader extends THREE.Loader<string, string> {
      load(url: string, onLoad: (result: string) => void): void {
        loadCalls.push(url)
        onLoad(`loaded:${url}`)
      }
    }

    const CACHE_KEY = '/asset.bin'
    const SIGNED = '/asset.bin?sig=xyz'

    // Preload the real (signed) URL but cache it under the stable key.
    useLoader.preload(TestLoader, SIGNED, undefined, undefined, CACHE_KEY)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(loadCalls).toEqual([SIGNED])

    // useLoader with the same cache key (yet another signed URL) hits the preloaded entry.
    let result: string | undefined
    const Comp = () => {
      result = useLoader(TestLoader, '/asset.bin?sig=other', undefined, undefined, CACHE_KEY)
      return null
    }
    await act(async () => root.render(<Comp />))
    expect(loadCalls).toEqual([SIGNED])
    expect(result).toBe(`loaded:${SIGNED}`)

    // clear with the cache key removes the entry.
    useLoader.clear(TestLoader, SIGNED, CACHE_KEY)
  })

  it.each([
    { urls: ['/a.glb', '/b.glb'], keys: ['a'] },
    { urls: ['/a.glb'], keys: ['a', 'b'] },
  ])('rejects mismatched cache keys before calling the loader (%#)', ({ urls, keys }) => {
    class TestLoader extends THREE.Loader<string, string> {
      loadAsync = vi.fn(async (url: string) => url)
    }

    const loader = new TestLoader()
    const message = 'useLoader requires one cache key per input'

    const Component = () => {
      useLoader(loader, urls, undefined, undefined, keys)
      return null
    }

    expect(() => renderToString(<Component />)).toThrow(message)
    expect(() => useLoader.preload(loader, urls, undefined, undefined, keys)).toThrow(message)
    expect(() => useLoader.clear(loader, urls, keys)).toThrow(message)
    expect(loader.loadAsync).not.toHaveBeenCalled()
  })

  it('can abort loader with loadAsync and clears suspend', async () => {
    const URL_SLOW = '/slow-load.glb'
    let abortCalled = false
    let loadCompleted = false
    let loadAsyncCalled = false

    class AbortableLoader extends THREE.Loader<string, string> {
      private abortController: (() => void) | null = null

      // Implement loadAsync for abort support
      loadAsync(url: string, onProgress?: (event: ProgressEvent) => void): Promise<string> {
        loadAsyncCalled = true
        return new Promise<string>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            loadCompleted = true
            this.abortController = null
            resolve(`loaded:${url}`)
          }, 5000) // 5 second load time

          // Store abort handler
          this.abortController = () => {
            abortCalled = true
            clearTimeout(timeoutId)
            reject(new Error('Load aborted'))
          }
        })
      }

      // Standard load method (won't be used since loadAsync exists)
      load(url: string, onLoad: (result: string) => void): void {
        onLoad(`loaded:${url}`)
      }

      // Override abort to call our controller
      abort(): this {
        if (this.abortController) {
          this.abortController()
          this.abortController = null
        }
        return super.abort()
      }
    }

    const Component = () => {
      const result = useLoader(AbortableLoader, URL_SLOW)
      return <mesh name={result} />
    }

    // Start rendering (will suspend and trigger loadAsync)
    // Use async act to properly handle Suspense
    await act(async () => {
      root.render(
        <React.Suspense fallback={<mesh name="loading" />}>
          <Component />
        </React.Suspense>,
      )
      // Give time for suspend-react to start the load
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    // Verify loadAsync was called (component suspended and triggered the loader)
    expect(loadAsyncCalled).toBe(true)
    expect(loadCompleted).toBe(false)

    // Get the loader instance and abort
    const loaderInstance = useLoader.loader(AbortableLoader)
    loaderInstance.abort()

    // Verify abort was called
    expect(abortCalled).toBe(true)
    expect(loadCompleted).toBe(false)

    // Clear the cache to ensure suspend is cleared
    useLoader.clear(AbortableLoader, URL_SLOW)

    // Reset flags for second load attempt
    loadAsyncCalled = false
    abortCalled = false

    // Verify the suspended load is no longer cached
    // If we try to use it again, it should start a fresh load
    const Component2 = () => {
      const result = useLoader(AbortableLoader, URL_SLOW)
      return <mesh name={result} />
    }

    // This should trigger a new load since cache was cleared
    await act(async () => {
      root.render(
        <React.Suspense fallback={<mesh name="loading2" />}>
          <Component2 />
        </React.Suspense>,
      )
      // Give time for suspend-react to start the new load
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    // Verify a new load started
    expect(loadAsyncCalled).toBe(true)
    expect(abortCalled).toBe(false) // No abort on this new attempt yet

    // Clean up
    const newLoader = useLoader.loader(AbortableLoader)
    newLoader.abort()
    useLoader.clear(AbortableLoader, URL_SLOW)
  })

  describe('loadAsync rejections', () => {
    /** Renders useLoader with a loader whose loadAsync rejects with `rejection`; returns what the boundary caught */
    async function catchLoadError(url: string, rejection: unknown) {
      class FailingLoader extends THREE.Loader<string, string> {
        loadAsync(_url: string): Promise<string> {
          return Promise.reject(rejection)
        }
        load(_url: string, _onLoad: (result: string) => void): void {}
      }

      const originalError = console.error
      console.error = vi.fn()

      let caughtError: any = null
      class TestErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean }> {
        state = { hasError: false }
        static getDerivedStateFromError() {
          return { hasError: true }
        }
        componentDidCatch(error: Error) {
          caughtError = error
        }
        render() {
          if (this.state.hasError) return null
          return this.props.children
        }
      }

      const Component = () => {
        const result = useLoader(FailingLoader, url)
        return <mesh name={result} />
      }

      try {
        await act(async () => {
          root.render(
            <TestErrorBoundary>
              <React.Suspense fallback={null}>
                <Component />
              </React.Suspense>
            </TestErrorBoundary>,
          )
        })
      } finally {
        console.error = originalError
        useLoader.clear(FailingLoader, url)
      }

      return caughtError
    }

    it('names the URL when loadAsync rejects', async () => {
      const URL_BLOCKED = '/hdri/blocked.exr'
      const networkError = new TypeError('Failed to fetch')

      const caughtError = await catchLoadError(URL_BLOCKED, networkError)

      expect(caughtError).toBeInstanceOf(Error)
      expect(caughtError.message).toBe(`Could not load ${URL_BLOCKED}: Failed to fetch`)
      expect(caughtError.cause).toBe(networkError)
    })

    it('gives a readable message for an Event rejection', async () => {
      // ImageLoader (and so TextureLoader) rejects with the image's `error` Event, which has no message
      const URL_IMAGE = '/textures/missing.png'
      const event = new Event('error')

      const caughtError = await catchLoadError(URL_IMAGE, event)

      expect(caughtError.message).toBe(`Could not load ${URL_IMAGE}: error`)
      expect(caughtError.cause).toBe(event)
    })

    it('rethrows an AbortError unwrapped', async () => {
      const abortError = new DOMException('The operation was aborted.', 'AbortError')

      const caughtError = await catchLoadError('/aborted.glb', abortError)

      expect(caughtError).toBe(abortError)
      expect(caughtError.name).toBe('AbortError')
    })
  })
})
