//* Visibility System ==============================
// Manages visibility events: onFramed, onOccluded, onVisible
// Includes WebGPU occlusion query support via Node-based observer
// Author: DennisSmolek

import type { Frustum, Material, Matrix4, Mesh, Object3D, Sphere, Vector3 } from 'three'
import type { Node } from 'three/webgpu'
import { updateFrustum } from './utils'
import { getThree } from './three'

//* Type Imports ==============================
import type { RootStore, RootState, VisibilityEntry, EventHandlers, OcclusionSupport } from '#types'

//* Module-level State ==============================
// Shared frustum for all visibility checks - avoids allocation per portal/root. Created on first
// check, from the root's own frustum: core has no three at module scope.
let tempFrustum: Frustum | undefined

// Track if we've already warned about WebGL occlusion (once per session)
let hasWarnedWebGL = false

/** Reset WebGL warning flag (for testing only) */
export function __resetWarningFlag() {
  hasWarnedWebGL = false
}

//* OcclusionObserverNode ==============================
// TSL Node that runs during render pass to cache isOccluded() results
// This is necessary because renderer.isOccluded() only works during render
// when _currentRenderContext is available.
//
// The node classes and TSL functions come from the WebGPU renderer support the root loaded
// (state.internal.support.occlusion): core imports neither three/webgpu nor three/tsl.

function createOcclusionObserverNode(store: RootStore, { Node, NodeUpdateType, uniform }: OcclusionSupport): Node {
  const node = new Node('float')
  node.updateType = NodeUpdateType.OBJECT

  // Override update method
  ;(node as any).update = function (frame: any) {
    const { internal } = store.getState()
    const registry = internal.visibilityRegistry
    const cache = internal.occlusionCache

    // During render, check ALL registered objects that need occlusion
    for (const entry of registry.values()) {
      const { object, handlers } = entry

      // Only check objects with occlusion-related handlers
      if (handlers.onOccluded || handlers.onVisible) {
        const isOccluded = frame.renderer.isOccluded(object)
        cache.set(object, isOccluded)
      }
    }
  }

  // Override setup method
  ;(node as any).setup = function () {
    return uniform(0)
  }

  return node
}

//* Occlusion Enable/Disable ==============================

/**
 * Enable the occlusion query system for this Canvas.
 * Creates an invisible observer mesh that caches isOccluded() results during render.
 *
 * @param store - The root store
 */
export function enableOcclusion(store: RootStore): void {
  const state = store.getState()
  const { internal, renderer } = state

  // Already enabled
  if (internal.occlusionEnabled) return

  // Check for WebGPU support
  const hasOcclusionSupport = typeof (renderer as any)?.isOccluded === 'function'

  if (!hasOcclusionSupport || internal.support?.kind !== 'webgpu') {
    // Warn once about WebGL limitation
    if (!hasWarnedWebGL) {
      console.warn(
        '[R3F] Warning: onOccluded/onVisible occlusion queries require WebGPU renderer. ' +
          'Occlusion events will not fire on WebGL.',
      )
      hasWarnedWebGL = true
    }
    return
  }

  setupOcclusion(store, internal.support.occlusion)
}

/** Internal setup for occlusion system */
function setupOcclusion(store: RootStore, occlusion: OcclusionSupport): void {
  const state = store.getState()
  const { internal, rootScene, set } = state
  const { Group, BoxGeometry, Mesh } = getThree()

  // Create internal helper group if it doesn't exist
  let helperGroup = internal.helperGroup
  if (!helperGroup) {
    helperGroup = new Group()
    helperGroup.name = '__r3fInternal'
    // @ts-ignore - mark as internal so users know not to mess with it
    helperGroup.__r3fInternal = true
    rootScene.add(helperGroup)
  }

  // Create the observer mesh with NodeMaterial
  const geometry = new BoxGeometry(1, 1, 1)
  const material = new occlusion.MeshBasicNodeMaterial({
    transparent: true,
    opacity: 0,
  })

  // Create and attach the observer node
  const observerNode = occlusion.nodeObject(createOcclusionObserverNode(store, occlusion))
  ;(material as any).colorNode = observerNode
  material.needsUpdate = true

  const mesh = new Mesh(geometry, material)
  mesh.name = '__r3fOcclusionObserver'
  mesh.scale.setScalar(0.0001) // Tiny
  mesh.frustumCulled = false // Always render so Node.update() runs
  // @ts-ignore
  mesh.__r3fInternal = true

  helperGroup.add(mesh)

  // Update internal state via Zustand's set() for proper reactivity
  set((state) => ({
    internal: {
      ...state.internal,
      helperGroup,
      occlusionObserver: mesh,
      occlusionEnabled: true,
    },
  }))
}

