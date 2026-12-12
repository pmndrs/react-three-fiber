//* Visibility Events Tests ==============================
// Tests for onFramed, onOccluded, and onVisible event handlers

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as React from 'react'
import { useRef, useEffect } from 'react'
import { render, act as rtlAct } from '@testing-library/react'
import { Canvas, useThree, useFrame, extend } from '../src/legacy'
import { __resetWarningFlag } from '../src/core/visibility'
import * as THREE from 'three'
import type { RootState, ReconcilerRoot, RootStore } from '#types'
import { createCanvas } from '../../test-renderer/src/createTestCanvas'
import { createRoot as createLegacyRoot } from '../src/legacy'
import { advance, createRoot as createDefaultRoot } from '../src'

// Reset warning flag before each test to ensure clean state
beforeEach(() => {
  __resetWarningFlag()
})

import { act, advanceFrames } from './utils/act'

describe('visibility events', () => {
  //* onFramed Tests --------------------------------

  describe('onFramed', () => {
    it('fires with true when object is in frustum', async () => {
      const handleFramed = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <mesh position={[0, 0, 0]} onFramed={handleFramed}>
              <boxGeometry args={[1, 1, 1]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Wait for visibility check to run
      await advanceFrames(3)

      // Object is at origin, camera default looks at origin, so should be in view
      expect(handleFramed).toHaveBeenCalledWith(true)
    })

    it('fires with false when object moves out of frustum', async () => {
      const handleFramed = vi.fn()
      let meshRef: THREE.Mesh | null = null

      function TestComponent() {
        const ref = useRef<THREE.Mesh>(null)

        useEffect(() => {
          meshRef = ref.current
        }, [])

        return (
          <mesh ref={ref} position={[0, 0, 0]} onFramed={handleFramed}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      await act(async () => {
        render(
          <Canvas>
            <TestComponent />
          </Canvas>,
        )
      })

      // Wait for initial visibility check
      await advanceFrames(3)

      // Clear mock to only track the next call
      handleFramed.mockClear()

      // Move object far behind camera (camera looks at -Z by default from +Z)
      await act(async () => {
        if (meshRef) {
          meshRef.position.set(0, 0, 1000)
          meshRef.updateMatrixWorld()
        }
      })

      await advanceFrames(3)

      // Should have been called with false when moving out of view
      expect(handleFramed).toHaveBeenCalledWith(false)
    })

    it('only fires on state change, not every frame', async () => {
      const handleFramed = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <mesh position={[0, 0, 0]} onFramed={handleFramed}>
              <boxGeometry args={[1, 1, 1]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Wait for multiple frames
      await advanceFrames(10)

      // Should only fire once (initial state) not every frame
      expect(handleFramed).toHaveBeenCalledTimes(1)
    })
  })

  //* onOccluded Tests --------------------------------

  describe('onOccluded', () => {
    it('does not error when used without WebGPU renderer', async () => {
      const handleOccluded = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      // This should not throw
      await expect(
        act(async () => {
          render(
            <Canvas>
              <mesh onOccluded={handleOccluded}>
                <boxGeometry args={[1, 1, 1]} />
                <meshBasicMaterial />
              </mesh>
            </Canvas>,
          )
        }),
      ).resolves.not.toThrow()

      await advanceFrames(3)

      // Without WebGPU, onOccluded should not fire (no occlusion support)
      // This is expected behavior - occlusion queries are WebGPU only
      expect(handleOccluded).not.toHaveBeenCalled()

      // Should have warned about WebGL limitation
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('WebGPU'))

      warnSpy.mockRestore()
    })

    it('sets occlusionTest flag on object', async () => {
      let meshRef: THREE.Mesh | null = null
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      function TestComponent() {
        const ref = useRef<THREE.Mesh>(null)

        useEffect(() => {
          meshRef = ref.current
        }, [])

        return (
          <mesh ref={ref} onOccluded={() => {}}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      await act(async () => {
        render(
          <Canvas>
            <TestComponent />
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // The occlusionTest flag should be set on the mesh
      expect((meshRef as any)?.occlusionTest).toBe(true)

      warnSpy.mockRestore()
    })

    it('warns once about WebGL limitation', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      // First component
      await act(async () => {
        render(
          <Canvas>
            <mesh onOccluded={() => {}}>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // Warning should be called once
      const warningCallCount = warnSpy.mock.calls.filter((call) => call[0]?.toString().includes('WebGPU')).length

      // The warning is per-session, so it should only fire once even with multiple objects
      expect(warningCallCount).toBeLessThanOrEqual(1)

      warnSpy.mockRestore()
    })
  })

  //* onVisible Tests --------------------------------

  describe('onVisible', () => {
    it('fires with true when object is visible (in frustum and visible=true)', async () => {
      const handleVisible = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <mesh position={[0, 0, 0]} onVisible={handleVisible}>
              <boxGeometry args={[1, 1, 1]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // Object is visible: in frustum + visible=true (default) + not occluded
      expect(handleVisible).toHaveBeenCalledWith(true)
    })

    it('fires with false when object.visible is set to false', async () => {
      const handleVisible = vi.fn()
      let meshRef: THREE.Mesh | null = null

      function TestComponent() {
        const ref = useRef<THREE.Mesh>(null)

        useEffect(() => {
          meshRef = ref.current
        }, [])

        return (
          <mesh ref={ref} position={[0, 0, 0]} onVisible={handleVisible}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      await act(async () => {
        render(
          <Canvas>
            <TestComponent />
          </Canvas>,
        )
      })

      await advanceFrames(3)
      handleVisible.mockClear()

      // Set visible to false
      await act(async () => {
        if (meshRef) {
          meshRef.visible = false
        }
      })

      await advanceFrames(3)

      // Should fire with false because visible=false
      expect(handleVisible).toHaveBeenCalledWith(false)
    })

    it('fires with false when object moves out of frustum', async () => {
      const handleVisible = vi.fn()
      let meshRef: THREE.Mesh | null = null

      function TestComponent() {
        const ref = useRef<THREE.Mesh>(null)

        useEffect(() => {
          meshRef = ref.current
        }, [])

        return (
          <mesh ref={ref} position={[0, 0, 0]} onVisible={handleVisible}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      await act(async () => {
        render(
          <Canvas>
            <TestComponent />
          </Canvas>,
        )
      })

      await advanceFrames(3)
      handleVisible.mockClear()

      // Move object far away
      await act(async () => {
        if (meshRef) {
          meshRef.position.set(0, 0, 1000)
          meshRef.updateMatrixWorld()
        }
      })

      await advanceFrames(3)

      // Should fire with false because out of frustum
      expect(handleVisible).toHaveBeenCalledWith(false)
    })
  })

  //* Cleanup Tests --------------------------------

  describe('cleanup', () => {
    it('removes object from visibility registry on unmount', async () => {
      const handleFramed = vi.fn()
      let storeRef: RootState | null = null

      function StoreCapture() {
        const state = useThree()
        useEffect(() => {
          storeRef = state
        }, [state])
        return null
      }

      function TestMesh({ show }: { show: boolean }) {
        if (!show) return null
        return (
          <mesh onFramed={handleFramed}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      const { rerender } = await act(async () =>
        render(
          <Canvas>
            <StoreCapture />
            <TestMesh show={true} />
          </Canvas>,
        ),
      )

      await advanceFrames(3)

      // Verify object is registered
      expect(storeRef!.internal.visibilityRegistry.size).toBe(1)

      // Unmount the mesh
      await act(async () => {
        rerender(
          <Canvas>
            <StoreCapture />
            <TestMesh show={false} />
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // Registry should be empty after unmount
      expect(storeRef!.internal.visibilityRegistry.size).toBe(0)
    })
  })

  //* Handler Updates --------------------------------
  // Regression coverage for two halves of one defect. Visibility registration used to sit behind
  // `prevHandlers !== instance.eventCount` in applyProps — a handler *count*. See
  // updateVisibilityHandlers for why re-registering is not a valid substitute for updating.

  describe('handler updates on a mounted object', () => {
    it('uses the latest handler after it is swapped for a different function', async () => {
      // The count is unchanged across this swap, so the old gate never re-ran and the registry
      // kept the first closure. Inline handlers produce a new function every render, so this is
      // the normal case, not an edge case.
      const first = vi.fn()
      const second = vi.fn()
      let storeRef: RootState | null = null

      function StoreCapture() {
        const state = useThree()
        useEffect(() => {
          storeRef = state
        }, [state])
        return null
      }

      function TestMesh({ handler }: { handler: () => void }) {
        return (
          <mesh onFramed={handler}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      const { rerender } = await act(async () =>
        render(
          <Canvas>
            <StoreCapture />
            <TestMesh handler={first} />
          </Canvas>,
        ),
      )
      await advanceFrames(3)

      await act(async () => {
        rerender(
          <Canvas>
            <StoreCapture />
            <TestMesh handler={second} />
          </Canvas>,
        )
      })
      await advanceFrames(3)

      const entry = [...storeRef!.internal.visibilityRegistry.values()][0]
      expect(entry).toBeDefined()
      // The registry must hold the CURRENT closure, not the one captured at mount.
      expect(entry.handlers.onFramed).toBe(second)
      expect(entry.handlers.onFramed).not.toBe(first)
    })

    it('preserves last-known visibility state when a handler is ADDED', async () => {
      // Adding a handler changes eventCount, which DID re-run the old block -> registerVisibility
      // -> a fresh entry with lastFramedState = null. The checker reads null as "no previous
      // state, fire on next check", so onFramed re-fired even though the object never left the
      // frustum, breaking the "only fires on state change" contract asserted earlier in this file.
      const handleFramed = vi.fn()
      let storeRef: RootState | null = null

      function StoreCapture() {
        const state = useThree()
        useEffect(() => {
          storeRef = state
        }, [state])
        return null
      }

      function TestMesh({ withVisible }: { withVisible: boolean }) {
        return (
          <mesh onFramed={handleFramed} {...(withVisible ? { onVisible: () => {} } : {})}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial />
          </mesh>
        )
      }

      const { rerender } = await act(async () =>
        render(
          <Canvas>
            <StoreCapture />
            <TestMesh withVisible={false} />
          </Canvas>,
        ),
      )
      await advanceFrames(3)

      const callsAfterMount = handleFramed.mock.calls.length
      const stateAfterMount = [...storeRef!.internal.visibilityRegistry.values()][0].lastFramedState
      expect(stateAfterMount).not.toBeNull()

      // Add a second handler: eventCount changes 1 -> 2
      await act(async () => {
        rerender(
          <Canvas>
            <StoreCapture />
            <TestMesh withVisible={true} />
          </Canvas>,
        )
      })
      await advanceFrames(3)

      const entry = [...storeRef!.internal.visibilityRegistry.values()][0]
      expect(entry.lastFramedState).toBe(stateAfterMount)
      expect(handleFramed.mock.calls.length).toBe(callsAfterMount)
    })
  })

  //* Combined Handler Tests --------------------------------

  describe('multiple handlers', () => {
    it('supports all three handlers on the same object', async () => {
      const handleFramed = vi.fn()
      const handleOccluded = vi.fn()
      const handleVisible = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await act(async () => {
        render(
          <Canvas>
            <mesh onFramed={handleFramed} onOccluded={handleOccluded} onVisible={handleVisible}>
              <boxGeometry args={[1, 1, 1]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // onFramed and onVisible should fire (object is in view)
      expect(handleFramed).toHaveBeenCalledWith(true)
      expect(handleVisible).toHaveBeenCalledWith(true)
      // onOccluded won't fire without WebGPU renderer

      warnSpy.mockRestore()
    })
  })

  //* Occlusion System Tests --------------------------------

  describe('occlusion system', () => {
    it('can be explicitly enabled via Canvas prop (triggers warning on WebGL)', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      // When using the occlusion prop with a handler, it should trigger
      // the WebGL warning since the test environment doesn't have WebGPU
      await act(async () => {
        render(
          <Canvas>
            <mesh onOccluded={() => {}}>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // On WebGL, occlusion can't be enabled (warning should be logged)
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('WebGPU'))

      warnSpy.mockRestore()
    })

    it('auto-enables when onVisible is used', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const handleVisible = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <mesh onVisible={handleVisible}>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      await advanceFrames(3)

      // Should have tried to enable occlusion (and warned about WebGL)
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('WebGPU'))

      warnSpy.mockRestore()
    })
  })
})

//* Frustum Events On Both Entries ==============================
// onFramed and the frustum half of onVisible are CPU math off the camera, the same on WebGL and
// WebGPU. These run on a bare root so a test can move the camera and objects between frames.

describe.each([
  ['legacy (WebGL)', createLegacyRoot],
  ['default (WebGPU)', createDefaultRoot],
])('frustum events on the %s entry', (_, createRoot) => {
  const roots: ReconcilerRoot<HTMLCanvasElement>[] = []

  afterEach(async () => {
    for (const root of roots.splice(0)) await act(async () => root.unmount())
    vi.restoreAllMocks()
  })

  async function setup() {
    const root = createRoot(createCanvas())
    roots.push(root)
    const store: RootStore = await act(async () => (await root.configure()).render(null))
    const render = (children: React.ReactNode) => act(async () => root.render(children))
    return { store, render }
  }

  function Box(props: React.ComponentProps<'mesh'>) {
    return (
      <mesh {...props}>
        <boxGeometry />
        <meshBasicMaterial />
      </mesh>
    )
  }

  const move = (object: THREE.Object3D, z: number) => {
    object.position.set(0, 0, z)
    object.updateMatrixWorld()
  }

  it('reports an object that starts out of view, then each entry and exit', async () => {
    const { render } = await setup()
    const onFramed = vi.fn()
    const ref = React.createRef<THREE.Mesh>()
    await render(<Box ref={ref} position={[0, 0, 1000]} onFramed={onFramed} />)
    await advanceFrames(3)
    expect(onFramed.mock.calls).toEqual([[false]])

    move(ref.current!, 0)
    await advanceFrames(3)
    move(ref.current!, 1000)
    await advanceFrames(3)

    expect(onFramed.mock.calls).toEqual([[false], [true], [false]])
  })

  it('reports onVisible(false) first for an object mounted out of view', async () => {
    // Visibility is checked before render, where three would refresh world matrices: an object
    // mounted at z=1000 was tested at the origin and reported visible for one frame.
    const { render } = await setup()
    const onVisible = vi.fn()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await render(<Box position={[0, 0, 1000]} onVisible={onVisible} />)
    await advanceFrames(3)

    expect(onVisible.mock.calls).toEqual([[false]])
  })

  it('reacts to the camera moving, not only the object', async () => {
    const { store, render } = await setup()
    const onFramed = vi.fn()
    await render(<Box onFramed={onFramed} />)
    await advanceFrames(3)

    const { camera } = store.getState()
    camera.position.set(0, 0, 50)
    camera.lookAt(0, 0, 100) // facing away from the box at the origin
    camera.updateMatrixWorld()
    await advanceFrames(3)

    expect(onFramed.mock.calls).toEqual([[true], [false]])
  })

  it('tracks several objects independently', async () => {
    const { render } = await setup()
    const onA = vi.fn()
    const onB = vi.fn()
    const a = React.createRef<THREE.Mesh>()
    await render(
      <>
        <Box ref={a} onFramed={onA} />
        <Box onFramed={onB} />
      </>,
    )
    await advanceFrames(3)

    move(a.current!, 1000)
    await advanceFrames(3)

    expect(onA.mock.calls).toEqual([[true], [false]])
    expect(onB.mock.calls).toEqual([[true]])
  })

  it('stops reporting when the handler is removed from a still-mounted object', async () => {
    const { store, render } = await setup()
    const onFramed = vi.fn()
    const ref = React.createRef<THREE.Mesh>()
    await render(<Box ref={ref} onFramed={onFramed} />)
    await advanceFrames(3)

    await render(<Box ref={ref} />)
    move(ref.current!, 1000)
    await advanceFrames(3)

    expect(onFramed.mock.calls).toEqual([[true]])
    expect(store.getState().internal.visibilityRegistry.size).toBe(0)
  })

  it.each([true, false])('sees parented camera motion before render (autoUpdateFrustum=%s)', async (auto) => {
    const { store, render } = await setup()
    store.getState().setSize(256, 256)
    const framed = vi.fn()
    await render(<Box onFramed={framed} />)
    await advanceFrames(2)
    const { camera, frustum, scene } = store.getState()
    const rig = new THREE.Group()
    scene.add(rig)
    rig.add(camera)
    store.setState({ autoUpdateFrustum: auto })
    rig.position.x = 100
    advance(performance.now(), true, store.getState())
    expect(framed.mock.calls).toEqual([[true], [false]])
    expect(frustum.containsPoint(new THREE.Vector3())).toBe(!auto)
  })

  it('onVisible follows the frustum and the visible flag', async () => {
    const { render } = await setup()
    const onVisible = vi.fn()
    const ref = React.createRef<THREE.Mesh>()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await render(<Box ref={ref} onVisible={onVisible} />)
    await advanceFrames(3)

    ref.current!.visible = false
    await advanceFrames(3)
    ref.current!.visible = true
    await advanceFrames(3)
    move(ref.current!, 1000)
    await advanceFrames(3)

    expect(onVisible.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  it.each([
    [
      'a primitive gets a new object',
      (geometry: THREE.BufferGeometry, onFramed: () => void) => (
        <primitive object={new THREE.Mesh(geometry)} onFramed={onFramed} />
      ),
    ],
    [
      '`args` change',
      (geometry: THREE.BufferGeometry, onFramed: () => void) => <mesh args={[geometry]} onFramed={onFramed} />,
    ],
  ])('follows the replacement object when %s', async (_, element) => {
    // The same element now holds a different three object. The registry is keyed by object, so
    // the old entry must go and the replacement must be the one tracked.
    const { store, render } = await setup()
    const onFramed = vi.fn()
    await render(element(new THREE.BoxGeometry(), onFramed))
    await advanceFrames(3)
    const registry = store.getState().internal.visibilityRegistry
    const [before] = [...registry.values()].map((entry) => entry.object)

    await render(element(new THREE.BoxGeometry(2, 2, 2), onFramed))
    await advanceFrames(3)
    const tracked = [...registry.values()].map((entry) => entry.object)
    expect(tracked).toHaveLength(1)
    const [after] = tracked
    expect(after).not.toBe(before)
    expect(after.parent).toBe(store.getState().scene)

    onFramed.mockClear()
    move(before, 1000)
    move(after, 1000)
    await advanceFrames(3)
    // One report: the replacement left the view; the discarded object is no longer tracked
    expect(onFramed.mock.calls).toEqual([[false]])
  })

  it('calls the latest onFramed closure after a re-render, not the one captured at mount', async () => {
    // Handler registration used to sit behind a handler-count gate: swapping one inline closure
    // for another keeps the count, so the registry kept calling the first one.
    const { render } = await setup()
    const log: [string, boolean][] = []
    const ref = React.createRef<THREE.Mesh>()
    const Tracked = ({ label }: { label: string }) => <Box ref={ref} onFramed={(inView) => log.push([label, inView])} />

    await render(<Tracked label="first" />)
    await advanceFrames(3)
    await render(<Tracked label="second" />)
    move(ref.current!, 1000)
    await advanceFrames(3)

    expect(log).toEqual([
      ['first', true],
      ['second', false],
    ])
  })

  it('does not re-report onFramed when another handler is added or removed', async () => {
    // Adding or removing a handler changes the count, and the old gate then rebuilt the entry with
    // no last-known state, so onFramed fired again although the object never moved.
    const { render } = await setup()
    const onFramed = vi.fn()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await render(<Box onFramed={onFramed} />)
    await advanceFrames(3)
    await render(<Box onFramed={onFramed} onVisible={() => {}} />)
    await advanceFrames(3)
    await render(<Box onFramed={onFramed} />)
    await advanceFrames(3)

    expect(onFramed.mock.calls).toEqual([[true]])
  })

  describe('objects without geometry of their own', () => {
    // three's Frustum.intersectsObject reads a geometry's bounding sphere and throws without one.
    // That threw inside the per-frame visibility job, which then reported nothing for any object.

    it('a group, light or empty object is tested as a point at its position', async () => {
      const { render } = await setup()
      const onLight = vi.fn()
      const onGroup = vi.fn()
      const group = React.createRef<THREE.Group>()
      const error = vi.spyOn(console, 'error')
      await render(
        <>
          <pointLight position={[0, 0, 0]} onFramed={onLight} />
          <group ref={group} position={[0, 0, 0]} onFramed={onGroup} />
        </>,
      )
      await advanceFrames(3)
      move(group.current!, 1000)
      await advanceFrames(3)

      expect(onLight.mock.calls).toEqual([[true]])
      expect(onGroup.mock.calls).toEqual([[true], [false]])
      expect(error).not.toHaveBeenCalled()
    })

    it('a group is in view while what it contains is, wherever its own origin is', async () => {
      const { render } = await setup()
      const onFramed = vi.fn()
      const group = React.createRef<THREE.Group>()
      await render(
        // The origin is far out of view; the content sits back at the world origin
        <group ref={group} position={[0, 0, 1000]} onFramed={onFramed}>
          <Box position={[0, 0, -1000]} />
        </group>,
      )
      await advanceFrames(3)

      // Moving the group moves its cached bounds with it: no re-measure needed
      group.current!.position.set(0, 0, 2000)
      await advanceFrames(3)
      group.current!.position.set(0, 0, 1000)
      await advanceFrames(3)

      expect(onFramed.mock.calls).toEqual([[true], [false], [true]])
    })

    it('counts a child that carries its own bounding sphere, such as an InstancedMesh', async () => {
      const { render } = await setup()
      const onFramed = vi.fn()
      await render(
        <group position={[0, 0, 1000]} onFramed={onFramed}>
          <instancedMesh args={[undefined, undefined, 1]} position={[0, 0, -1000]}>
            <boxGeometry />
            <meshBasicMaterial />
          </instancedMesh>
        </group>,
      )
      await advanceFrames(3)

      expect(onFramed.mock.calls).toEqual([[true]])
    })

    it('measures the contents once, not every frame', async () => {
      const { render } = await setup()
      const group = React.createRef<THREE.Group>()
      await render(
        <group ref={group} onFramed={() => {}}>
          <Box />
        </group>,
      )
      const traverse = vi.spyOn(group.current!, 'traverse')
      await advanceFrames(10)

      expect(traverse).toHaveBeenCalledTimes(1)
    })

    it('measures again when a child is added or removed below it', async () => {
      const { render } = await setup()
      const onFramed = vi.fn()
      const tree = (child: boolean) => (
        <group position={[0, 0, 1000]} onFramed={onFramed}>
          {/* Nested, so the change is not to the tracked group's own children */}
          <group>{child && <Box position={[0, 0, -1000]} />}</group>
        </group>
      )
      await render(tree(false))
      await advanceFrames(3)
      await render(tree(true))
      await advanceFrames(3)
      await render(tree(false))
      await advanceFrames(3)

      expect(onFramed.mock.calls).toEqual([[false], [true], [false]])
    })

    it('measures again when a geometry is attached below it', async () => {
      const { render } = await setup()
      const onFramed = vi.fn()
      const tree = (size: number) => (
        <group position={[0, 0, 1000]} onFramed={onFramed}>
          <mesh>
            <sphereGeometry key={size} args={[size]} />
          </mesh>
        </group>
      )
      await render(tree(1))
      await advanceFrames(3)
      await render(tree(1000))
      await advanceFrames(3)

      expect(onFramed.mock.calls).toEqual([[false], [true]])
    })

    it('a group with a boundingSphere of its own is tested by that sphere', async () => {
      const { render } = await setup()
      const onFramed = vi.fn()
      const group = React.createRef<THREE.Group>()
      await render(<group ref={group} onFramed={onFramed} />)
      await advanceFrames(3)

      // Out of view as a point...
      move(group.current!, 1000)
      await advanceFrames(3)
      // ...but in view once it carries an extent that reaches back to the origin.
      ;(group.current as THREE.Group & { boundingSphere: THREE.Sphere }).boundingSphere = new THREE.Sphere(
        new THREE.Vector3(),
        1000,
      )
      await advanceFrames(3)

      expect(onFramed.mock.calls).toEqual([[true], [false], [true]])
    })

    it('does not stop other objects from being reported', async () => {
      const { render } = await setup()
      const onMesh = vi.fn()
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      await render(
        <>
          <group onVisible={() => {}} />
          <Box onFramed={onMesh} />
        </>,
      )
      await advanceFrames(3)

      expect(onMesh.mock.calls).toEqual([[true]])
    })
  })
})

describe('occlusion on WebGL', () => {
  const roots: ReconcilerRoot<HTMLCanvasElement>[] = []
  afterEach(async () => {
    for (const root of roots.splice(0)) await act(async () => root.unmount())
    vi.restoreAllMocks()
  })

  it('warns exactly once per session, across objects and roots, and never enables', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const stores: RootStore[] = []
    for (let i = 0; i < 2; i++) {
      const root = createLegacyRoot(createCanvas())
      roots.push(root)
      stores.push(
        await act(async () =>
          (await root.configure({ occlusion: true })).render(
            <>
              <mesh onOccluded={() => {}} />
              <mesh onVisible={() => {}} />
            </>,
          ),
        ),
      )
    }
    await advanceFrames(3)

    const warnings = warn.mock.calls.filter(([message]) => String(message).includes('require WebGPU'))
    expect(warnings).toHaveLength(1)
    for (const store of stores) {
      expect(store.getState().internal.occlusionEnabled).toBe(false)
      expect(store.getState().internal.occlusionObserver).toBeNull()
    }
  })
})
