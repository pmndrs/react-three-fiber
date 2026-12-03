//* Environment Tests ==============================
// Behaviour of <Environment>: which scene fields each source writes, that unmounting puts the
// scene back the way it was, that textures and render targets it owns are released, and how the
// custom-scene (portal) path films its children. Decoders are stubbed at the loader prototype, the
// same seam canvas.test.tsx uses, so routing, caching, Suspense and the scene writes stay real.

import * as React from 'react'
import * as THREE from 'three'
import * as WebGPU from 'three/webgpu'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { GroundedSkybox } from 'three/examples/jsm/objects/GroundedSkybox.js'
import { createCanvas } from '../../test-renderer/src/createTestCanvas'
import { Environment, EnvironmentPortal, useEnvironment, createRoot as createDefaultRoot } from '../src'
import { createRoot as createLegacyRoot } from '../src/legacy'
import type { ReconcilerRoot, RootStore } from '../src'
import { act, advanceFrames } from './utils/act'

//* Harness ==============================

type Root = ReconcilerRoot<HTMLCanvasElement>
const roots: Root[] = []

function legacyRoot(): Root {
  const root = createLegacyRoot(createCanvas())
  roots.push(root)
  return root
}

function defaultRoot(): Root {
  const root = createDefaultRoot(createCanvas())
  roots.push(root)
  return root
}

async function render(root: Root, children: React.ReactNode): Promise<RootStore> {
  return act(async () => (await root.configure()).render(children))
}

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  vi.restoreAllMocks()
})

// A .hdr decoder that hands back a fresh one-texel DataTexture per URL. `hold` keeps a URL pending
// until `release(url)`, to observe the scene while the environment is suspended.
function stubHDR({ hold = [] as string[] } = {}) {
  const loaded = new Map<string, THREE.DataTexture>()
  const pending = new Map<string, () => void>()
  const spy = vi.spyOn(HDRLoader.prototype, 'load').mockImplementation(((
    url: string,
    onLoad?: (texture: THREE.DataTexture, texData: object) => void,
  ) => {
    const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    loaded.set(url, texture)
    const settle = () => onLoad?.(texture, {})
    if (hold.includes(url)) pending.set(url, settle)
    else settle()
    return texture
  }) as any)
  return {
    spy,
    loaded,
    release: (url: string) => pending.get(url)!(),
  }
}

// Every test loads distinct URLs, but the suspend-react cache is module-wide: drop what we loaded
const cleared: string[] = []
function files(name: string) {
  cleared.push(name)
  return name
}
afterEach(() => {
  for (const file of cleared.splice(0)) useEnvironment.clear({ files: file })
})

//* Scene writes and restoration ==============================

