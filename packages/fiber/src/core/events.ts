import type * as THREE from 'three'
import { getThree } from './three'
import { getRootState } from './utils'
import { unregisterVisibility } from './visibility'

//* Type Imports ==============================
import type {
  Instance,
  RootState,
  RootStore,
  Intersection,
  ThreeEvent,
  DomEvent,
  Events,
  EventHandlers,
  EventManager,
  PointerState,
  XRPointerConfig,
} from '#types'

/** Default pointer ID for events without a pointer ID (e.g., mouse events) */
const DEFAULT_POINTER_ID = 0
/** Starting ID for XR pointers to avoid collision with DOM pointer IDs */
const XR_POINTER_ID_START = 1000

/** Get or create pointer state for a specific pointer ID */
function getPointerState(internal: RootState['internal'], pointerId: number): PointerState {
  let state = internal.pointerMap.get(pointerId)
  if (!state) {
    state = {
      hovered: new Map(),
      captured: new Map(),
      initialClick: [0, 0],
      initialHits: [],
    }
    internal.pointerMap.set(pointerId, state)
  }
  return state
}

/** Get pointer ID from event, defaulting to DEFAULT_POINTER_ID */
function getPointerId(event: DomEvent): number {
  return 'pointerId' in event ? event.pointerId : DEFAULT_POINTER_ID
}

function makeId(event: Intersection) {
  return (event.eventObject || event.object).uuid + '/' + event.index + event.instanceId
}

/**
 * Release pointer captures.
 * This is called by releasePointerCapture in the API, and when an object is removed.
 */
function releaseInternalPointerCapture(internal: RootState['internal'], obj: THREE.Object3D, pointerId: number): void {
  const pointerState = internal.pointerMap.get(pointerId)
  if (!pointerState) return

  const captureData = pointerState.captured.get(obj)
  if (captureData) {
    pointerState.captured.delete(obj)

    // Our own bookkeeping is done; the DOM release is best-effort on top of it.
    //
    // This runs from `removeInteractivity` during unmount, and the browser may well have released
    // the capture already -- on pointerup, on pointercancel, or when the element was detached. In
    // that case `releasePointerCapture` throws `NotFoundError` for an id it no longer considers
    // captured. Letting that escape means a component that was mid-drag when it unmounted takes
    // the whole teardown down with it.
    //
    // Unlike the swallowed errors removed elsewhere in v10, there is nothing here worth surfacing:
    // the release we wanted has happened either way, and warning on every such unmount would be
    // noise for a non-event.
    try {
      captureData.target.releasePointerCapture?.(pointerId)
    } catch {
      // Already released, or the target is gone. Either way the capture is not held.
    }
  }
}

/**
 * Moves every trace of interactivity from one object to its replacement, for reconstruction.
 *
 * When `args` or a `primitive`'s `object` changes, R3F builds a new three object and keeps the same
 * instance. Removing the old object from the interaction state and registering the new one from
 * scratch makes events *work* again (#3778), but it forgets what was in flight: a pointer resting on
 * the object fires a second `onPointerEnter` without ever having left, and an active pointer capture
 * is dropped mid-drag. Rewriting the references instead keeps the interaction continuous across a
 * swap the user never asked to see (#3744).
 *
 * Captures are re-keyed rather than released, so the DOM-level capture on `captureData.target` is
 * left alone — releasing and re-acquiring it is precisely the glitch being avoided.
 *
 * Visibility handlers are deliberately not transferred: that registry is keyed by `object.uuid`, so
 * the replacement re-registers itself through `applyProps`. The old entry is dropped here so it
 * cannot outlive the object it described.
 */
