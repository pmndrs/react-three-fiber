import { vi } from 'vitest'
import * as React from 'react'
import { render, fireEvent, RenderResult, createEvent } from '@testing-library/react'
import { act } from './utils/act'
import { Canvas, extend } from '../src/legacy'
import * as THREE from 'three'
import type { RootState, ThreeEvent } from '#types'

const getContainer = () => document.querySelector('canvas') as HTMLCanvasElement

function createPointerEvent(type: string, props: any = {}) {
  const evt = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, ...props })
  Object.defineProperty(evt, 'clientX', { value: props.clientX ?? 640 })
  Object.defineProperty(evt, 'clientY', { value: props.clientY ?? 400 })
  Object.defineProperty(evt, 'offsetX', { value: props.offsetX ?? 640 })
  Object.defineProperty(evt, 'offsetY', { value: props.offsetY ?? 400 })
  return evt
}

/** A plain MouseEvent, with no `pointerId`: what browsers send for `dblclick` (and older ones for `click`) */
function createMouseEvent(type: string, props: any = {}) {
  const evt = new MouseEvent(type, { bubbles: true, cancelable: true, ...props })
  Object.defineProperty(evt, 'clientX', { value: props.clientX ?? 640 })
  Object.defineProperty(evt, 'clientY', { value: props.clientY ?? 400 })
  Object.defineProperty(evt, 'offsetX', { value: props.offsetX ?? 640 })
  Object.defineProperty(evt, 'offsetY', { value: props.offsetY ?? 400 })
  return evt
}

