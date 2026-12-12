//* Occlusion Events (WebGPU) ==============================
// onOccluded and the occlusion half of onVisible, on the default entry (WebGPURenderer, running on
// its WebGL2 backend under jsdom). R3F's whole occlusion path runs for real: the observer mesh is
// added to the scene, its node runs during each render and caches renderer.isOccluded(object),
// and the checker turns that cache into events.
//
// The one thing jsdom cannot supply is the GPU's answer, so renderer.isOccluded is replaced with a
// model of three's: an object is only ever queried when it has `occlusionTest`, the answer is
// `undefined` until a query has resolved, and after that it is whether the object was hidden.

import * as React from 'react'
import * as THREE from 'three'
import { createCanvas } from '../../test-renderer/src/createTestCanvas'
import { createRoot } from '../src'
import type { ReconcilerRoot, RootStore } from '../src'
import { __resetWarningFlag } from '../src/core/visibility'
import { act, advanceFrames } from './utils/act'

type Root = ReconcilerRoot<HTMLCanvasElement>
const roots: Root[] = []

beforeEach(() => __resetWarningFlag())

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  vi.restoreAllMocks()
})

/** A WebGPU root whose GPU answers are under the test's control. */
async function setup() {
  const root = createRoot(createCanvas())
  roots.push(root)
  const warn = vi.spyOn(console, 'warn')
  const store: RootStore = await act(async () => (await root.configure()).render(null))
  expect(store.getState().internal.support!.kind).toBe('webgpu')

  const gpu = {
    /** Objects the GPU reports as hidden */
    hidden: new Set<THREE.Object3D>(),
    /** Whether any query has resolved yet (three answers `undefined` before that) */
    ready: true,
  }
  const isOccluded = vi
    .spyOn(store.getState().renderer as any, 'isOccluded')
    .mockImplementation((object: any) =>
      gpu.ready ? object.occlusionTest === true && gpu.hidden.has(object) : undefined,
    )

  const render = (children: React.ReactNode) => act(async () => root.render(children))
  return { root, store, gpu, isOccluded, render, warn }
}

function Box(props: React.ComponentProps<'mesh'>) {
  return (
    <mesh {...props}>
      <boxGeometry />
      <meshBasicMaterial />
    </mesh>
  )
}