/**
 * Disable the occlusion query system and clean up resources.
 *
 * @param store - The root store
 */
export function disableOcclusion(store: RootStore): void {
  const { internal, set } = store.getState()

  if (!internal.occlusionEnabled) return

  // Remove observer mesh
  if (internal.occlusionObserver) {
    internal.occlusionObserver.removeFromParent()
    internal.occlusionObserver.geometry.dispose()
    ;(internal.occlusionObserver.material as Material).dispose()
  }

  // Clear cache
  internal.occlusionCache.clear()

  // Update internal state via Zustand's set() for proper reactivity
  set((state) => ({
    internal: {
      ...state.internal,
      occlusionObserver: null,
      occlusionEnabled: false,
    },
  }))
}

/**
 * Clean up the internal helper group (called on unmount).
 *
 * @param store - The root store
 */
export function cleanupHelperGroup(store: RootStore): void {
  const { internal, set } = store.getState()

  disableOcclusion(store)

  if (internal.helperGroup) {
    internal.helperGroup.removeFromParent()
    set((state) => ({
      internal: {
        ...state.internal,
        helperGroup: null,
      },
    }))
  }
}

//* Registration Functions ==============================

/**
 * Register an object for visibility tracking.
 * Called when an object has onFramed, onOccluded, or onVisible handlers.
 * Auto-enables occlusion if onOccluded or onVisible is used.
 *
 * @param store - The root store for this object
 * @param object - The THREE.Object3D to track
 * @param handlers - The visibility event handlers
 */
export function registerVisibility(
  store: RootStore,
  object: Object3D,
  handlers: Pick<EventHandlers, 'onFramed' | 'onOccluded' | 'onVisible'>,
): void {
  const { internal } = store.getState()
  const registry = internal.visibilityRegistry

  // Create entry with null initial states (will fire on first check)
  const entry: VisibilityEntry = {
    object,
    handlers,
    lastFramedState: null,
    lastOccludedState: null,
    lastVisibleState: null,
  }

  registry.set(object.uuid, entry)

  if (handlers.onOccluded || handlers.onVisible) acquireOcclusion(store, object)
}

// A primitive can outlive its root. Only undo the flag we installed, after its last user leaves.
const queries = new WeakMap<Object3D, { users: number; previous: boolean | undefined }>()

function acquireOcclusion(store: RootStore, object: Object3D & { occlusionTest?: boolean }): void {
  const query = queries.get(object)
  if (query) query.users++
  else queries.set(object, { users: 1, previous: object.occlusionTest })
  object.occlusionTest = true
  if (!store.getState().internal.occlusionEnabled) enableOcclusion(store)
}

function releaseOcclusion(object: Object3D & { occlusionTest?: boolean }): void {
  const query = queries.get(object)
  if (!query || --query.users > 0) return
  queries.delete(object)
  if (object.occlusionTest !== true) return
  if (query.previous === undefined) delete object.occlusionTest
  else object.occlusionTest = query.previous
}

/**
 * Unregister an object from visibility tracking.
 * Called when object is removed or handlers are cleared.
 *
 * @param store - The root store for this object
 * @param object - The THREE.Object3D to stop tracking
 */
export function unregisterVisibility(store: RootStore, object: Object3D): void {
  const { internal } = store.getState()
  const handlers = internal.visibilityRegistry.get(object.uuid)?.handlers
  if (handlers?.onOccluded || handlers?.onVisible) releaseOcclusion(object)
  internal.visibilityRegistry.delete(object.uuid)
  internal.occlusionCache.delete(object)
  forgetBounds(object)
}

/**
 * Update the handlers of an already-registered object, in place.
 *
 * This exists because it is NOT equivalent to calling `registerVisibility` again.
 * `registerVisibility` builds a fresh entry with `lastFramedState`, `lastOccludedState` and
 * `lastVisibleState` reset to `null`, and the checker treats `null` as "no previous state, fire
 * on the next check". Re-registering an already-tracked object would therefore re-fire
 * `onFramed`/`onOccluded`/`onVisible` even though nothing about the object's visibility changed,
 * breaking the "fires only on state change" contract.
 *
 * Updating in place swaps the handler closures while preserving that state.
 *
 * @param store    - The root store for this object
 * @param object   - The THREE.Object3D to update
 * @param handlers - The new visibility event handlers
 * @returns `true` if an entry existed and was updated, `false` if the object is not registered
 *          (in which case the caller should register it).
 */