describe('Environment', () => {
  describe('map', () => {
    it('lights the scene with the map and leaves the background alone by default', async () => {
      const map = new THREE.CubeTexture()
      const store = await render(legacyRoot(), <Environment map={map} />)
      const { scene } = store.getState()

      expect(scene.environment).toBe(map)
      expect(scene.background).toBeNull()
    })

    it.each([
      [true, true, true],
      ['only', false, true],
      [false, true, false],
    ] as const)('background=%s writes environment=%s, background=%s', async (background, env, bg) => {
      const map = new THREE.CubeTexture()
      const store = await render(legacyRoot(), <Environment map={map} background={background} />)
      const { scene } = store.getState()

      expect(scene.environment === map).toBe(env)
      expect(scene.background === map).toBe(bg)
    })

    it('restores the exact previous environment, background and scene properties on unmount', async () => {
      const root = legacyRoot()
      const store = await render(root, null)
      const { scene } = store.getState()

      // What the app had before <Environment> mounted
      const prevEnv = new THREE.Texture()
      const prevBg = new THREE.Color('red')
      scene.environment = prevEnv
      scene.background = prevBg
      scene.backgroundBlurriness = 0.25
      scene.backgroundIntensity = 0.5
      scene.backgroundRotation.set(0.1, 0.2, 0.3)
      scene.environmentIntensity = 0.75
      scene.environmentRotation.set(0.4, 0.5, 0.6)

      const map = new THREE.CubeTexture()
      await render(
        root,
        <Environment
          map={map}
          background
          backgroundBlurriness={0.9}
          backgroundIntensity={2}
          backgroundRotation={[1, 2, 3]}
          environmentIntensity={3}
          environmentRotation={[0, Math.PI, 0]}
        />,
      )

      expect(scene.environment).toBe(map)
      expect(scene.background).toBe(map)
      expect(scene.backgroundBlurriness).toBe(0.9)
      expect(scene.backgroundIntensity).toBe(2)
      expect(scene.backgroundRotation.toArray().slice(0, 3)).toEqual([1, 2, 3])
      expect(scene.environmentIntensity).toBe(3)
      expect(scene.environmentRotation.y).toBeCloseTo(Math.PI)

      await render(root, null)

      expect(scene.environment).toBe(prevEnv)
      expect(scene.background).toBe(prevBg)
      expect(scene.backgroundBlurriness).toBe(0.25)
      expect(scene.backgroundIntensity).toBe(0.5)
      expect(scene.backgroundRotation.toArray().slice(0, 3)).toEqual([0.1, 0.2, 0.3])
      expect(scene.environmentIntensity).toBe(0.75)
      expect(scene.environmentRotation.toArray().slice(0, 3)).toEqual([0.4, 0.5, 0.6])
    })

    it('applies the defaults for scene properties it is not given', async () => {
      const root = legacyRoot()
      const store = await render(root, null)
      const { scene } = store.getState()
      scene.backgroundIntensity = 0.3
      scene.environmentRotation.set(1, 1, 1)

      await render(root, <Environment map={new THREE.CubeTexture()} />)

      expect(scene.backgroundIntensity).toBe(1)
      expect(scene.environmentRotation.toArray().slice(0, 3)).toEqual([0, 0, 0])
    })

    it('switches to a new map and still restores the original value, not the intermediate one', async () => {
      const root = legacyRoot()
      const store = await render(root, null)
      const { scene } = store.getState()
      const original = new THREE.Texture()
      scene.environment = original

      const a = new THREE.CubeTexture()
      const b = new THREE.CubeTexture()
      await render(root, <Environment map={a} />)
      expect(scene.environment).toBe(a)

      await render(root, <Environment map={b} />)
      expect(scene.environment).toBe(b)

      await render(root, null)
      expect(scene.environment).toBe(original)
    })

    it('writes to a scene passed directly or by ref, and leaves the default scene untouched', async () => {
      const own = new THREE.Scene()
      const viaRef = new THREE.Scene()
      const ref = { current: viaRef }
      const a = new THREE.CubeTexture()
      const b = new THREE.CubeTexture()

      const root = legacyRoot()
      const store = await render(
        root,
        <>
          <Environment map={a} scene={own} background />
          <Environment map={b} scene={ref} />
        </>,
      )

      expect(own.environment).toBe(a)
      expect(own.background).toBe(a)
      expect(viaRef.environment).toBe(b)
      expect(viaRef.background).toBeNull()
      expect(store.getState().scene.environment).toBeNull()

      await render(root, null)
      expect(own.environment).toBeNull()
      expect(own.background).toBeNull()
      expect(viaRef.environment).toBeNull()
    })

    it('does not dispose a map it was handed', async () => {
      const map = new THREE.CubeTexture()
      const dispose = vi.spyOn(map, 'dispose')
      const root = legacyRoot()
      await render(root, <Environment map={map} />)
      await render(root, null)

      expect(dispose).not.toHaveBeenCalled()
    })
  })

  //* Loaded sources ==============================

  describe('files', () => {
    it('suspends without touching the scene until the file has loaded, then applies it', async () => {
      const url = files('env-suspend.hdr')
      const hdr = stubHDR({ hold: [url] })
      const root = legacyRoot()
      const store = await render(
        root,
        <React.Suspense fallback={null}>
          <Environment files={url} background />
        </React.Suspense>,
      )
      const { scene } = store.getState()

      expect(hdr.spy).toHaveBeenCalledTimes(1)
      expect(scene.environment).toBeNull()
      expect(scene.background).toBeNull()

      await act(async () => hdr.release(url))

      const texture = hdr.loaded.get(url)!
      expect(scene.environment).toBe(texture)
      expect(scene.background).toBe(texture)
      expect(texture.mapping).toBe(THREE.EquirectangularReflectionMapping)
    })

    it('disposes the texture it loaded when unmounted, and restores the scene', async () => {
      const url = files('env-dispose.hdr')
      const hdr = stubHDR()
      const root = legacyRoot()
      const store = await render(root, <Environment files={url} />)
      const texture = hdr.loaded.get(url)!
      const dispose = vi.spyOn(texture, 'dispose')

      expect(store.getState().scene.environment).toBe(texture)
      await render(root, null)

      expect(dispose).toHaveBeenCalledTimes(1)
      expect(store.getState().scene.environment).toBeNull()
    })

    it('switching files disposes the previous texture and applies the new one', async () => {
      const first = files('env-first.hdr')
      const second = files('env-second.hdr')
      const hdr = stubHDR()
      const root = legacyRoot()
      const store = await render(root, <Environment files={first} />)
      const a = hdr.loaded.get(first)!
      const disposeA = vi.spyOn(a, 'dispose')

      await render(root, <Environment files={second} />)
      const b = hdr.loaded.get(second)!

      expect(store.getState().scene.environment).toBe(b)
      expect(disposeA).toHaveBeenCalledTimes(1)
    })

    it('maps the deprecated `blur` onto backgroundBlurriness', async () => {
      const url = files('env-blur.hdr')
      stubHDR()
      const store = await render(legacyRoot(), <Environment files={url} background blur={0.4} />)

      expect(store.getState().scene.backgroundBlurriness).toBe(0.4)
    })

    it('loads, applies and releases the same way on the default (WebGPU) entry', async () => {
      const url = files('env-webgpu.hdr')
      const hdr = stubHDR()
      const root = defaultRoot()
      const store = await render(root, <Environment files={url} background />)
      const { scene } = store.getState()
      const texture = hdr.loaded.get(url)!
      const dispose = vi.spyOn(texture, 'dispose')

      expect(store.getState().internal.support!.kind).toBe('webgpu')
      expect(scene.environment).toBe(texture)
      expect(scene.background).toBe(texture)

      await render(root, null)
      expect(scene.environment).toBeNull()
      expect(scene.background).toBeNull()
      expect(dispose).toHaveBeenCalledTimes(1)
    })

    it('loads a preset through the same decoder', async () => {
      const hdr = stubHDR()
      const store = await render(legacyRoot(), <Environment preset="sunset" />)
      useEnvironment.clear({ preset: 'sunset' })

      expect(hdr.spy.mock.calls[0][0]).toBe('venice_sunset_1k.hdr')
      expect(store.getState().scene.environment).toBe(hdr.loaded.get('venice_sunset_1k.hdr'))
    })
  })

  describe('backgroundFiles', () => {
    it('lights with `files` and shows `backgroundFiles` behind it', async () => {
      const light = files('env-light.hdr')
      const sky = files('env-sky.hdr')
      const hdr = stubHDR()
      const root = legacyRoot()
      const store = await render(root, <Environment files={light} backgroundFiles={sky} background />)
      const { scene } = store.getState()

      expect(scene.environment).toBe(hdr.loaded.get(light))
      expect(scene.background).toBe(hdr.loaded.get(sky))

      await render(root, null)
      expect(scene.environment).toBeNull()
      expect(scene.background).toBeNull()
    })

    it('a preset lights the scene while backgroundFiles still decides the backdrop', async () => {
      const sky = files('env-preset-sky.hdr')
      const hdr = stubHDR()
      const store = await render(legacyRoot(), <Environment preset="city" backgroundFiles={sky} />)
      useEnvironment.clear({ preset: 'city' })
      const { scene } = store.getState()

      expect(scene.environment).toBe(hdr.loaded.get('potsdamer_platz_1k.hdr'))
      expect(scene.background).toBe(hdr.loaded.get(sky))
    })

    it('with backgroundFiles alone, sets only the backdrop', async () => {
      const sky = files('env-only-sky.hdr')
      const hdr = stubHDR()
      const store = await render(legacyRoot(), <Environment backgroundFiles={sky} />)
      const { scene } = store.getState()

      expect(hdr.spy).toHaveBeenCalledTimes(1)
      expect(scene.background).toBe(hdr.loaded.get(sky))
      expect(scene.environment).toBeNull()
    })

    it('backgroundFiles equal to files is a single source', async () => {
      const url = files('env-same.hdr')
      const hdr = stubHDR()
      const store = await render(legacyRoot(), <Environment files={url} backgroundFiles={url} background />)
      const { scene } = store.getState()

      expect(hdr.spy).toHaveBeenCalledTimes(1)
      expect(scene.environment).toBe(hdr.loaded.get(url))
      expect(scene.background).toBe(hdr.loaded.get(url))
    })
  })

  //* Solid color ==============================

  describe('color', () => {
    it('sets a color background, follows color changes, and restores on unmount', async () => {
      const root = legacyRoot()
      const store = await render(root, null)
      const { scene } = store.getState()
      const prev = new THREE.Texture()
      scene.background = prev

      await render(root, <Environment color="red" />)
      expect((scene.background as unknown as THREE.Color).getHexString()).toBe('ff0000')
      expect(scene.environment).toBeNull()

      await render(root, <Environment color={0x00ff00} />)
      expect((scene.background as unknown as THREE.Color).getHexString()).toBe('00ff00')

      await render(root, null)
      expect(scene.background).toBe(prev)
    })

    it('targets a custom scene', async () => {
      const own = new THREE.Scene()
      const store = await render(legacyRoot(), <Environment color="blue" scene={own} />)

      expect((own.background as unknown as THREE.Color).getHexString()).toBe('0000ff')
      expect(store.getState().scene.background).toBeNull()
    })

    it('a map takes precedence over color', async () => {
      const map = new THREE.CubeTexture()
      const store = await render(legacyRoot(), <Environment color="red" map={map} background />)

      expect(store.getState().scene.background).toBe(map)
    })
  })

  //* Ground projection ==============================

  describe('ground', () => {
    const findSkybox = (scene: THREE.Scene) => {
      let found: GroundedSkybox | undefined
      scene.traverse((o) => {
        if (o instanceof GroundedSkybox) found = o
      })
      return found
    }

    it('adds a ground-projected skybox of the loaded texture, with defaults', async () => {
      const url = files('env-ground.hdr')
      const hdr = stubHDR()
      const root = legacyRoot()
      const store = await render(root, <Environment files={url} ground />)
      const { scene } = store.getState()
      const texture = hdr.loaded.get(url)!

      const skybox = findSkybox(scene)!
      expect(skybox).toBeDefined()
      expect((skybox.material as THREE.MeshBasicMaterial).map).toBe(texture)
      expect((skybox.geometry as THREE.SphereGeometry).parameters.radius).toBe(60)
      expect(skybox.scale.toArray()).toEqual([1000, 1000, 1000])
      expect(scene.environment).toBe(texture)

      const dispose = vi.spyOn(texture, 'dispose')
      await render(root, null)
      expect(findSkybox(scene)).toBeUndefined()
      expect(scene.environment).toBeNull()
      expect(dispose).toHaveBeenCalledTimes(1)
    })

    it('takes radius, height and scale from the ground prop, rebuilding on change', async () => {
      const url = files('env-ground-opts.hdr')
      stubHDR()
      const root = legacyRoot()
      const store = await render(root, <Environment files={url} ground={{ radius: 20, height: 5, scale: 50 }} />)
      const { scene } = store.getState()

      const first = findSkybox(scene)!
      expect((first.geometry as THREE.SphereGeometry).parameters.radius).toBe(20)
      expect(first.scale.x).toBe(50)

      await render(root, <Environment files={url} ground={{ radius: 30, height: 5, scale: 50 }} />)
      const second = findSkybox(scene)!
      expect((second.geometry as THREE.SphereGeometry).parameters.radius).toBe(30)
      // Only one skybox: the old one was replaced, not stacked
      let count = 0
      scene.traverse((o) => o instanceof GroundedSkybox && count++)
      expect(count).toBe(1)
    })

    it('projects a map it is handed without loading anything else', async () => {
      // EnvironmentGround called useEnvironment(props) unconditionally, so with only a `map` it
      // still loaded the default six cube faces ('/px.png' ...) — a request the app never made,
      // which throws "Could not load /px.png" wherever those files are not served.
      const cube = vi.spyOn(THREE.CubeTextureLoader.prototype, 'load').mockImplementation(((
        _urls: string[],
        onLoad?: (texture: THREE.CubeTexture) => void,
      ) => {
        const texture = new THREE.CubeTexture()
        onLoad?.(texture)
        return texture
      }) as any)
      const map = new THREE.Texture()
      const dispose = vi.spyOn(map, 'dispose')
      const root = legacyRoot()
      const store = await render(root, <Environment map={map} ground />)
      const { scene } = store.getState()

      expect(cube).not.toHaveBeenCalled()
      expect((findSkybox(scene)!.material as THREE.MeshBasicMaterial).map).toBe(map)
      expect(scene.environment).toBe(map)

      await render(root, null)
      expect(dispose).not.toHaveBeenCalled()
    })
  })

  //* Custom scene (portal) ==============================

  describe('children (portal)', () => {
    // CubeCamera.update is where the off-screen scene is filmed into the cube target
    function spyCubeCamera() {
      return vi.spyOn(THREE.CubeCamera.prototype, 'update')
    }
    // The cube camera a recorded update ran on (its `this`)
    const cameraOf = (update: ReturnType<typeof spyCubeCamera>, call = 0) =>
      update.mock.contexts.at(call) as THREE.CubeCamera

    it('films its children into a cube target and lights the scene with it', async () => {
      const update = spyCubeCamera()
      const root = legacyRoot()
      const store = await render(
        root,
        <Environment background>
          <mesh name="env-child" />
        </Environment>,
      )
      const { scene } = store.getState()

      expect(update).toHaveBeenCalledTimes(1)
      const [renderer, virtualScene] = update.mock.calls[0]
      expect(renderer).toBe(store.getState().renderer)
      // The children live in the off-screen scene, not the visible one
      expect(virtualScene.getObjectByName('env-child')).toBeDefined()
      expect(scene.getObjectByName('env-child')).toBeUndefined()

      const target = cameraOf(update).renderTarget
      expect(target).toBeInstanceOf(THREE.WebGLCubeRenderTarget)
      expect(target.texture.type).toBe(THREE.HalfFloatType)
      expect(target.width).toBe(256)
      expect(scene.environment).toBe(target.texture)
      expect(scene.background).toBe(target.texture)
    })

    it('uses the WebGPU cube render target on the default (WebGPU) entry', async () => {
      // three/webgpu has no WebGLCubeRenderTarget: the root's renderer support supplies the target
      const update = spyCubeCamera()
      const store = await render(
        defaultRoot(),
        <Environment resolution={32}>
          <mesh />
        </Environment>,
      )

      const camera = cameraOf(update)
      expect(camera.renderTarget).toBeInstanceOf(WebGPU.CubeRenderTarget)
      expect(camera.renderTarget).not.toBeInstanceOf(THREE.WebGLCubeRenderTarget)
      expect(camera.renderTarget.width).toBe(32)
      expect(store.getState().scene.environment).toBe(camera.renderTarget.texture)
    })

    it('forces autoClear while filming and restores the renderer setting', async () => {
      let autoClearDuringUpdate: boolean | undefined
      const update = spyCubeCamera().mockImplementation(function (this: THREE.CubeCamera, renderer: any) {
        autoClearDuringUpdate = renderer.autoClear
      })
      const root = legacyRoot()
      const store = await render(root, null)
      store.getState().renderer.autoClear = false

      await render(
        root,
        <Environment>
          <mesh />
        </Environment>,
      )

      expect(update).toHaveBeenCalled()
      expect(autoClearDuringUpdate).toBe(true)
      expect(store.getState().renderer.autoClear).toBe(false)
    })

    it.each([1, 2, 3])('frames=%i films exactly that many frames', async (frames) => {
      const update = spyCubeCamera()
      await render(
        legacyRoot(),
        <Environment frames={frames}>
          <mesh />
        </Environment>,
      )
      await advanceFrames(frames + 4)

      expect(update).toHaveBeenCalledTimes(frames)
    })

    it('frames=Infinity films every frame', async () => {
      const update = spyCubeCamera()
      await render(
        legacyRoot(),
        <Environment frames={Infinity}>
          <mesh />
        </Environment>,
      )
      const before = update.mock.calls.length
      await advanceFrames(4)

      expect(update.mock.calls.length - before).toBeGreaterThanOrEqual(4)
    })

    it('a re-render that changes nothing it depends on does not re-film a finished environment', async () => {
      const update = spyCubeCamera()
      const child = <mesh />
      const root = legacyRoot()
      await render(root, <Environment frames={2}>{child}</Environment>)
      await advanceFrames(4)
      expect(update).toHaveBeenCalledTimes(2)

      // Same children element, same props: nothing to film again
      await render(root, <Environment frames={2}>{child}</Environment>)
      await advanceFrames(4)
      expect(update).toHaveBeenCalledTimes(2)
    })

    it('films a static environment again when its children change', async () => {
      const update = spyCubeCamera()
      const root = legacyRoot()
      await render(root, <Environment>{<mesh name="a" />}</Environment>)
      await advanceFrames(3)
      expect(update).toHaveBeenCalledTimes(1)

      await render(root, <Environment>{<mesh name="b" />}</Environment>)
      await advanceFrames(3)
      expect(update).toHaveBeenCalledTimes(2)
      expect((update.mock.calls[1][1] as THREE.Scene).getObjectByName('b')).toBeDefined()
    })

    it('films with the near and far planes it is given', async () => {
      const update = spyCubeCamera()
      await render(
        legacyRoot(),
        <Environment near={2} far={50}>
          <mesh />
        </Environment>,
      )

      const faces = cameraOf(update).children as THREE.PerspectiveCamera[]
      expect(faces).toHaveLength(6)
      for (const face of faces) {
        expect(face.near).toBe(2)
        expect(face.far).toBe(50)
      }
    })

    it('writes the filmed result to a custom scene, as the backdrop only, and restores it', async () => {
      const own = new THREE.Scene()
      const prevEnv = new THREE.Texture()
      own.environment = prevEnv
      const update = spyCubeCamera()
      const root = legacyRoot()
      const store = await render(
        root,
        <Environment scene={own} background="only">
          <mesh />
        </Environment>,
      )
      const filmed = cameraOf(update).renderTarget.texture

      expect(own.background).toBe(filmed)
      expect(own.environment).toBe(prevEnv)
      expect(store.getState().scene.background).toBeNull()
      expect(store.getState().scene.environment).toBeNull()

      await render(root, null)
      expect(own.background).toBeNull()
      expect(own.environment).toBe(prevEnv)
    })

    it('replaces and disposes the cube target when resolution changes, and disposes it on unmount', async () => {
      const update = spyCubeCamera()
      const dispose = vi.spyOn(THREE.WebGLCubeRenderTarget.prototype, 'dispose')
      const root = legacyRoot()
      const child = <mesh />
      const store = await render(root, <Environment resolution={64}>{child}</Environment>)
      const { scene } = store.getState()
      const first = scene.environment

      await render(root, <Environment resolution={128}>{child}</Environment>)
      const camera = cameraOf(update, -1)
      expect(camera.renderTarget.width).toBe(128)
      expect(scene.environment).toBe(camera.renderTarget.texture)
      expect(scene.environment).not.toBe(first)
      expect(dispose).toHaveBeenCalledTimes(1)
      expect((dispose.mock.contexts[0] as THREE.WebGLCubeRenderTarget).texture).toBe(first)

      await render(root, null)
      expect(dispose).toHaveBeenCalledTimes(2)
      expect(scene.environment).toBeNull()
    })

    it('with a source, loads it as the backdrop of the off-screen scene only', async () => {
      const url = files('env-portal.hdr')
      const hdr = stubHDR()
      const update = spyCubeCamera()
      const store = await render(
        legacyRoot(),
        <Environment files={url}>
          <mesh />
        </Environment>,
      )
      const { scene } = store.getState()
      const virtualScene = update.mock.calls[0][1] as THREE.Scene
      const texture = hdr.loaded.get(url)!

      expect(virtualScene.background).toBe(texture)
      expect(virtualScene.environment).toBe(texture)
      // The visible scene is lit by the filmed result, not the raw file
      expect(scene.environment).not.toBe(texture)
      expect(scene.background).toBeNull()
    })

    it('with a map, uses it as the backdrop of the off-screen scene', async () => {
      // <Environment map> routes to the map path before the portal, so this branch is reached
      // through the exported EnvironmentPortal
      const map = new THREE.CubeTexture()
      const update = spyCubeCamera()
      const store = await render(
        legacyRoot(),
        <EnvironmentPortal map={map}>
          <mesh />
        </EnvironmentPortal>,
      )
      const virtualScene = update.mock.calls[0][1] as THREE.Scene

      expect(virtualScene.background).toBe(map)
      expect(store.getState().scene.environment).not.toBe(map)
    })
  })
})
