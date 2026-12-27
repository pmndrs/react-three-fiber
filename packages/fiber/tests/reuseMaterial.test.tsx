import * as React from 'react'
import { act } from 'react'
import * as THREE from 'three'
import { createRoot, type ReconcilerRoot } from '../src/legacy'

describe('reusable materials', () => {
  let root: ReconcilerRoot<HTMLCanvasElement>

  beforeEach(() => {
    root = createRoot(document.createElement('canvas'))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('shares identity, updates the definition, and disposes after the last attachment', async () => {
    const first = React.createRef<THREE.MeshBasicMaterial>()
    const second = React.createRef<THREE.MeshBasicMaterial>()
    const firstMesh = React.createRef<THREE.Mesh>()
    const secondMesh = React.createRef<THREE.Mesh>()
    const scene = (color: string, showFirst: boolean, showSecond: boolean) => (
      <>
        {showFirst && (
          <mesh key="first" ref={firstMesh}>
            <meshBasicMaterial reuse name="shared" color={color} ref={first} />
          </mesh>
        )}
        {showSecond && (
          <mesh key="second" ref={secondMesh}>
            <meshBasicMaterial reuse name="shared" ref={second} />
          </mesh>
        )}
      </>
    )
    await act(async () => root.render(scene('red', true, true)))
    const material = first.current!
    const dispose = vi.spyOn(material, 'dispose')
    expect(second.current).toBe(material)
    expect(firstMesh.current?.material).toBe(material)
    expect(secondMesh.current?.material).toBe(material)
    await act(async () => root.render(scene('blue', true, true)))
    expect(material.color.getHexString()).toBe('0000ff')
    await act(async () => root.render(scene('blue', false, true)))
    expect(second.current).toBe(material)
    expect(dispose).not.toHaveBeenCalled()
    await act(async () => root.render(scene('blue', false, false)))
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('keeps different names and roots separate, including in StrictMode', async () => {
    const other = createRoot(document.createElement('canvas'))
    const a = React.createRef<THREE.MeshBasicMaterial>()
    const b = React.createRef<THREE.MeshBasicMaterial>()
    const c = React.createRef<THREE.MeshBasicMaterial>()
    const d = React.createRef<THREE.MeshBasicMaterial>()
    const dispose = vi.spyOn(THREE.MeshBasicMaterial.prototype, 'dispose')
    try {
      await act(async () =>
        root.render(
          <React.StrictMode>
            <mesh>
              <meshBasicMaterial reuse name="shared" ref={a} />
            </mesh>
            <mesh>
              <meshBasicMaterial reuse name="shared" ref={b} />
            </mesh>
            <mesh>
              <meshBasicMaterial reuse name="other" ref={c} />
            </mesh>
          </React.StrictMode>,
        ),
      )
      await act(async () =>
        other.render(
          <mesh>
            <meshBasicMaterial reuse name="shared" ref={d} />
          </mesh>,
        ),
      )
      expect(a.current).toBe(b.current)
      expect(a.current).not.toBe(c.current)
      expect(a.current).not.toBe(d.current)
      expect(a.current).not.toBeNull()
      expect(dispose).not.toHaveBeenCalled()
      await act(async () => root.render(null))
      expect(dispose).toHaveBeenCalledTimes(2)
    } finally {
      await act(async () => other.unmount())
      dispose.mockRestore()
    }
  })

  it('honors dispose={null} on a consumer', async () => {
    const ref = React.createRef<THREE.MeshBasicMaterial>()
    await act(async () =>
      root.render(
        <>
          <mesh>
            <meshBasicMaterial reuse name="shared" ref={ref} />
          </mesh>
          <mesh>
            <meshBasicMaterial reuse name="shared" dispose={null} />
          </mesh>
        </>,
      ),
    )
    const dispose = vi.spyOn(ref.current!, 'dispose')
    await act(async () => root.render(null))
    expect(dispose).not.toHaveBeenCalled()
  })

  it('leaves ordinary materials independent', async () => {
    const a = React.createRef<THREE.MeshBasicMaterial>()
    const b = React.createRef<THREE.MeshBasicMaterial>()
    await act(async () =>
      root.render(
        <>
          <mesh>
            <meshBasicMaterial name="shared" ref={a} />
          </mesh>
          <mesh>
            <meshBasicMaterial name="shared" ref={b} />
          </mesh>
        </>,
      ),
    )
    expect(a.current).not.toBe(b.current)
  })

  it('enables reuse on an ordinary material and shares it afterwards', async () => {
    const owner = React.createRef<THREE.MeshBasicMaterial>()
    const consumer = React.createRef<THREE.MeshBasicMaterial>()
    const ownerMesh = React.createRef<THREE.Mesh>()
    const consumerMesh = React.createRef<THREE.Mesh>()
    const scene = (reuse: boolean, showConsumer: boolean) => (
      <>
        <mesh ref={ownerMesh}>
          <meshBasicMaterial name="metal" color="red" reuse={reuse} ref={owner} />
        </mesh>
        {showConsumer && (
          <mesh ref={consumerMesh}>
            <meshBasicMaterial name="metal" reuse ref={consumer} />
          </mesh>
        )}
      </>
    )
    await act(async () => root.render(scene(false, false)))
    const ordinary = owner.current!
    await act(async () => root.render(scene(true, false)))
    const shared = owner.current!
    expect(shared).not.toBe(ordinary)
    expect(shared.color.getHexString()).toBe('ff0000')
    expect(ownerMesh.current?.material).toBe(shared)
    const dispose = vi.spyOn(shared, 'dispose')
    await act(async () => root.render(scene(true, true)))
    expect(consumer.current).toBe(shared)
    expect(consumerMesh.current?.material).toBe(shared)
    await act(async () => root.render(null))
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('rejects conflicting props when an ordinary material joins an owned reusable name', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const scene = (reuse: boolean) => (
      <>
        <mesh>
          <meshBasicMaterial reuse name="metal" color="red" />
        </mesh>
        <mesh>
          <meshBasicMaterial name="metal" color="blue" reuse={reuse} />
        </mesh>
      </>
    )
    try {
      await act(async () => root.render(scene(false)))
      await expect(async () => await act(async () => root.render(scene(true)))).rejects.toThrow('is a reference')
    } finally {
      log.mockRestore()
    }
  })

  it('rebinds an attachment when its name changes without disposing other consumers', async () => {
    const a = React.createRef<THREE.MeshBasicMaterial>()
    const b = React.createRef<THREE.MeshBasicMaterial>()
    const scene = (name: string) => (
      <>
        <mesh>
          <meshBasicMaterial reuse name="shared" ref={a} />
        </mesh>
        <mesh>
          <meshBasicMaterial reuse name={name} ref={b} />
        </mesh>
      </>
    )
    await act(async () => root.render(scene('shared')))
    const material = a.current!
    const dispose = vi.spyOn(material, 'dispose')
    await act(async () => root.render(scene('other')))
    expect(a.current).toBe(material)
    expect(b.current).not.toBe(material)
    expect(dispose).not.toHaveBeenCalled()
    await act(async () => root.render(null))
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      'missing name',
      <mesh>
        <meshBasicMaterial reuse />
      </mesh>,
      'requires a non-empty name',
    ],
    [
      'different constructor',
      <>
        <mesh>
          <meshBasicMaterial reuse name="shared" />
        </mesh>
        <mesh>
          <meshStandardMaterial reuse name="shared" />
        </mesh>
      </>,
      'different constructor',
    ],
    [
      'conflicting props',
      <>
        <mesh>
          <meshBasicMaterial reuse name="shared" />
        </mesh>
        <mesh>
          <meshBasicMaterial reuse name="shared" color="red" />
        </mesh>
      </>,
      'is a reference',
    ],
  ])('reports %s', async (_case, scene, message) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(async () => await act(async () => root.render(scene))).rejects.toThrow(message)
    } finally {
      log.mockRestore()
    }
  })
})