export function updateVisibilityHandlers(
  store: RootStore,
  object: Object3D,
  handlers: Pick<EventHandlers, 'onFramed' | 'onOccluded' | 'onVisible'>,
): boolean {
  const { internal } = store.getState()
  const entry = internal.visibilityRegistry.get(object.uuid)
  if (!entry) return false

  const wasTracked = !!(entry.handlers.onOccluded || entry.handlers.onVisible)
  const track = !!(handlers.onOccluded || handlers.onVisible)
  entry.handlers = handlers

  if (track && !wasTracked) acquireOcclusion(store, object)
  if (!track && wasTracked) {
    releaseOcclusion(object)
    internal.occlusionCache.delete(object)
    entry.lastOccludedState = entry.lastVisibleState = null
  }

  return true
}

//* Check Function ==============================

/**
 * Check visibility state for all registered objects.
 * Called each frame before the render phase (via the frustum/visibility jobs'
 * { before: 'render' } scheduling).
 *
 * @param state - The current root state
 */
export function checkVisibility(state: RootState): void {
  const { internal, camera } = state
  const registry = internal.visibilityRegistry

  // Early exit if no objects registered
  if (registry.size === 0) return

  // Update temp frustum from current camera
  tempFrustum ??= state.frustum.clone()
  updateFrustum(camera, tempFrustum)

  // Iterate registered objects
  for (const entry of registry.values()) {
    const { object, handlers, lastFramedState, lastOccludedState, lastVisibleState } = entry

    // Compute frustum state once per object (shared between onFramed and onVisible)
    let inFrustum: boolean | null = null
    const computeFrustum = () => {
      if (inFrustum === null) {
        // This runs before render, which is where three refreshes world matrices. Without this a
        // newly mounted object is tested at the origin (an identity matrixWorld), so one placed out
        // of view reported onFramed(true) and then onFramed(false) a frame later.
        object.updateWorldMatrix(true, false)
        inFrustum = intersectsFrustum(tempFrustum!, object)
      }
      return inFrustum
    }

    //* Frustum Check (onFramed) --------------------------------
    if (handlers.onFramed) {
      const currentInFrustum = computeFrustum()

      // Fire only on state change
      if (currentInFrustum !== lastFramedState) {
        entry.lastFramedState = currentInFrustum
        handlers.onFramed(currentInFrustum)
      }
    }

    //* Occlusion Check (onOccluded) - WebGPU only, reads from cache --------------------------------
    // The cache is populated by OcclusionObserverNode during render pass
    let currentOcclusion: boolean | null = null
    if (handlers.onOccluded && internal.occlusionEnabled) {
      currentOcclusion = internal.occlusionCache.get(object) ?? null

      // Fire only on state change (and only for definite true/false, not null)
      if (currentOcclusion !== null && currentOcclusion !== lastOccludedState) {
        entry.lastOccludedState = currentOcclusion
        handlers.onOccluded(currentOcclusion)
      }
    }

    //* Combined Visibility Check (onVisible) --------------------------------
    if (handlers.onVisible) {
      // Always compute fresh frustum state for visibility check
      const currentInFrustum = computeFrustum()

      // Keep lastFramedState in sync even if onFramed isn't registered
      if (!handlers.onFramed && currentInFrustum !== lastFramedState) {
        entry.lastFramedState = currentInFrustum
      }

      // Read occlusion from cache if available
      let isOccluded = currentOcclusion
      if (isOccluded === null && internal.occlusionEnabled) {
        isOccluded = internal.occlusionCache.get(object) ?? null
      }
      // Default to not occluded if no occlusion data available
      if (isOccluded === null) isOccluded = false

      // Combined visibility: in frustum AND not occluded AND visible property is true
      const isVisible = currentInFrustum && !isOccluded && object.visible

      // Fire only on state change
      if (isVisible !== lastVisibleState) {
        entry.lastVisibleState = isVisible
        handlers.onVisible(isVisible)
      }
    }
  }
}

//* Utility Functions ==============================

let tempPoint: Vector3 | undefined
let tempSphere: Sphere | undefined
let tempMatrix: Matrix4 | undefined
let tempInverse: Matrix4 | undefined