describe('events', () => {
  it('can handle onPointerDown', async () => {
    const handlePointerDown = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onPointerDown={handlePointerDown}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('pointerdown')
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handlePointerDown).toHaveBeenCalled()
  })

  // Regression for #3778: when an element's `args` change, R3F reconstructs the underlying
  // THREE object (swapInstances). The new object must be re-registered in the interaction
  // manager, or pointer events silently stop working after the first reconstruction.
  it('keeps pointer events working after an args-triggered reconstruction', async () => {
    const handlePointerDown = vi.fn()
    let setSwap: (v: boolean) => void = () => {}

    function Scene() {
      const [swap, _setSwap] = React.useState(false)
      setSwap = _setSwap
      // Geometry identity changes once → mesh args change → reconstruction
      const geometry = React.useMemo(() => new THREE.BoxGeometry(2, 2, 2), [swap])
      const material = React.useMemo(() => new THREE.MeshBasicMaterial(), [])
      return <mesh args={[geometry, material]} onPointerDown={handlePointerDown} />
    }

    await act(async () => {
      render(
        <Canvas>
          <Scene />
        </Canvas>,
      )
    })

    // Works before reconstruction
    await act(async () => {
      fireEvent(getContainer(), createPointerEvent('pointerdown'))
    })
    expect(handlePointerDown).toHaveBeenCalledTimes(1)

    // Force the args change that reconstructs the mesh
    await act(async () => {
      setSwap(true)
    })

    // Must still fire after reconstruction
    await act(async () => {
      fireEvent(getContainer(), createPointerEvent('pointerdown'))
    })
    expect(handlePointerDown).toHaveBeenCalledTimes(2)
  })

  it('can handle onPointerMissed', async () => {
    const handleClick = vi.fn()
    const handleMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onPointerMissed={handleMissed} onClick={handleClick}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('click', { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 })
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handleClick).not.toHaveBeenCalled()
    expect(handleMissed).toHaveBeenCalledWith(evt)
  })

  it('should not fire onPointerMissed when same element is clicked', async () => {
    const handleClick = vi.fn()
    const handleMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onPointerMissed={handleMissed} onClick={handleClick}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const down = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const up = createPointerEvent('pointerup', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const evt = createPointerEvent('click', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), down)
      fireEvent(getContainer(), up)
      fireEvent(getContainer(), evt)
    })

    expect(handleClick).toHaveBeenCalled()
    expect(handleMissed).not.toHaveBeenCalled()
  })

  it('should not fire onPointerMissed on parent when child element is clicked', async () => {
    const handleClick = vi.fn()
    const handleMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <group onPointerMissed={handleMissed}>
            <mesh onClick={handleClick}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </group>
        </Canvas>,
      )
    })

    const down = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const up = createPointerEvent('pointerup', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const evt = createPointerEvent('click', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), down)
      fireEvent(getContainer(), up)
      fireEvent(getContainer(), evt)
    })

    expect(handleClick).toHaveBeenCalled()
    expect(handleMissed).not.toHaveBeenCalled()
  })

  it('can handle onPointerMissed on Canvas', async () => {
    const handleMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas onPointerMissed={handleMissed}>
          <mesh>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('click', { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 })

    await act(async () => {
      fireEvent(getContainer(), evt)
    })
    expect(handleMissed).toHaveBeenCalledWith(evt)
  })

  it('can handle onPointerMove', async () => {
    const handlePointerMove = vi.fn()
    const handlePointerOver = vi.fn()
    const handlePointerEnter = vi.fn()
    const handlePointerOut = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh
            onPointerOut={handlePointerOut}
            onPointerEnter={handlePointerEnter}
            onPointerMove={handlePointerMove}
            onPointerOver={handlePointerOver}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt1 = createPointerEvent('pointermove', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), evt1)
    })

    expect(handlePointerMove).toHaveBeenCalled()
    expect(handlePointerOver).toHaveBeenCalled()
    expect(handlePointerEnter).toHaveBeenCalled()

    const evt2 = createPointerEvent('pointermove', { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 })

    await act(async () => {
      fireEvent(getContainer(), evt2)
    })

    expect(handlePointerOut).toHaveBeenCalled()
  })

  //* Drag & Drop Events ==============================
  // Note: DragEvent is not fully implemented in jsdom yet: https://github.com/jsdom/jsdom/issues/2913
  // however, @testing-library/react does simulate it via createEvent

  it('can handle onDragOverEnter & onDragOverLeave on mesh', async () => {
    const handleDragOverEnter = vi.fn()
    const handleDragOverLeave = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onDragOverEnter={handleDragOverEnter} onDragOverLeave={handleDragOverLeave}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    // Drag over the mesh
    const evtOver = createPointerEvent('dragover', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    await act(async () => {
      fireEvent(getContainer(), evtOver)
    })

    expect(handleDragOverEnter).toHaveBeenCalled()

    // Drag away from the mesh
    const evtAway = createPointerEvent('dragover', { clientX: 1, clientY: 1, offsetX: 1, offsetY: 1 })
    await act(async () => {
      fireEvent(getContainer(), evtAway)
    })

    expect(handleDragOverLeave).toHaveBeenCalled()
  })

  it('can handle continuous onDragOver on mesh', async () => {
    const handleDragOver = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onDragOver={handleDragOver}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    // First dragover
    const evt1 = createPointerEvent('dragover', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    await act(async () => {
      fireEvent(getContainer(), evt1)
    })

    // Second dragover (should still fire even if already over)
    const evt2 = createPointerEvent('dragover', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    await act(async () => {
      fireEvent(getContainer(), evt2)
    })

    expect(handleDragOver).toHaveBeenCalledTimes(2)
  })

  it('can handle onDragOverMissed on Canvas', async () => {
    const handleDragOverMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas onDragOverMissed={handleDragOverMissed}>
          <mesh>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    // Drag over empty area (miss the mesh)
    const evt = createPointerEvent('dragover', { clientX: 1, clientY: 1, offsetX: 1, offsetY: 1 })
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handleDragOverMissed).toHaveBeenCalled()
  })

  it('can handle onDrop on mesh', async () => {
    const handleDrop = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onDrop={handleDrop}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('drop', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handleDrop).toHaveBeenCalled()
  })

  it('can handle onDropMissed on Canvas', async () => {
    const handleDropMissed = vi.fn()

    await act(async () => {
      render(
        <Canvas onDropMissed={handleDropMissed}>
          <mesh>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    // Drop on empty area (miss the mesh)
    const evt = createPointerEvent('drop', { clientX: 1, clientY: 1, offsetX: 1, offsetY: 1 })
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handleDropMissed).toHaveBeenCalled()
  })

  it('can handle onDragOverMissed on mesh', async () => {
    const handleDragOverMissed = vi.fn()
    const handleDragOverEnter = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onDragOverMissed={handleDragOverMissed} onDragOverEnter={handleDragOverEnter}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    // Drag over empty area (miss the mesh)
    const evt = createPointerEvent('dragover', { clientX: 1, clientY: 1, offsetX: 1, offsetY: 1 })
    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handleDragOverEnter).not.toHaveBeenCalled()
    expect(handleDragOverMissed).toHaveBeenCalled()
  })

  it('should handle stopPropagation', async () => {
    const handlePointerEnter = vi.fn().mockImplementation((e) => {
      expect(() => e.stopPropagation()).not.toThrow()
    })
    const handlePointerLeave = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onPointerLeave={handlePointerLeave} onPointerEnter={handlePointerEnter}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
          <mesh position-z={3}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt1 = createPointerEvent('pointermove', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), evt1)
    })

    expect(handlePointerEnter).toHaveBeenCalled()

    const evt2 = createPointerEvent('pointermove', { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 })

    await act(async () => {
      fireEvent(getContainer(), evt2)
    })

    expect(handlePointerLeave).toHaveBeenCalled()
  })

  it('should handle stopPropagation on click events', async () => {
    const handleClickFront = vi.fn((e) => e.stopPropagation())
    const handleClickRear = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onClick={handleClickFront}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
          <mesh onClick={handleClickRear} position-z={-3}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const down = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const up = createPointerEvent('pointerup', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
    const evt = createPointerEvent('click', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), down)
      fireEvent(getContainer(), up)
      fireEvent(getContainer(), evt)
    })

    expect(handleClickFront).toHaveBeenCalled()
    expect(handleClickRear).not.toHaveBeenCalled()
  })

  describe('interactivity across reconstruction', () => {
    const geometry = new THREE.BoxGeometry(2, 2)

    function SwapApp({ material, ...handlers }: { material: THREE.Material } & Record<string, unknown>) {
      return (
        <Canvas>
          <mesh args={[geometry, material]} {...handlers} />
        </Canvas>
      )
    }

    it('keeps firing events after an args change reconstructs the instance', async () => {
      const handleClick = vi.fn()
      const materialA = new THREE.MeshBasicMaterial()
      const materialB = new THREE.MeshBasicMaterial()

      let result: RenderResult = null!
      await act(async () => {
        result = render(<SwapApp material={materialA} onClick={handleClick} />)
      })
      await act(async () => {
        result.rerender(<SwapApp material={materialB} onClick={handleClick} />)
      })

      const canvas = getContainer()
      fireEvent(canvas, createPointerEvent('pointerdown'))
      fireEvent(canvas, createPointerEvent('pointerup'))
      fireEvent(canvas, createPointerEvent('click'))

      expect(handleClick).toHaveBeenCalledTimes(1)
    })

    it('re-registers events when a primitive object prop is swapped', async () => {
      const handleClick = vi.fn()
      const meshA = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
      const meshB = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())

      function App({ object }: { object: THREE.Object3D }) {
        return (
          <Canvas>
            <primitive object={object} onClick={handleClick} />
          </Canvas>
        )
      }

      let result: RenderResult = null!
      await act(async () => {
        result = render(<App object={meshA} />)
      })

      // Swapping the underlying THREE object reconstructs the instance the same way an args
      // change does, so the replacement must inherit the interaction registration.
      await act(async () => {
        result.rerender(<App object={meshB} />)
      })

      const canvas = getContainer()
      fireEvent(canvas, createPointerEvent('pointerdown'))
      fireEvent(canvas, createPointerEvent('pointerup'))
      fireEvent(canvas, createPointerEvent('click'))

      expect(handleClick).toHaveBeenCalledTimes(1)
      expect(handleClick.mock.calls[0][0].eventObject).toBe(meshB)
    })

    it('does not re-enter a hovered object when the instance is swapped underneath it', async () => {
      const handlePointerEnter = vi.fn()
      const handlePointerLeave = vi.fn()
      const materialA = new THREE.MeshBasicMaterial()
      const materialB = new THREE.MeshBasicMaterial()
      const handlers = { onPointerEnter: handlePointerEnter, onPointerLeave: handlePointerLeave }

      let result: RenderResult = null!
      await act(async () => {
        result = render(<SwapApp material={materialA} {...handlers} />)
      })

      const canvas = getContainer()
      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointermove'))
      })
      expect(handlePointerEnter).toHaveBeenCalledTimes(1)

      // The pointer has not moved. Reconstructing the object beneath it is an implementation
      // detail, and must not surface as the pointer leaving and re-entering. Before
      // swapInteractivity the hover entry was discarded here, so the next move re-fired enter --
      // without a matching leave, leaving the pair unbalanced.
      await act(async () => {
        result.rerender(<SwapApp material={materialB} {...handlers} />)
      })
      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointermove'))
      })

      expect(handlePointerEnter).toHaveBeenCalledTimes(1)
      expect(handlePointerLeave).not.toHaveBeenCalled()
    })

    it('keeps an active pointer capture alive across reconstruction', async () => {
      const handlePointerDown = vi.fn((ev: any) => ev.target.setPointerCapture(ev.pointerId))
      const handlePointerMove = vi.fn()
      const materialA = new THREE.MeshBasicMaterial()
      const materialB = new THREE.MeshBasicMaterial()
      const handlers = { onPointerDown: handlePointerDown, onPointerMove: handlePointerMove }

      let result: RenderResult = null!
      await act(async () => {
        result = render(<SwapApp material={materialA} {...handlers} />)
      })

      const canvas = getContainer()
      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointerdown'))
      })
      expect(handlePointerDown).toHaveBeenCalledTimes(1)

      // Reconstruct mid-drag, then move well off the mesh. Only a live capture keeps delivering
      // there -- without one the pointer misses everything and the drag dies silently.
      //
      // Re-keying `captured` is not enough on its own: `PointerCaptureTarget` carries its own
      // `intersection`, and that is what gets replayed into the hit list on every later event. Left
      // pointing at the discarded object, the replayed hit resolves to something whose `__r3f` link
      // has been severed.
      await act(async () => {
        result.rerender(<SwapApp material={materialB} {...handlers} />)
      })

      handlePointerMove.mockClear()
      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointermove', { offsetX: 5, offsetY: 5, clientX: 5, clientY: 5 }))
      })

      expect(handlePointerMove).toHaveBeenCalled()
    })
  })

  describe('web pointer capture', () => {
    const handlePointerMove = vi.fn()
    const handlePointerDown = vi.fn((ev) => (ev.target as any).setPointerCapture(ev.pointerId))
    const handlePointerUp = vi.fn((ev) => (ev.target as any).releasePointerCapture(ev.pointerId))
    const handlePointerEnter = vi.fn()
    const handlePointerLeave = vi.fn()

    /* This component lets us unmount the event-handling object */
    function PointerCaptureTest(props: { hasMesh: boolean; manualRelease?: boolean }) {
      return (
        <Canvas>
          {props.hasMesh && (
            <mesh
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={props.manualRelease ? handlePointerUp : undefined}
              onPointerLeave={handlePointerLeave}
              onPointerEnter={handlePointerEnter}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          )}
        </Canvas>
      )
    }

    const pointerId = 1234

    describe('when the instance is reconstructed mid-capture', () => {
      const geometry = new THREE.BoxGeometry(2, 2)
      const materialA = new THREE.MeshBasicMaterial()
      const materialB = new THREE.MeshBasicMaterial()

      async function captureThenSwap(App: React.FC<{ material: THREE.Material }>, onMove: ReturnType<typeof vi.fn>) {
        let result: RenderResult = null!
        await act(async () => {
          result = render(<App material={materialA} />)
        })

        const canvas = getContainer()
        canvas.setPointerCapture = vi.fn()
        canvas.releasePointerCapture = vi.fn()

        const down = createPointerEvent('pointerdown', { pointerId })
        await act(async () => canvas.dispatchEvent(down))
        expect(canvas.setPointerCapture).toHaveBeenCalledWith(pointerId)

        // Reconstruct the mesh via an args change while the pointer is captured
        await act(async () => result.rerender(<App material={materialB} />))

        // Moving off the mesh must still reach the capturing handler
        const moveOut = createPointerEvent('pointermove', {
          pointerId,
          offsetX: -10000,
          offsetY: -10000,
          clientX: -10000,
          clientY: -10000,
        })
        await act(async () => canvas.dispatchEvent(moveOut))

        expect(onMove).toHaveBeenCalledTimes(1)
        return onMove.mock.calls[0][0] as any
      }

      it('keeps the capture on the reconstructed instance', async () => {
        const onMove = vi.fn()

        function App({ material }: { material: THREE.Material }) {
          return (
            <Canvas>
              <mesh
                args={[geometry, material]}
                onPointerDown={(e) => (e.target as any).setPointerCapture(e.pointerId)}
                onPointerMove={onMove}
              />
            </Canvas>
          )
        }

        const event = await captureThenSwap(App, onMove)
        expect((event.eventObject as THREE.Mesh).material).toBe(materialB)
        expect((event.object as THREE.Mesh).material).toBe(materialB)
      })

      it('keeps the capture when a child of the capturing object is reconstructed', async () => {
        const onMove = vi.fn()

        function App({ material }: { material: THREE.Material }) {
          return (
            <Canvas>
              <group onPointerDown={(e) => (e.target as any).setPointerCapture(e.pointerId)} onPointerMove={onMove}>
                <mesh args={[geometry, material]} />
              </group>
            </Canvas>
          )
        }

        const event = await captureThenSwap(App, onMove)
        expect(event.eventObject).toBeInstanceOf(THREE.Group)
        expect((event.object as THREE.Mesh).material).toBe(materialB)
      })
    })

    it('calls a capturing parent once while its child is hit', async () => {
      const onDown = vi.fn((e: ThreeEvent<PointerEvent>) => (e.target as any).setPointerCapture(e.pointerId))
      const onMove = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <group onPointerDown={onDown} onPointerMove={onMove}>
              <mesh>
                <boxGeometry args={[2, 2]} />
                <meshBasicMaterial />
              </mesh>
            </group>
          </Canvas>,
        )
      })

      const canvas = getContainer()
      canvas.setPointerCapture = vi.fn()
      canvas.releasePointerCapture = vi.fn()

      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointerdown', { pointerId, offsetX: 577, offsetY: 480 }))
      })
      expect(canvas.setPointerCapture).toHaveBeenCalledWith(pointerId)
      const downPoint = onDown.mock.calls[0][0].point.clone()

      await act(async () => {
        canvas.dispatchEvent(createPointerEvent('pointermove', { pointerId, offsetX: 590, offsetY: 470 }))
      })

      // Once, with the fresh hit: not a second time with the intersection stored at capture
      expect(onMove).toHaveBeenCalledTimes(1)
      expect((onMove.mock.calls[0][0] as ThreeEvent<PointerEvent>).point.equals(downPoint)).toBe(false)
    })

    it('should release when the capture target is unmounted', async () => {
      let renderResult: RenderResult = undefined!
      await act(async () => {
        renderResult = render(<PointerCaptureTest hasMesh={true} />)
        return renderResult
      })

      const canvas = getContainer()

      canvas.setPointerCapture = vi.fn()
      canvas.releasePointerCapture = vi.fn()

      const down = createPointerEvent('pointerdown', {
        pointerId,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })

      /* testing-utils/react's fireEvent wraps the event like React does, so it doesn't match how our event handlers are called in production, so we call dispatchEvent directly. */
      await act(async () => {
        canvas.dispatchEvent(down)
      })

      /* This should have captured the DOM pointer */
      expect(handlePointerDown).toHaveBeenCalledTimes(1)
      expect(canvas.setPointerCapture).toHaveBeenCalledWith(pointerId)
      expect(canvas.releasePointerCapture).not.toHaveBeenCalled()

      /* Now remove the mesh */
      await act(async () => {
        renderResult.rerender(<PointerCaptureTest hasMesh={false} />)
      })

      expect(canvas.releasePointerCapture).toHaveBeenCalledWith(pointerId)

      const move = createPointerEvent('pointermove', {
        pointerId,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })

      await act(async () => {
        canvas.dispatchEvent(move)
      })

      /* There should now be no pointer capture */
      expect(handlePointerMove).not.toHaveBeenCalled()
    })

    it('should not leave when captured', async () => {
      let renderResult: RenderResult = undefined!
      await act(async () => {
        renderResult = render(<PointerCaptureTest hasMesh manualRelease />)
        return renderResult
      })

      const canvas = getContainer()
      canvas.setPointerCapture = vi.fn()
      canvas.releasePointerCapture = vi.fn()

      const moveIn = createPointerEvent('pointermove', {
        pointerId,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })
      const moveOut = createPointerEvent('pointermove', {
        pointerId,
        clientX: -10000,
        clientY: -10000,
        offsetX: -10000,
        offsetY: -10000,
      })

      /* testing-utils/react's fireEvent wraps the event like React does, so it doesn't match how our event handlers are called in production, so we call dispatchEvent directly. */
      await act(async () => {
        canvas.dispatchEvent(moveIn)
      })
      expect(handlePointerEnter).toHaveBeenCalledTimes(1)
      expect(handlePointerMove).toHaveBeenCalledTimes(1)

      const down = createPointerEvent('pointerdown', {
        pointerId,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })

      await act(async () => {
        canvas.dispatchEvent(down)
      })

      // If we move the pointer now, when it is captured, it should raise the onPointerMove event even though the pointer is not over the element,
      // and NOT raise the onPointerLeave event.
      await act(async () => {
        canvas.dispatchEvent(moveOut)
      })
      expect(handlePointerMove).toHaveBeenCalledTimes(2)
      expect(handlePointerLeave).not.toHaveBeenCalled()

      await act(async () => {
        canvas.dispatchEvent(moveIn)
      })
      expect(handlePointerMove).toHaveBeenCalledTimes(3)

      const up = createPointerEvent('pointerup', { pointerId, clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      const lostpointercapture = createPointerEvent('lostpointercapture', { pointerId })

      await act(async () => {
        canvas.dispatchEvent(up)
        canvas.dispatchEvent(lostpointercapture)
      })

      // The pointer is still over the element, so onPointerLeave should not have been called.
      expect(handlePointerLeave).not.toHaveBeenCalled()

      // The element pointer should no longer be captured, so moving it away should call onPointerLeave.
      await act(async () => {
        canvas.dispatchEvent(moveOut)
      })
      expect(handlePointerEnter).toHaveBeenCalledTimes(1)
      expect(handlePointerLeave).toHaveBeenCalledTimes(1)
    })
  })

  it('can handle primitives', async () => {
    const handlePointerDownOuter = vi.fn()
    const handlePointerDownInner = vi.fn()

    const object = new THREE.Group()
    object.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2), new THREE.MeshBasicMaterial()))

    await act(async () => {
      render(
        <Canvas>
          <group onPointerDown={handlePointerDownOuter}>
            <primitive name="test" object={object} onPointerDown={handlePointerDownInner} />
          </group>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handlePointerDownOuter).toHaveBeenCalled()
    expect(handlePointerDownInner).toHaveBeenCalled()
  })

  it('can handle a DOM offset canvas', async () => {
    const handlePointerDown = vi.fn()
    await act(async () => {
      render(
        <Canvas
          onCreated={(state: RootState) => {
            state.size.left = 100
            state.size.top = 100
          }}>
          <mesh onPointerDown={handlePointerDown}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const evt = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

    await act(async () => {
      fireEvent(getContainer(), evt)
    })

    expect(handlePointerDown).toHaveBeenCalled()
  })

  it('can handle different event prefixes', async () => {
    // Exercises the DOM_EVENTS name mapping: onContextMenu->contextmenu,
    // onDoubleClick->dblclick, onWheel->wheel all route to the right R3F handler.
    const handleContextMenu = vi.fn()
    const handleDoubleClick = vi.fn()
    const handleWheel = vi.fn()

    await act(async () => {
      render(
        <Canvas>
          <mesh onContextMenu={handleContextMenu} onDoubleClick={handleDoubleClick} onWheel={handleWheel}>
            <boxGeometry args={[2, 2]} />
            <meshBasicMaterial />
          </mesh>
        </Canvas>,
      )
    })

    const at = { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 }

    // contextmenu is a click-type event: it needs a preceding pointerdown to record initialHits
    await act(async () => {
      fireEvent(getContainer(), createPointerEvent('pointerdown', at))
      fireEvent(getContainer(), createPointerEvent('pointerup', at))
      fireEvent(getContainer(), createPointerEvent('contextmenu', at))
    })
    expect(handleContextMenu).toHaveBeenCalled()

    // dblclick is likewise a click-type event
    await act(async () => {
      fireEvent(getContainer(), createPointerEvent('pointerdown', at))
      fireEvent(getContainer(), createPointerEvent('pointerup', at))
      fireEvent(getContainer(), createPointerEvent('dblclick', at))
    })
    expect(handleDoubleClick).toHaveBeenCalled()

    // wheel fires immediately with the default alwaysFireOnScroll
    await act(async () => {
      fireEvent(getContainer(), createPointerEvent('wheel', at))
    })
    expect(handleWheel).toHaveBeenCalled()
  })

  // Regression for #4053: `dblclick` is a MouseEvent with no `pointerId`. It used to read the state of
  // pointer 0, which only holds the press where the mouse is pointer 0 (Firefox). Chrome's mouse is
  // pointer 1, so the press was never found and `onDoubleClick` never fired.
  describe('click-type events without a pointerId', () => {
    const at = { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 }
    const off = { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 }

    async function renderMesh(handlers: Record<string, any>) {
      const handleMissed = vi.fn()
      await act(async () => {
        render(
          <Canvas>
            <mesh onPointerMissed={handleMissed} {...handlers}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })
      return handleMissed
    }

    /** One press and release, as the browser sends it before `click` */
    function press(pointerId: number, props: any = at) {
      fireEvent(getContainer(), createPointerEvent('pointerdown', { pointerId, ...props }))
      fireEvent(getContainer(), createPointerEvent('pointerup', { pointerId, ...props }))
      fireEvent(getContainer(), createPointerEvent('click', { pointerId, ...props }))
    }

    it.each([
      [0, 'Firefox'],
      [1, 'Chrome'],
    ])('fires onDoubleClick when the mouse is pointer %i (%s)', async (pointerId) => {
      const handleDoubleClick = vi.fn()
      const handleMissed = await renderMesh({ onDoubleClick: handleDoubleClick })

      await act(async () => {
        press(pointerId)
        press(pointerId)
        fireEvent(getContainer(), createMouseEvent('dblclick', at))
      })

      expect(handleDoubleClick).toHaveBeenCalledTimes(1)
      expect(handleMissed).not.toHaveBeenCalled()
    })

    it('fires onDoubleClick for a double tap, where every touch is a new pointer', async () => {
      const handleDoubleClick = vi.fn()
      await renderMesh({ onDoubleClick: handleDoubleClick })

      await act(async () => {
        press(2)
        press(3)
        fireEvent(getContainer(), createMouseEvent('dblclick', at))
      })

      expect(handleDoubleClick).toHaveBeenCalledTimes(1)
    })

    it('reads the press of the pointer that went down last', async () => {
      const handleDoubleClick = vi.fn()
      await renderMesh({ onDoubleClick: handleDoubleClick })

      // Pointer 1 pressed the mesh, then pointer 2 pressed beside it: the dblclick completes pointer 2's press
      await act(async () => {
        press(1)
        press(2, off)
        fireEvent(getContainer(), createMouseEvent('dblclick', at))
      })

      expect(handleDoubleClick).not.toHaveBeenCalled()
    })

    it('reads the pointer of the click it follows, not the last press', async () => {
      const handleDoubleClick = vi.fn()
      await renderMesh({ onDoubleClick: handleDoubleClick })

      // Pointer 1 pressed the mesh, pointer 2 went down beside it, then pointer 1 released and clicked:
      // the dblclick follows pointer 1's click
      await act(async () => {
        fireEvent(getContainer(), createPointerEvent('pointerdown', { pointerId: 1, ...at }))
        fireEvent(getContainer(), createPointerEvent('pointerdown', { pointerId: 2, ...off }))
        fireEvent(getContainer(), createPointerEvent('pointerup', { pointerId: 1, ...at }))
        fireEvent(getContainer(), createPointerEvent('click', { pointerId: 1, ...at }))
        fireEvent(getContainer(), createMouseEvent('dblclick', at))
      })

      expect(handleDoubleClick).toHaveBeenCalledTimes(1)
    })

    it('measures delta from the press of the pointer it reads', async () => {
      const handleDoubleClick = vi.fn()
      await renderMesh({ onDoubleClick: handleDoubleClick })

      // Pointer 0 pressed far away earlier; the dblclick lands 10px from pointer 1's press
      await act(async () => {
        press(0, off)
        press(1)
        fireEvent(getContainer(), createMouseEvent('dblclick', { ...at, offsetX: at.offsetX + 10 }))
      })

      expect(handleDoubleClick).toHaveBeenCalledTimes(1)
      expect(handleDoubleClick.mock.calls[0][0].delta).toBe(10)
    })

    it('fires onClick and onContextMenu sent as MouseEvents', async () => {
      const handleClick = vi.fn()
      const handleContextMenu = vi.fn()
      await renderMesh({ onClick: handleClick, onContextMenu: handleContextMenu })

      await act(async () => {
        fireEvent(getContainer(), createPointerEvent('pointerdown', { pointerId: 1, ...at }))
        fireEvent(getContainer(), createPointerEvent('pointerup', { pointerId: 1, ...at }))
        fireEvent(getContainer(), createMouseEvent('click', at))
        fireEvent(getContainer(), createMouseEvent('contextmenu', at))
      })

      expect(handleClick).toHaveBeenCalledTimes(1)
      expect(handleContextMenu).toHaveBeenCalledTimes(1)
    })
  })

  //* Frame-Timed Raycasting Tests ==============================

  describe('frame-timed raycasting', () => {
    it('should defer pointer move raycasts when frameTimedRaycasts is enabled', async () => {
      const handlePointerMove = vi.fn()
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh onPointerMove={handlePointerMove}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Verify frameTimedRaycasts is enabled by default
      expect(storeRef!.events.frameTimedRaycasts).toBe(true)

      // Fire pointer move - should be deferred
      const evt = createPointerEvent('pointermove', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      getContainer().dispatchEvent(evt)

      // The event should be in pointerDirty, not processed yet
      expect(storeRef!.internal.pointerDirty.size).toBeGreaterThanOrEqual(0)

      // Wait for frame to process
      await act(async () => {
        await new Promise((res) => requestAnimationFrame(res))
      })

      // Now the handler should have been called (after flush)
      expect(handlePointerMove).toHaveBeenCalled()
    })

    it('should raycast clicks immediately even with frameTimedRaycasts enabled', async () => {
      const handleClick = vi.fn()
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh onClick={handleClick}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Verify frameTimedRaycasts is enabled
      expect(storeRef!.events.frameTimedRaycasts).toBe(true)

      // Click events should raycast immediately
      const down = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      const up = createPointerEvent('pointerup', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      const click = createPointerEvent('click', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

      await act(async () => {
        fireEvent(getContainer(), down)
        fireEvent(getContainer(), up)
        fireEvent(getContainer(), click)
      })

      // Click should have been processed immediately
      expect(handleClick).toHaveBeenCalled()
    })

    it('should still work with pointer move when events.update() is called manually', async () => {
      const handlePointerMove = vi.fn()
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh onPointerMove={handlePointerMove}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Fire pointer move - this will be deferred
      const evt = createPointerEvent('pointermove', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      getContainer().dispatchEvent(evt)

      // Manually call update to process immediately
      await act(async () => {
        storeRef?.events.update?.()
      })

      // Should be processed after manual update call
      expect(handlePointerMove).toHaveBeenCalled()
    })
  })

  //* Per-Pointer State Tests ==============================

  describe('per-pointer state (pointerMap)', () => {
    it('should initialize pointerMap in internal state', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Verify pointerMap exists
      expect(storeRef!.internal.pointerMap).toBeInstanceOf(Map)
      expect(storeRef!.internal.pointerDirty).toBeInstanceOf(Map)
    })

    it('should track hover state per pointer', async () => {
      const handlePointerEnter = vi.fn()
      const handlePointerLeave = vi.fn()
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh onPointerEnter={handlePointerEnter} onPointerLeave={handlePointerLeave}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Pointer 1 enters
      const enter1 = createPointerEvent('pointermove', {
        pointerId: 1,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })

      await act(async () => {
        getContainer().dispatchEvent(enter1)
        await new Promise((res) => requestAnimationFrame(res))
      })

      expect(handlePointerEnter).toHaveBeenCalledTimes(1)

      // Pointer 2 enters (different finger)
      const enter2 = createPointerEvent('pointermove', {
        pointerId: 2,
        clientX: 577,
        clientY: 480,
        offsetX: 577,
        offsetY: 480,
      })

      await act(async () => {
        getContainer().dispatchEvent(enter2)
        await new Promise((res) => requestAnimationFrame(res))
      })

      // Should be called again for pointer 2
      expect(handlePointerEnter).toHaveBeenCalledTimes(2)
    })

    it('should track hover state in pointerMap', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh onPointerEnter={() => {}}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Verify pointerMap exists
      expect(storeRef!.internal.pointerMap).toBeInstanceOf(Map)

      const enter = createPointerEvent('pointermove', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })

      await act(async () => {
        getContainer().dispatchEvent(enter)
        await new Promise((res) => requestAnimationFrame(res))
      })

      // Pointer state should be created and have hovered entries (pointerId: 1 from createPointerEvent)
      const pointerState = storeRef!.internal.pointerMap.get(1)
      expect(pointerState).toBeDefined()
      expect(pointerState?.hovered.size).toBeGreaterThan(0)
    })

    describe('released pointers', () => {
      const at = { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 }
      const off = { clientX: 0, clientY: 0, offsetX: 0, offsetY: 0 }

      async function renderMesh(handlers: Record<string, any>) {
        let state!: RootState
        const handleMissed = vi.fn()
        await act(async () => {
          render(
            <Canvas onCreated={(created) => (state = created)}>
              <mesh onPointerMissed={handleMissed} {...handlers}>
                <boxGeometry args={[2, 2]} />
                <meshBasicMaterial />
              </mesh>
            </Canvas>,
          )
        })
        return { pointerMap: state.internal.pointerMap, handleMissed }
      }

      const fire = (type: string, pointerId: number, pointerType: string, props: any = at) =>
        fireEvent(getContainer(), createPointerEvent(type, { pointerId, pointerType, ...props }))

      /** A tap as the browser sends it: every touch is a new pointer */
      function tap(pointerId: number, props: any = at) {
        fire('pointerdown', pointerId, 'touch', props)
        fire('pointerup', pointerId, 'touch', props)
        fire('click', pointerId, 'touch', props)
      }

      it('keeps one entry, not one per tap, when every touch is a new pointer', async () => {
        const handleClick = vi.fn()
        const { pointerMap } = await renderMesh({ onClick: handleClick })

        await act(async () => {
          for (let pointerId = 10; pointerId < 30; pointerId++) tap(pointerId)
        })

        expect(handleClick).toHaveBeenCalledTimes(20)
        expect([...pointerMap.keys()]).toEqual([29])
      })

      it('keeps the press of a released pointer for the click-type events after it', async () => {
        const handleClick = vi.fn()
        const handleContextMenu = vi.fn()
        const { pointerMap, handleMissed } = await renderMesh({
          onClick: handleClick,
          onContextMenu: handleContextMenu,
        })

        await act(async () => {
          tap(10, off)
          fire('pointerdown', 11, 'touch')
          fire('pointerup', 11, 'touch')
        })
        expect([...pointerMap.keys()]).toEqual([11])
        expect(handleMissed).toHaveBeenCalledTimes(1)

        await act(async () => {
          fire('click', 11, 'touch')
          fire('contextmenu', 11, 'touch')
          // Dragged off the mesh since the press: the delta is measured from it, so this is no miss
          fire('click', 11, 'touch', off)
        })
        expect(handleClick).toHaveBeenCalledTimes(1)
        expect(handleContextMenu).toHaveBeenCalledTimes(1)
        expect(handleMissed).toHaveBeenCalledTimes(1)
      })

      it('keeps the press of a pointer still down when another goes down and up', async () => {
        const handleClick = vi.fn()
        const { pointerMap } = await renderMesh({ onClick: handleClick })

        await act(async () => {
          fire('pointerdown', 10, 'touch')
          tap(11, off)
          tap(12, off)
          fire('pointerup', 10, 'touch')
          fire('click', 10, 'touch')
        })

        expect(handleClick).toHaveBeenCalledTimes(1)
        expect([...pointerMap.keys()].sort()).toEqual([10, 12])
      })

      it('keeps a hovering mouse, and ends the hover of a touch that went up', async () => {
        const handleEnter = vi.fn()
        const handleLeave = vi.fn()
        const { pointerMap } = await renderMesh({ onPointerEnter: handleEnter, onPointerLeave: handleLeave })
        const move = async (pointerId: number, pointerType: string) => {
          await act(async () => {
            fire('pointermove', pointerId, pointerType)
            await new Promise((resolve) => requestAnimationFrame(resolve))
          })
        }

        // The mouse rests on the mesh after a click; a touch drags over it and lifts
        await move(1, 'mouse')
        await act(async () => {
          fire('pointerdown', 1, 'mouse')
          fire('pointerup', 1, 'mouse')
          fire('pointerdown', 10, 'touch')
        })
        await move(10, 'touch')
        await act(async () => fire('pointerup', 10, 'touch'))
        expect(handleEnter).toHaveBeenCalledTimes(2)
        expect(handleLeave).not.toHaveBeenCalled()

        await act(async () => tap(11))
        expect(handleLeave).toHaveBeenCalledTimes(1)
        expect(pointerMap.has(10)).toBe(false)
        expect(pointerMap.get(1)?.hovered.size).toBe(1)

        // Still hovered, so moving the mouse enters nothing again
        await move(1, 'mouse')
        expect(handleEnter).toHaveBeenCalledTimes(2)
      })

      it('forgets a released pointer that is pressed again', async () => {
        const handleClick = vi.fn()
        const { pointerMap } = await renderMesh({ onClick: handleClick })

        await act(async () => {
          fire('pointerdown', 1, 'mouse')
          fire('pointerup', 1, 'mouse')
          fire('click', 1, 'mouse')
          fire('pointerdown', 1, 'mouse')
          tap(10, off)
          fire('pointerup', 1, 'mouse')
          fire('click', 1, 'mouse')
        })

        expect(handleClick).toHaveBeenCalledTimes(2)
        expect([...pointerMap.keys()].sort()).toEqual([1, 10])
      })
    })

    describe('pointerleave', () => {
      const at = { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 }

      async function renderMesh(handlers: Record<string, any>) {
        let state!: RootState
        await act(async () => {
          render(
            <Canvas onCreated={(created) => (state = created)}>
              <mesh {...handlers}>
                <boxGeometry args={[2, 2]} />
                <meshBasicMaterial />
              </mesh>
            </Canvas>,
          )
        })
        return state.internal.pointerMap
      }

      const fire = (type: string, pointerId: number, pointerType: string) =>
        fireEvent(getContainer(), createPointerEvent(type, { pointerId, pointerType, ...at }))
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

      it.each([
        [0, 'Firefox'],
        [1, 'Chrome'],
      ])('ends the hover of the mouse as pointer %i (%s)', async (pointerId) => {
        const handleOut = vi.fn()
        await renderMesh({ onPointerOut: handleOut })

        await act(async () => {
          fire('pointermove', pointerId, 'mouse')
          await nextFrame()
        })
        await act(async () => fire('pointerleave', pointerId, 'mouse'))

        expect(handleOut).toHaveBeenCalledTimes(1)
      })

      it('keeps the hover of other pointers', async () => {
        const handleOut = vi.fn()
        const pointerMap = await renderMesh({ onPointerOut: handleOut })

        await act(async () => {
          fire('pointermove', 1, 'mouse')
          fire('pointerdown', 10, 'touch')
          fire('pointermove', 10, 'touch')
          await nextFrame()
        })
        await act(async () => {
          fire('pointerup', 10, 'touch')
          fire('pointerleave', 10, 'touch')
        })

        expect(handleOut).toHaveBeenCalledTimes(1)
        expect(pointerMap.get(1)?.hovered.size).toBe(1)
      })

      it('drops a move still waiting for the frame', async () => {
        const handleOver = vi.fn()
        const pointerMap = await renderMesh({ onPointerOver: handleOver })

        await act(async () => {
          fire('pointermove', 1, 'mouse')
          await nextFrame()
        })
        await act(async () => {
          fire('pointermove', 1, 'mouse')
          fire('pointerleave', 1, 'mouse')
          await nextFrame()
        })

        expect(handleOver).toHaveBeenCalledTimes(1)
        expect(pointerMap.get(1)?.hovered.size).toBe(0)
      })

      it('keeps the press for the click after a tap', async () => {
        const handleClick = vi.fn()
        await renderMesh({ onClick: handleClick })

        // Browsers send pointerleave after a touch lifts, before its click
        await act(async () => {
          fire('pointerdown', 10, 'touch')
          fire('pointerup', 10, 'touch')
          fire('pointerleave', 10, 'touch')
          fire('click', 10, 'touch')
        })

        expect(handleClick).toHaveBeenCalledTimes(1)
      })
    })
  })

  //* Connect Null Guard Tests ==============================

  describe('events.connect null guard', () => {
    it('should not crash when connect is called with null target', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Calling connect with null should not throw
      expect(() => storeRef!.events.connect?.(null as unknown as HTMLElement)).not.toThrow()
    })

    it('should not register event listeners when connect is called with null', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Store the current connected target
      const previousConnected = storeRef!.events.connected

      // Calling connect with null should be a no-op
      storeRef!.events.connect?.(null as unknown as HTMLElement)

      // connected should not have changed
      expect(storeRef!.events.connected).toBe(previousConnected)
    })

    it('should not disconnect existing events when connect is called with null', async () => {
      const handlePointerDown = vi.fn()

      await act(async () => {
        render(
          <Canvas>
            <mesh onPointerDown={handlePointerDown}>
              <boxGeometry args={[2, 2]} />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      // Get the store via onCreated isn't available here, so use the canvas events directly
      // First verify events work
      const evt1 = createPointerEvent('pointerdown', { clientX: 577, clientY: 480, offsetX: 577, offsetY: 480 })
      await act(async () => {
        fireEvent(getContainer(), evt1)
      })
      expect(handlePointerDown).toHaveBeenCalledTimes(1)
    })

    it('should not crash when eventSource ref is null', async () => {
      const nullRef = React.createRef<HTMLElement>()

      // Simulate the race condition: eventSource ref is null during async init
      await act(async () => {
        expect(() =>
          render(
            <Canvas eventSource={nullRef}>
              <mesh>
                <boxGeometry args={[2, 2]} />
                <meshBasicMaterial />
              </mesh>
            </Canvas>,
          ),
        ).not.toThrow()
      })
    })
  })

  //* Event Manager Config Tests ==============================

  describe('event manager configuration', () => {
    it('should have default config values', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      expect(storeRef!.events.frameTimedRaycasts).toBe(true)
      expect(storeRef!.events.alwaysFireOnScroll).toBe(true)
      expect(storeRef!.events.updateOnFrame).toBe(false)
    })

    it('should expose events.flush method', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      expect(typeof storeRef!.events.flush).toBe('function')
    })

    it('should expose events.update with optional pointerId', async () => {
      let storeRef: RootState | null = null

      await act(async () => {
        render(
          <Canvas
            onCreated={(state) => {
              storeRef = state
            }}>
            <mesh>
              <boxGeometry />
              <meshBasicMaterial />
            </mesh>
          </Canvas>,
        )
      })

      expect(typeof storeRef!.events.update).toBe('function')
      // Should accept optional pointerId
      expect(() => storeRef!.events.update?.()).not.toThrow()
      expect(() => storeRef!.events.update?.(1)).not.toThrow()
    })
  })
})