export function swapInteractivity(store: RootStore, object: THREE.Object3D, newObject: THREE.Object3D) {
  const { internal } = store.getState()

  // Replaced in place: an object's position in the interaction list feeds hit ordering, so the
  // replacement should inherit it rather than being appended at the end.
  for (let i = 0; i < internal.interaction.length; i++) {
    if (internal.interaction[i] === object) internal.interaction[i] = newObject
  }

  for (const pointerState of internal.pointerMap.values()) {
    for (let i = 0; i < pointerState.initialHits.length; i++) {
      if (pointerState.initialHits[i] === object) pointerState.initialHits[i] = newObject
    }

    // Hover entries are keyed by uuid, so a swap needs a new key as well as new references —
    // rewriting the value alone would strand the entry under the old object's id.
    pointerState.hovered.forEach((value, key) => {
      if (value.eventObject === object || value.object === object) {
        pointerState.hovered.delete(key)
        const next = {
          ...value,
          eventObject: value.eventObject === object ? newObject : value.eventObject,
          object: value.object === object ? newObject : value.object,
        }
        pointerState.hovered.set(makeId(next), next)
      }
    })

    // Captures need more than a re-key. The stored `intersection` is replayed into the hit list on
    // every subsequent event, and it holds its own `object`/`eventObject` references — leave those
    // pointing at the discarded object and the replay resolves to a corpse whose `__r3f` link has
    // already been severed, so the drag goes silent even though the capture "survived".
    for (const [key, captureData] of Array.from(pointerState.captured)) {
      const { intersection } = captureData
      if (key !== object && intersection.object !== object && intersection.eventObject !== object) continue
      if (key === object) pointerState.captured.delete(key)
      pointerState.captured.set(key === object ? newObject : key, {
        ...captureData,
        intersection: {
          ...intersection,
          object: intersection.object === object ? newObject : intersection.object,
          eventObject: intersection.eventObject === object ? newObject : intersection.eventObject,
        },
      })
    }
  }

  unregisterVisibility(store, object)
}

export function removeInteractivity(store: RootStore, object: THREE.Object3D) {
  const { internal } = store.getState()
  // Removes every trace of an object from the data store
  internal.interaction = internal.interaction.filter((o) => o !== object)

  // Clean up from all pointer states
  for (const [pointerId, pointerState] of internal.pointerMap) {
    // Remove from initialHits
    pointerState.initialHits = pointerState.initialHits.filter((o) => o !== object)
    // Remove from hovered
    pointerState.hovered.forEach((value, key) => {
      if (value.eventObject === object || value.object === object) {
        pointerState.hovered.delete(key)
      }
    })
    // Release any captures
    if (pointerState.captured.has(object)) {
      releaseInternalPointerCapture(internal, object, pointerId)
    }
  }

  // Remove from visibility registry (onFramed, onOccluded, onVisible)
  unregisterVisibility(store, object)
}