// Bounds of what a tracked object without geometry contains, in that object's local space.
// `null` means it contains no geometry, so it is tested as a point. Computed on the first check
// and kept until the structure below the object changes (see invalidateVisibilityBounds).
const contentBounds = new WeakMap<Object3D, Sphere | null>()
// How many objects have an entry, so structure changes cost nothing while there are none.
let contentBoundsCount = 0

function forgetBounds(object: Object3D): void {
  if (contentBounds.delete(object)) contentBoundsCount--
}

/**
 * Drop the cached content bounds of `object` and of everything above it, so they are measured
 * again on the next visibility check. The reconciler calls this when it adds, removes or swaps a
 * child or an attached geometry; anything else that changes what a tracked group contains (moving
 * or scaling a child, editing a geometry) is not seen, and the app sets `boundingSphere` instead.
 */
export function invalidateVisibilityBounds(object: unknown): void {
  if (contentBoundsCount === 0) return
  let current = object as Object3D | null | undefined
  while (current && typeof current === 'object') {
    forgetBounds(current)
    current = current.parent
  }
}

/** The bounding sphere of everything below `object`, in its local space; null when there is none. */
function measureContentBounds(object: Object3D): Sphere | null {
  const three = getThree()
  tempSphere ??= new three.Sphere()
  tempMatrix ??= new three.Matrix4()
  tempInverse ??= new three.Matrix4()

  // Descendants have not been through a render yet on the first check
  object.updateWorldMatrix(false, true)
  const inverse = tempInverse.copy(object.matrixWorld).invert()
  const bounds = new three.Sphere()
  const part = tempSphere
  const toLocal = tempMatrix

  object.traverse((child) => {
    if (child === object) return
    // Same source three's frustum test reads: the object's own sphere, else its geometry's
    const own = child as Object3D & { boundingSphere?: Sphere | null; computeBoundingSphere?: () => void }
    let source: Sphere | null | undefined
    if (own.boundingSphere !== undefined) {
      if (own.boundingSphere === null) own.computeBoundingSphere?.()
      source = own.boundingSphere
    } else {
      const geometry = (child as Mesh).geometry
      if (geometry) {
        if (geometry.boundingSphere === null) geometry.computeBoundingSphere()
        source = geometry.boundingSphere
      }
    }
    if (!source || source.isEmpty()) return
    bounds.union(part.copy(source).applyMatrix4(toLocal.multiplyMatrices(inverse, child.matrixWorld)))
  })

  return bounds.isEmpty() ? null : bounds
}

/**
 * Whether an object is at least partly inside the frustum. `object.matrixWorld` must be current.
 *
 * Frustum.intersectsObject reads a bounding sphere: the object's own (InstancedMesh, BatchedMesh,
 * SkinnedMesh, or one the app assigned) or its geometry's, and throws when there is neither. A
 * group, light or bare Object3D has neither, so it is tested by the bounds of what it contains,
 * or as a point at its world position when it contains no geometry.
 *
 * Those bounds are measured once and cached in the object's local space: each frame only moves the
 * cached sphere by the object's world matrix, the cost of a mesh. Walking the subtree every frame
 * for every tracked object would not be.
 */
function intersectsFrustum(frustum: Frustum, object: Object3D): boolean {
  if ((object as Mesh).geometry || (object as { boundingSphere?: unknown }).boundingSphere !== undefined) {
    return frustum.intersectsObject(object)
  }

  let bounds = contentBounds.get(object)
  if (bounds === undefined) {
    bounds = measureContentBounds(object)
    contentBounds.set(object, bounds)
    contentBoundsCount++
  }

  if (bounds) {
    tempSphere ??= new (getThree().Sphere)()
    return frustum.intersectsSphere(tempSphere.copy(bounds).applyMatrix4(object.matrixWorld))
  }
  tempPoint ??= new (getThree().Vector3)()
  return frustum.containsPoint(tempPoint.setFromMatrixPosition(object.matrixWorld))
}

/**
 * Check if an object has any visibility handlers registered.
 *
 * @param handlers - The event handlers to check
 * @returns true if any visibility handler is present
 */
export function hasVisibilityHandlers(
  handlers: Partial<EventHandlers> | undefined,
): handlers is Pick<EventHandlers, 'onFramed' | 'onOccluded' | 'onVisible'> {
  if (!handlers) return false
  return !!(handlers.onFramed || handlers.onOccluded || handlers.onVisible)
}