describe('occlusion (WebGPU)', () => {
  it.each([undefined, false, true])('restores occlusionTest (%s) on downgrade and removal', async (initial) => {
    const { render } = await setup()
    const mesh = new THREE.Mesh(new THREE.BoxGeometry()) as THREE.Mesh & { occlusionTest?: boolean }
    if (initial !== undefined) mesh.occlusionTest = initial
    const tracked = () => <primitive object={mesh} onVisible={() => {}} />
    await render(tracked())
    await render(tracked())
    expect(mesh.occlusionTest).toBe(true)
    await render(<primitive object={mesh} onFramed={() => {}} />)
    expect(mesh.occlusionTest).toBe(initial)
    await render(tracked())
    expect(mesh.occlusionTest).toBe(true)
    await render(null)
    expect(mesh.occlusionTest).toBe(initial)
    expect(Object.prototype.hasOwnProperty.call(mesh, 'occlusionTest')).toBe(initial !== undefined)
  })

  describe('enabling', () => {
    it('onOccluded adds one observer to the scene, marks the object for queries, and does not warn', async () => {
      const { store, render, warn } = await setup()
      const a = React.createRef<THREE.Mesh>()
      const b = React.createRef<THREE.Mesh>()
      await render(
        <>
          <Box ref={a} onOccluded={() => {}} />
          <Box ref={b} onVisible={() => {}} />
        </>,
      )

      const { internal, rootScene } = store.getState()
      expect(internal.occlusionEnabled).toBe(true)
      const helpers = rootScene.children.filter((o) => o.name === '__r3fInternal')
      expect(helpers).toHaveLength(1)
      const observers = helpers[0].children.filter((o) => o.name === '__r3fOcclusionObserver')
      expect(observers).toHaveLength(1)
      // Always drawn, so its node runs every frame
      expect(observers[0].frustumCulled).toBe(false)

      expect((a.current as any).occlusionTest).toBe(true)
      expect((b.current as any).occlusionTest).toBe(true)
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('occlusion queries require WebGPU'))
    })

    it('onFramed alone does not turn occlusion on', async () => {
      const { store, render } = await setup()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onFramed={() => {}} />)

      expect(store.getState().internal.occlusionEnabled).toBe(false)
      expect((ref.current as any).occlusionTest).toBeUndefined()
    })

    it('the `occlusion` root option turns it on with no handlers', async () => {
      const root = createRoot(createCanvas())
      roots.push(root)
      const store = await act(async () => (await root.configure({ occlusion: true })).render(null))

      expect(store.getState().internal.occlusionEnabled).toBe(true)
      expect(store.getState().internal.occlusionObserver?.name).toBe('__r3fOcclusionObserver')
    })

    it('unmounting the root removes and disposes the observer', async () => {
      const { root, store, render } = await setup()
      await render(<Box onOccluded={() => {}} />)
      const { internal, rootScene } = store.getState()
      const observer = internal.occlusionObserver!
      const helper = internal.helperGroup!
      const geometry = vi.spyOn(observer.geometry, 'dispose')
      const material = vi.spyOn(observer.material as THREE.Material, 'dispose')

      await act(async () => root.unmount())
      roots.splice(roots.indexOf(root), 1)

      expect(geometry).toHaveBeenCalled()
      expect(material).toHaveBeenCalled()
      expect(observer.parent).toBeNull()
      expect(rootScene.children).not.toContain(helper)
      expect(store.getState().internal.occlusionEnabled).toBe(false)
    })
  })

  describe('onOccluded', () => {
    it('waits for the GPU to answer, then fires on each change and only on change', async () => {
      const { gpu, render } = await setup()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      gpu.ready = false
      await render(<Box ref={ref} onOccluded={onOccluded} />)
      await advanceFrames(3)

      // No answer yet: nothing to report
      expect(onOccluded).not.toHaveBeenCalled()

      gpu.ready = true
      await advanceFrames(3)
      expect(onOccluded.mock.calls).toEqual([[false]])

      gpu.hidden.add(ref.current!)
      await advanceFrames(3)
      expect(onOccluded.mock.calls).toEqual([[false], [true]])

      gpu.hidden.delete(ref.current!)
      await advanceFrames(5)
      expect(onOccluded.mock.calls).toEqual([[false], [true], [false]])
    })

    it('tracks several objects independently', async () => {
      const { gpu, render } = await setup()
      const onA = vi.fn()
      const onB = vi.fn()
      const a = React.createRef<THREE.Mesh>()
      await render(
        <>
          <Box ref={a} onOccluded={onA} />
          <Box onOccluded={onB} />
        </>,
      )
      await advanceFrames(3)

      gpu.hidden.add(a.current!)
      await advanceFrames(3)

      expect(onA.mock.calls).toEqual([[false], [true]])
      expect(onB.mock.calls).toEqual([[false]])
    })

    it('stops firing once the object unmounts, and forgets its cached answer', async () => {
      const { store, gpu, render } = await setup()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onOccluded={onOccluded} />)
      await advanceFrames(3)
      const mesh = ref.current!
      expect(store.getState().internal.occlusionCache.has(mesh)).toBe(true)

      await render(null)
      gpu.hidden.add(mesh)
      await advanceFrames(3)

      expect(onOccluded.mock.calls).toEqual([[false]])
      expect(store.getState().internal.occlusionCache.has(mesh)).toBe(false)
      expect(store.getState().internal.visibilityRegistry.size).toBe(0)
    })

    it('stops firing when the handler is removed from a still-mounted object', async () => {
      const { store, gpu, render } = await setup()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onOccluded={onOccluded} />)
      await advanceFrames(3)

      await render(<Box ref={ref} />)
      gpu.hidden.add(ref.current!)
      await advanceFrames(3)

      expect(onOccluded.mock.calls).toEqual([[false]])
      expect(store.getState().internal.visibilityRegistry.size).toBe(0)
    })
  })

  describe('onVisible', () => {
    it('is in view AND not occluded AND visible', async () => {
      const { gpu, render } = await setup()
      const onVisible = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onVisible={onVisible} />)
      await advanceFrames(3)
      expect(onVisible.mock.calls).toEqual([[true]])

      const mesh = ref.current!
      gpu.hidden.add(mesh)
      await advanceFrames(3)
      expect(onVisible.mock.calls).toEqual([[true], [false]])

      gpu.hidden.delete(mesh)
      await advanceFrames(3)
      expect(onVisible.mock.calls).toEqual([[true], [false], [true]])

      // Out of the frustum while the GPU still says it is not occluded
      mesh.position.set(0, 0, 1000)
      mesh.updateMatrixWorld()
      await advanceFrames(3)
      expect(onVisible.mock.calls).toEqual([[true], [false], [true], [false]])
    })

    it('reads the same occlusion answer as onOccluded on the same object', async () => {
      const { gpu, render } = await setup()
      const onVisible = vi.fn()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onVisible={onVisible} onOccluded={onOccluded} />)
      await advanceFrames(3)

      gpu.hidden.add(ref.current!)
      await advanceFrames(3)

      expect(onOccluded.mock.calls).toEqual([[false], [true]])
      expect(onVisible.mock.calls).toEqual([[true], [false]])
    })
  })

  //* Handler registration regressions ==============================
  // Visibility registration used to sit behind a handler-count gate in applyProps. Two defects
  // followed, both in how onOccluded reached the registry (see updateVisibilityHandlers):
  //  1. Swapping a handler for another function kept the count, so the registry kept calling the
  //     closure captured at mount. Inline handlers are a new function every render.
  //  2. Adding or removing another handler changed the count and rebuilt the entry with no
  //     last-known state, so onOccluded re-fired although occlusion had not changed.

  describe('handler updates on a mounted object', () => {
    it('calls the latest onOccluded closure, not the one captured at mount', async () => {
      const { gpu, render } = await setup()
      const log: [string, boolean][] = []
      const ref = React.createRef<THREE.Mesh>()
      // The inline closure is what an app writes: it reads the current prop
      const Tracked = ({ label }: { label: string }) => (
        <Box ref={ref} onOccluded={(occluded) => log.push([label, occluded])} />
      )

      await render(<Tracked label="first" />)
      await advanceFrames(3)
      await render(<Tracked label="second" />)
      gpu.hidden.add(ref.current!)
      await advanceFrames(3)

      expect(log).toEqual([
        ['first', false],
        ['second', true],
      ])
    })

    it.each([
      ['adding onFramed', { onFramed: () => {} }],
      ['adding onVisible', { onVisible: () => {} }],
    ])('does not re-fire onOccluded when %s changes nothing about occlusion', async (_, extra) => {
      const { gpu, render } = await setup()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(<Box ref={ref} onOccluded={onOccluded} />)
      await advanceFrames(3)
      gpu.hidden.add(ref.current!)
      await advanceFrames(3)
      expect(onOccluded.mock.calls).toEqual([[false], [true]])

      await render(<Box ref={ref} onOccluded={onOccluded} {...extra} />)
      await advanceFrames(3)
      // And back: removing it changes the handler count again
      await render(<Box ref={ref} onOccluded={onOccluded} />)
      await advanceFrames(3)

      expect(onOccluded.mock.calls).toEqual([[false], [true]])
    })

    it('onOccluded added to an already-tracked object is queried while occlusion is already on', async () => {
      // One object turns occlusion on; a second, tracked for onFramed only, gains onOccluded
      // later. Updating its handlers in place has to mark it for occlusion queries too: three
      // never queries an object without `occlusionTest`, so the GPU would never report it hidden.
      const { gpu, render } = await setup()
      const onOccluded = vi.fn()
      const ref = React.createRef<THREE.Mesh>()
      await render(
        <>
          <Box onOccluded={() => {}} />
          <Box ref={ref} onFramed={() => {}} />
        </>,
      )
      await advanceFrames(3)

      await render(
        <>
          <Box onOccluded={() => {}} />
          <Box ref={ref} onFramed={() => {}} onOccluded={onOccluded} />
        </>,
      )
      gpu.hidden.add(ref.current!)
      await advanceFrames(3)

      expect((ref.current as any).occlusionTest).toBe(true)
      expect(onOccluded).toHaveBeenLastCalledWith(true)
    })
  })
})