export function createEvents(store: RootStore) {
  /** The pointer that pressed or clicked last; click-type events without a `pointerId` belong to it */
  let lastPointerId = DEFAULT_POINTER_ID

  /** Calculates delta from initial click position */
  function calculateDistance(event: DomEvent, pointerId: number) {
    const { internal } = store.getState()
    const pointerState = internal.pointerMap.get(pointerId)
    if (!pointerState) return 0
    const [initialX, initialY] = pointerState.initialClick
    const dx = event.offsetX - initialX
    const dy = event.offsetY - initialY
    return Math.round(Math.sqrt(dx * dx + dy * dy))
  }

  /** Returns true if an instance has a valid pointer-event registered, this excludes scroll, clicks etc */
  function filterPointerEvents(objects: THREE.Object3D[]) {
    return objects.filter(
      (obj) =>
        ['Move', 'Over', 'Enter', 'Out', 'Leave'].some(
          (name) =>
            (obj as Instance<THREE.Object3D>['object']).__r3f?.handlers[('onPointer' + name) as keyof EventHandlers],
        ) ||
        ['OverEnter', 'OverLeave', 'Over'].some(
          (name) =>
            (obj as Instance<THREE.Object3D>['object']).__r3f?.handlers[('onDrag' + name) as keyof EventHandlers],
        ) ||
        (obj as Instance<THREE.Object3D>['object']).__r3f?.handlers.onDrop,
    )
  }

  function intersect(event: DomEvent, filter?: (objects: THREE.Object3D[]) => THREE.Object3D[]) {
    const state = store.getState()
    const duplicates = new Set<string>()
    const intersections: Intersection[] = []
    // Allow callers to eliminate event objects
    const eventsObjects = filter ? filter(state.internal.interaction) : state.internal.interaction
    // Reset all raycaster cameras to undefined
    for (let i = 0; i < eventsObjects.length; i++) {
      const state = getRootState(eventsObjects[i])
      if (state) {
        state.raycaster.camera = undefined!
      }
    }

    if (!state.previousRoot) {
      // Make sure root-level pointer and ray are set up
      state.events.compute?.(event, state)
    }

    function handleRaycast(obj: THREE.Object3D) {
      const state = getRootState(obj)
      // Skip event handling when noEvents is set, or when the raycasters camera is null
      if (!state || !state.events.enabled || state.raycaster.camera === null) return []

      // When the camera is undefined we have to call the event layers update function
      if (state.raycaster.camera === undefined) {
        state.events.compute?.(event, state, state.previousRoot?.getState())
        // If the camera is still undefined we have to skip this layer entirely
        if (state.raycaster.camera === undefined) state.raycaster.camera = null!
      }

      if (!state.raycaster.camera) return []

      // Bring world matrices up to date before intersecting. three's raycaster reads `matrixWorld`
      // and never refreshes it -- it assumes the render loop already has. That assumption breaks for
      // any event arriving between a React commit and the next rendered frame: the object has its
      // new `position`, its `matrixWorld` still says otherwise, and the hit is computed against
      // where it used to be. Two objects that have not been rendered yet both report the origin, so
      // their distances tie and "nearest first" silently degrades into scene order.
      //
      // `updateWorldMatrix(true, true)` walks ancestors first, then descendants, so a nested object
      // is correct even when its parent is what moved. Cheap in the common case -- three skips the
      // maths for anything not flagged dirty.
      obj.updateWorldMatrix(true, true)

      // Intersect object by object
      return state.raycaster.intersectObject(obj, true)
    }

    // Collect events
    let hits: THREE.Intersection<THREE.Object3D>[] = eventsObjects
      // Intersect objects
      .flatMap(handleRaycast)
      // Sort by interactive priority, then event priority, then distance
      // Objects with userData.interactivePriority take precedence over distance-based sorting
      .sort((a, b) => {
        // Check for object-level interactive priority (e.g., UI controls that render on top)
        const aInteractivePriority = a.object.userData?.interactivePriority as number | undefined
        const bInteractivePriority = b.object.userData?.interactivePriority as number | undefined

        // If either has interactivePriority, prioritize those objects
        if (aInteractivePriority !== undefined || bInteractivePriority !== undefined) {
          // Objects with interactivePriority come before those without
          if (aInteractivePriority !== undefined && bInteractivePriority === undefined) return -1
          if (bInteractivePriority !== undefined && aInteractivePriority === undefined) return 1
          // Both have interactivePriority: higher value wins
          if (aInteractivePriority !== bInteractivePriority) {
            return (bInteractivePriority ?? 0) - (aInteractivePriority ?? 0)
          }
        }

        const aState = getRootState(a.object)
        const bState = getRootState(b.object)
        // Default priority is 1 (from createPointerEvents), but may be undefined for some objects
        const aPriority = aState?.events?.priority ?? 1
        const bPriority = bState?.events?.priority ?? 1
        // Sort by priority descending (higher first), then by distance ascending (closer first)
        return bPriority - aPriority || a.distance - b.distance
      })
      // Filter out duplicates
      .filter((item) => {
        const id = makeId(item as Intersection)
        if (duplicates.has(id)) return false
        duplicates.add(id)
        return true
      })

    // https://github.com/mrdoob/three.js/issues/16031
    // Allow custom userland intersect sort order, this likely only makes sense on the root filter
    if (state.events.filter) hits = state.events.filter(hits, state)

    // Bubble up the events, find the event source (eventObject)
    for (const hit of hits) {
      let eventObject: THREE.Object3D | null = hit.object
      // Bubble event up
      while (eventObject) {
        if ((eventObject as Instance<THREE.Object3D>['object']).__r3f?.eventCount) {
          intersections.push({ ...hit, eventObject })
        }
        eventObject = eventObject.parent
      }
    }

    // If the interaction is captured, make all capturing targets part of the intersect.
    // Skip targets a fresh hit already reaches, or they would also receive the stale captured intersection.
    if ('pointerId' in event) {
      const pointerId = event.pointerId
      const pointerState = state.internal.pointerMap.get(pointerId)
      if (pointerState?.captured.size) {
        for (const { intersection } of pointerState.captured.values()) {
          if (duplicates.has(makeId(intersection))) continue
          if (intersections.some((hit) => hit.eventObject === intersection.eventObject)) continue
          intersections.push(intersection)
        }
      }
    }
    return intersections
  }

  /**  Handles intersections by forwarding them to handlers */
  function handleIntersects(
    intersections: Intersection[],
    event: DomEvent,
    delta: number,
    callback: (event: ThreeEvent<DomEvent>) => void,
  ) {
    // If anything has been found, forward it to the event listeners
    if (intersections.length) {
      const localState = { stopped: false }
      for (const hit of intersections) {
        const state = getRootState(hit.object)

        if (state) {
          const { raycaster, pointer, camera, internal } = state
          const unprojectedPoint = new (getThree().Vector3)(pointer.x, pointer.y, 0).unproject(camera)

          const hasPointerCapture = (id: number) => {
            const pointerState = internal.pointerMap.get(id)
            return pointerState?.captured.has(hit.eventObject) ?? false
          }

          const setPointerCapture = (id: number) => {
            const captureData = { intersection: hit, target: event.target as Element }
            const pointerState = getPointerState(internal, id)
            pointerState.captured.set(hit.eventObject, captureData)
            ;(event.target as Element).setPointerCapture(id)
          }

          const releasePointerCapture = (id: number) => {
            releaseInternalPointerCapture(internal, hit.eventObject, id)
          }

          // Add native event props
          const extractEventProps: any = {}
          // This iterates over the event's properties including the inherited ones. Native PointerEvents have most of their props as getters which are inherited, but polyfilled PointerEvents have them all as their own properties (i.e. not inherited). We can't use Object.keys() or Object.entries() as they only return "own" properties; nor Object.getPrototypeOf(event) as that *doesn't* return "own" properties, only inherited ones.
          for (const prop in event) {
            const property = event[prop as keyof DomEvent]
            // Only copy over atomics, leave functions alone as these should be
            // called as event.nativeEvent.fn()
            if (typeof property !== 'function') extractEventProps[prop] = property
          }

          // Extract pointerId from the event, handling both pointer events and fallback cases
          const eventPointerId = 'pointerId' in event ? event.pointerId : undefined

          const raycastEvent: ThreeEvent<DomEvent> = {
            ...hit,
            ...extractEventProps,
            pointer,
            intersections,
            stopped: localState.stopped,
            delta,
            unprojectedPoint,
            ray: raycaster.ray,
            camera: camera,
            pointerId: eventPointerId,
            // Hijack stopPropagation, which just sets a flag
            stopPropagation() {
              // https://github.com/pmndrs/react-three-fiber/issues/596
              // Events are not allowed to stop propagation if the pointer has been captured
              const pointerState = eventPointerId !== undefined ? internal.pointerMap.get(eventPointerId) : undefined

              // We only authorize stopPropagation...
              if (
                // ...if this pointer hasn't been captured
                !pointerState?.captured.size ||
                // ... or if the hit object is capturing the pointer
                pointerState.captured.has(hit.eventObject)
              ) {
                raycastEvent.stopped = localState.stopped = true
                // Propagation is stopped, remove all other hover records
                // An event handler is only allowed to flush other handlers if it is hovered itself
                if (
                  pointerState?.hovered.size &&
                  Array.from(pointerState.hovered.values()).find((i) => i.eventObject === hit.eventObject)
                ) {
                  // Objects cannot flush out higher up objects that have already caught the event
                  const higher = intersections.slice(0, intersections.indexOf(hit))
                  cancelPointer([...higher, hit], eventPointerId)
                }
              }
            },
            // there should be a distinction between target and currentTarget
            target: { hasPointerCapture, setPointerCapture, releasePointerCapture },
            currentTarget: { hasPointerCapture, setPointerCapture, releasePointerCapture },
            nativeEvent: event,
          }

          // Call subscribers
          callback(raycastEvent)
          // Event bubbling may be interrupted by stopPropagation
          if (localState.stopped === true) break
        }
      }
    }
    return intersections
  }

  function cancelPointer(intersections: Intersection[], pointerId?: number) {
    const { internal } = store.getState()
    const pid = pointerId ?? DEFAULT_POINTER_ID

    // Get pointer state
    const pointerState = internal.pointerMap.get(pid)
    if (!pointerState) return

    // Process hovered objects for this pointer
    for (const [hoveredId, hoveredObj] of pointerState.hovered) {
      // When no objects were hit or the hovered object wasn't found underneath the cursor
      // we call onPointerOut and delete the object from the hovered-elements map
      if (
        !intersections.length ||
        !intersections.find(
          (hit) =>
            hit.object === hoveredObj.object &&
            hit.index === hoveredObj.index &&
            hit.instanceId === hoveredObj.instanceId,
        )
      ) {
        const eventObject = hoveredObj.eventObject
        const instance = (eventObject as Instance<THREE.Object3D>['object']).__r3f
        pointerState.hovered.delete(hoveredId)
        if (instance?.eventCount) {
          const handlers = instance.handlers
          // Clear out intersects, they are outdated by now
          const data = { ...hoveredObj, intersections }
          handlers.onPointerOut?.(data as ThreeEvent<PointerEvent>)
          handlers.onPointerLeave?.(data as ThreeEvent<PointerEvent>)
          handlers.onDragOverLeave?.(data as ThreeEvent<DragEvent>)
        }
      }
    }
  }

  function pointerMissed(event: MouseEvent, objects: THREE.Object3D[]) {
    for (let i = 0; i < objects.length; i++) {
      const instance = (objects[i] as Instance<THREE.Object3D>['object']).__r3f
      instance?.handlers.onPointerMissed?.(event)
    }
  }

  function dragOverMissed(event: DragEvent, objects: THREE.Object3D[]) {
    for (let i = 0; i < objects.length; i++) {
      const instance = (objects[i] as Instance<THREE.Object3D>['object']).__r3f
      instance?.handlers.onDragOverMissed?.(event)
    }
  }

  function dropMissed(event: DragEvent, objects: THREE.Object3D[]) {
    for (let i = 0; i < objects.length; i++) {
      const instance = (objects[i] as Instance<THREE.Object3D>['object']).__r3f
      instance?.handlers.onDropMissed?.(event)
    }
  }

  /**
   * Pointers that went up, by id, with their `pointerType`. A touch gets a new `pointerId` for every
   * contact, so an entry kept in `pointerMap` after its pointer went up would stay for the life of
   * the root. It cannot go on `pointerup` itself: the `click`, `contextmenu` and `dblclick` that
   * follow the release still read that press (its `initialClick` and `initialHits`). Once another
   * pointer goes down, those events have fired, so the entries are dropped then.
   */
  const releasedPointers = new Map<number, string>()

  /** Drops the state of pointers that went up before `pointerId` went down */
  function forgetReleasedPointers(pointerId: number) {
    const { internal } = store.getState()
    releasedPointers.delete(pointerId)
    for (const [id, pointerType] of releasedPointers) {
      // A mouse or pen keeps its id and may still hover: its state stays until it leaves or is pressed
      // again. A touch that went up is gone, so its hovers end here
      if (pointerType !== 'touch' && internal.pointerMap.get(id)?.hovered.size) continue
      cleanupPointer(id)
    }
  }

  /** Clean up pointer state (called on pointercancel, and for released pointers on a later pointerdown) */
  function cleanupPointer(pointerId: number) {
    const { internal } = store.getState()
    releasedPointers.delete(pointerId)
    const pointerState = internal.pointerMap.get(pointerId)
    if (pointerState) {
      // Fire pointer out for all hovered objects
      for (const [, hoveredObj] of pointerState.hovered) {
        const eventObject = hoveredObj.eventObject
        const instance = (eventObject as Instance<THREE.Object3D>['object']).__r3f
        if (instance?.eventCount) {
          const handlers = instance.handlers
          const data = { ...hoveredObj, intersections: [] as Intersection[] }
          handlers.onPointerOut?.(data as unknown as ThreeEvent<PointerEvent>)
          handlers.onPointerLeave?.(data as unknown as ThreeEvent<PointerEvent>)
        }
      }
      // Remove pointer state
      internal.pointerMap.delete(pointerId)
    }
    // Clean from dirty set
    internal.pointerDirty.delete(pointerId)
  }

  /** Process a deferred pointer event (raycasting) */
  function processDeferredPointer(event: DomEvent, pointerId: number) {
    const state = store.getState()
    const { internal } = state

    // Early exit if events are disabled
    if (!state.events.enabled) return

    const filter = filterPointerEvents

    const hits = intersect(event, filter)

    // Take care of unhover
    cancelPointer(hits, pointerId)

    function onIntersect(data: ThreeEvent<DomEvent>) {
      const eventObject = data.eventObject
      const instance = (eventObject as Instance<THREE.Object3D>['object']).__r3f

      if (!instance?.eventCount) return
      const handlers = instance.handlers

      // Move event - handle hover state
      if (handlers.onPointerOver || handlers.onPointerEnter || handlers.onPointerOut || handlers.onPointerLeave) {
        const id = makeId(data)
        const pointerState = getPointerState(internal, pointerId)
        const hoveredItem = pointerState.hovered.get(id)
        if (!hoveredItem) {
          pointerState.hovered.set(id, data)
          handlers.onPointerOver?.(data as ThreeEvent<PointerEvent>)
          handlers.onPointerEnter?.(data as ThreeEvent<PointerEvent>)
        } else if (hoveredItem.stopped) {
          data.stopPropagation()
        }
      }
      handlers.onPointerMove?.(data as ThreeEvent<PointerEvent>)
    }

    handleIntersects(hits, event, 0, onIntersect)
  }

  function handlePointer(name: string) {
    // Deal with cancelation
    switch (name) {
      case 'onPointerLeave':
      case 'onDragLeave':
        return (event: DomEvent) => {
          const { internal } = store.getState()
          const pointerId = getPointerId(event)
          // A move still waiting for the frame would hover again where the pointer left
          internal.pointerDirty.delete(pointerId)
          cancelPointer([], pointerId)
        }
      case 'onPointerCancel':
        return (event: DomEvent) => {
          const pointerId = getPointerId(event)
          cleanupPointer(pointerId)
        }
      case 'onLostPointerCapture':
        return (event: DomEvent) => {
          const { internal } = store.getState()
          const pointerId = getPointerId(event)
          const pointerState = internal.pointerMap.get(pointerId)
          if (pointerState?.captured.size) {
            // Call on the next frame because onLostPointerCapture fires before onPointerUp
            requestAnimationFrame(() => {
              const pointerState = internal.pointerMap.get(pointerId)
              if (pointerState?.captured.size) {
                pointerState.captured.clear()
              }
              cancelPointer([], pointerId)
            })
          }
        }
    }

    // Any other pointer goes here ...
    return function handleEvent(event: DomEvent) {
      const state = store.getState()
      const { onPointerMissed, onDragOverMissed, onDropMissed, internal, events } = state

      // Store last event for events.update()
      internal.lastEvent.current = event

      // Early exit if events are disabled - prevents raycasting and intersection checks
      if (!events.enabled) return

      // Get event type flags
      const isPointerMove = name === 'onPointerMove'
      const isDragOver = name === 'onDragOver'
      const isDrop = name === 'onDrop'
      const isClickEvent = name === 'onClick' || name === 'onContextMenu' || name === 'onDoubleClick'
      const isPointerDown = name === 'onPointerDown'
      const isPointerUp = name === 'onPointerUp'
      const isWheel = name === 'onWheel'

      // A MouseEvent `dblclick` (or older `click` / `contextmenu`) has no `pointerId`: use the last pointer (#4053)
      const pointerId = isClickEvent && !('pointerId' in event) ? lastPointerId : getPointerId(event)
      // `dblclick` follows the `click`, which names its pointer, rather than the last `pointerdown`
      if (isPointerDown || (isClickEvent && 'pointerId' in event)) lastPointerId = pointerId

      // Frame-timed raycasting: defer pointer move if enabled and frameloop is 'always'
      // When frameloop is 'demand' or 'never', we must process immediately since the loop may not run
      const canDeferRaycasts = events.frameTimedRaycasts && state.frameloop === 'always'

      if (isPointerMove && canDeferRaycasts) {
        // Update pointer position immediately for responsive feel
        events.compute?.(event, state)
        // Mark pointer as dirty - will be processed at frame start
        internal.pointerDirty.set(pointerId, event)
        return
      }

      // For wheel events, check alwaysFireOnScroll setting
      if (isWheel && canDeferRaycasts && !events.alwaysFireOnScroll) {
        events.compute?.(event, state)
        internal.pointerDirty.set(pointerId, event)
        return
      }

      // For click events, flush any pending move raycasts first for accuracy
      if ((isClickEvent || isPointerDown || isPointerUp) && internal.pointerDirty.has(pointerId)) {
        const deferredEvent = internal.pointerDirty.get(pointerId)!
        internal.pointerDirty.delete(pointerId)
        processDeferredPointer(deferredEvent, pointerId)
      }

      // Filter interaction objects for pointer move and drag events
      const filter = isPointerMove || isDragOver || isDrop ? filterPointerEvents : undefined

      const hits = intersect(event, filter)
      const delta = isClickEvent ? calculateDistance(event, pointerId) : 0

      // Save initial coordinates on pointer-down
      if (isPointerDown) {
        forgetReleasedPointers(pointerId)
        const pointerState = getPointerState(internal, pointerId)
        pointerState.initialClick = [event.offsetX, event.offsetY]
        pointerState.initialHits = hits.map((hit) => hit.eventObject)
      }

      // Get initialHits from pointerMap
      const pointerState = internal.pointerMap.get(pointerId)
      const initialHits = pointerState?.initialHits ?? []

      // If a click yields no results, pass it back to the user as a miss
      if (isClickEvent && !hits.length) {
        if (delta <= 2) {
          pointerMissed(event, internal.interaction)
          if (onPointerMissed) onPointerMissed(event)
        }
      }

      // If a dragover yields no results, fire the missed callback
      if (isDragOver && !hits.length) {
        dragOverMissed(event as DragEvent, internal.interaction)
        if (onDragOverMissed) onDragOverMissed(event as DragEvent)
      }

      // If a drop yields no results, fire the missed callback
      if (isDrop && !hits.length) {
        dropMissed(event as DragEvent, internal.interaction)
        if (onDropMissed) onDropMissed(event as DragEvent)
      }

      // Take care of unhover
      if (isPointerMove || isDragOver) {
        cancelPointer(hits, pointerId)
      }

      function onIntersect(data: ThreeEvent<DomEvent>) {
        const eventObject = data.eventObject
        const instance = (eventObject as Instance<THREE.Object3D>['object']).__r3f

        // Check presence of handlers
        if (!instance?.eventCount) return
        const handlers = instance.handlers

        if (isPointerMove) {
          // Move event ...
          if (handlers.onPointerOver || handlers.onPointerEnter || handlers.onPointerOut || handlers.onPointerLeave) {
            const id = makeId(data)
            const pointerState = getPointerState(internal, pointerId)
            const hoveredItem = pointerState.hovered.get(id)
            if (!hoveredItem) {
              pointerState.hovered.set(id, data)
              handlers.onPointerOver?.(data as ThreeEvent<PointerEvent>)
              handlers.onPointerEnter?.(data as ThreeEvent<PointerEvent>)
            } else if (hoveredItem.stopped) {
              data.stopPropagation()
            }
          }
          handlers.onPointerMove?.(data as ThreeEvent<PointerEvent>)
        } else if (isDragOver) {
          // Handle dragover enter/leave state tracking
          const id = makeId(data)
          const pointerState = getPointerState(internal, pointerId)
          const hoveredItem = pointerState.hovered.get(id)
          if (!hoveredItem) {
            pointerState.hovered.set(id, data)
            handlers.onDragOverEnter?.(data as ThreeEvent<DragEvent>)
          } else if (hoveredItem.stopped) {
            data.stopPropagation()
          }
          handlers.onDragOver?.(data as ThreeEvent<DragEvent>)
        } else if (isDrop) {
          handlers.onDrop?.(data as ThreeEvent<DragEvent>)
        } else {
          // All other events ...
          const handler = handlers[name as keyof EventHandlers] as (event: ThreeEvent<PointerEvent>) => void
          if (handler) {
            if (!isClickEvent || initialHits.includes(eventObject)) {
              pointerMissed(
                event,
                internal.interaction.filter((object) => !initialHits.includes(object)),
              )
              handler(data as ThreeEvent<PointerEvent>)
            }
          } else {
            if (isClickEvent && initialHits.includes(eventObject)) {
              pointerMissed(
                event,
                internal.interaction.filter((object) => !initialHits.includes(object)),
              )
            }
          }
        }
      }

      handleIntersects(hits, event, delta, onIntersect)

      // Note: Don't clear initialHits/initialClick on pointerUp!
      // The click event fires AFTER pointerUp and needs access to them.
      // They get overwritten on the pointer's next pointerDown, and dropped on another pointer's.
      if (isPointerUp) releasedPointers.set(pointerId, (event as PointerEvent).pointerType ?? '')
    }
  }

  /** Flush all pending pointer raycasts (called at frame start) */
  function flushDeferredPointers() {
    const { internal, events } = store.getState()
    if (!events.frameTimedRaycasts) return

    for (const [pointerId, event] of internal.pointerDirty) {
      processDeferredPointer(event, pointerId)
    }
    internal.pointerDirty.clear()
  }

  return { handlePointer, flushDeferredPointers, processDeferredPointer }
}

//* Migrated from web only folder to core

const DOM_EVENTS = {
  onClick: ['click', false],
  onContextMenu: ['contextmenu', false],
  onDoubleClick: ['dblclick', false],
  onDragEnter: ['dragenter', false],
  onDragLeave: ['dragleave', false],
  onDragOver: ['dragover', false],
  onDrop: ['drop', false],
  onWheel: ['wheel', true],
  onPointerDown: ['pointerdown', true],
  onPointerUp: ['pointerup', true],
  onPointerLeave: ['pointerleave', true],
  onPointerMove: ['pointermove', true],
  onPointerCancel: ['pointercancel', true],
  onLostPointerCapture: ['lostpointercapture', true],
} as const

/** Default R3F event manager for web */
export function createPointerEvents(store: RootStore): EventManager<Element> {
  const { handlePointer, flushDeferredPointers, processDeferredPointer } = createEvents(store)

  // Counter for XR pointer IDs
  let nextXRPointerId = XR_POINTER_ID_START
  // Store XR pointer configs
  const xrPointers = new Map<number, XRPointerConfig>()

  //* EventManager object ==============================
  // For portals and others we do it as a SPREADABLE object instead of a class.
  return {
    priority: 1,
    enabled: true,
    frameTimedRaycasts: true,
    alwaysFireOnScroll: true,
    updateOnFrame: false,

    compute(event: DomEvent, state: RootState) {
      // https://github.com/pmndrs/react-three-fiber/pull/782
      // Events trigger outside of canvas when moved, use offsetX/Y by default and allow overrides
      state.pointer.set((event.offsetX / state.size.width) * 2 - 1, -(event.offsetY / state.size.height) * 2 + 1)
      state.raycaster.setFromCamera(state.pointer, state.camera)
    },

    connected: undefined,
    handlers: Object.keys(DOM_EVENTS).reduce(
      (acc, key) => ({ ...acc, [key]: handlePointer(key) }),
      {},
    ) as unknown as Events,

    update: (pointerId?: number) => {
      const { events, internal } = store.getState()
      if (!events.handlers) return

      if (pointerId !== undefined) {
        // Re-raycast specific pointer
        const event = internal.pointerDirty.get(pointerId)
        if (event) {
          internal.pointerDirty.delete(pointerId)
          processDeferredPointer(event, pointerId)
        } else if (internal.lastEvent?.current) {
          // Use last event if no pending event for this pointer
          processDeferredPointer(internal.lastEvent.current, pointerId)
        }
      } else {
        // Flush all dirty pointers, then re-raycast with last event
        flushDeferredPointers()
        // If updateOnFrame is enabled or called manually, also fire with lastEvent
        if (internal.lastEvent?.current) {
          events.handlers.onPointerMove(internal.lastEvent.current)
        }
      }
    },

    flush: () => {
      const { events, internal } = store.getState()
      // Flush deferred pointer raycasts
      flushDeferredPointers()
      // If updateOnFrame is enabled, also re-raycast with last event for moving objects
      if (events.updateOnFrame && internal.lastEvent?.current && events.handlers) {
        events.handlers.onPointerMove(internal.lastEvent.current)
      }
    },

    connect: (target: Element) => {
      if (!target) return
      const { set, events } = store.getState()
      events.disconnect?.()
      set((state) => ({ events: { ...state.events, connected: target } }))
      if (events.handlers) {
        for (const name in events.handlers) {
          const event = events.handlers[name as keyof typeof events.handlers]
          const [eventName, passive] = DOM_EVENTS[name as keyof typeof DOM_EVENTS]
          target.addEventListener(eventName, event, { passive })
        }
      }
    },

    disconnect: () => {
      const { set, events } = store.getState()
      if (events.connected) {
        if (events.handlers) {
          for (const name in events.handlers) {
            const event = events.handlers[name as keyof typeof events.handlers]
            const [eventName] = DOM_EVENTS[name as keyof typeof DOM_EVENTS]
            events.connected.removeEventListener(eventName, event)
          }
        }
        set((state) => ({ events: { ...state.events, connected: undefined } }))
      }
    },

    // PREVIEW (A8): the XR pointer registration API may change before stable.
    registerPointer: (config: XRPointerConfig) => {
      const pointerId = nextXRPointerId++
      xrPointers.set(pointerId, config)
      // Initialize pointer state
      const { internal } = store.getState()
      getPointerState(internal, pointerId)
      return pointerId
    },

    unregisterPointer: (pointerId: number) => {
      xrPointers.delete(pointerId)
      // Clean up pointer state
      const { internal } = store.getState()
      const pointerState = internal.pointerMap.get(pointerId)
      if (pointerState) {
        // Fire pointer out for all hovered objects
        for (const [, hoveredObj] of pointerState.hovered) {
          const eventObject = hoveredObj.eventObject
          const instance = (eventObject as Instance<THREE.Object3D>['object']).__r3f
          if (instance?.eventCount) {
            const handlers = instance.handlers
            const data = { ...hoveredObj, intersections: [] as Intersection[] }
            handlers.onPointerOut?.(data as unknown as ThreeEvent<PointerEvent>)
            handlers.onPointerLeave?.(data as unknown as ThreeEvent<PointerEvent>)
          }
        }
        internal.pointerMap.delete(pointerId)
      }
      internal.pointerDirty.delete(pointerId)
    },
  }
}
