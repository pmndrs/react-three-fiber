import type { Scene } from 'three'
import packageData from '../../package.json'

import * as React from 'react'
import Reconciler from '../../react-reconciler/index.js'
import {
  ContinuousEventPriority,
  DiscreteEventPriority,
  DefaultEventPriority,
  IdleEventPriority,
} from '../../react-reconciler/constants.js'
import {
  unstable_IdlePriority as idlePriority,
  unstable_ImmediatePriority as immediatePriority,
  unstable_UserBlockingPriority as userBlockingPriority,
  unstable_NormalPriority as normalPriority,
  unstable_LowPriority as lowPriority,
  unstable_getCurrentPriorityLevel as getCurrentPriorityLevel,
  unstable_scheduleCallback as scheduleCallback,
} from 'scheduler'
import {
  diffProps,
  applyProps,
  invalidateInstance,
  attach,
  detach,
  prepare,
  isObject3D,
  findInitialRoot,
  getInstanceProps,
  isFromRef,
  FROM_REF,
} from './utils'
import { assertNodeMaterialSupported, warnGLSLMaterialUnsupported } from './utils/nodeMaterial'
import {
  acquireMaterial,
  isMaterialReference,
  isReusableMaterial,
  releaseMaterial,
  validateMaterialUpdate,
} from './utils/reuseMaterial'
import { removeInteractivity, swapInteractivity } from './events'
import { invalidateVisibilityBounds } from './visibility'

//* Type Imports ==============================
import type { RootStore, Instance, HostConfig } from '#types'
import { extend, toPascalCase, resolveConstructor } from './extend'

export { extend }

type Fiber = Omit<Reconciler.Fiber, 'alternate'> & { refCleanup: null | (() => void); alternate: Fiber | null }

function createReconciler<
  Type,
  Props,
  Container,
  InstanceType,
  TextInstance,
  SuspenseInstance,
  HydratableInstance,
  FormInstance,
  PublicInstance,
  HostContext,
  ChildSet,
  TimeoutHandle,
  NoTimeout,
  TransitionStatus,
>(
  config: Reconciler.HostConfig<
    Type,
    Props,
    Container,
    InstanceType,
    TextInstance,
    SuspenseInstance,
    HydratableInstance,
    FormInstance,
    PublicInstance,
    HostContext,
    ChildSet,
    TimeoutHandle,
    NoTimeout,
    TransitionStatus
  >,
): Reconciler.Reconciler<Container, InstanceType, TextInstance, SuspenseInstance, FormInstance, PublicInstance> {
  const reconciler = Reconciler(config as any)

  // @ts-ignore DefinitelyTyped is not up to date
  reconciler.injectIntoDevTools()

  return reconciler as any
}

const NoEventPriority = 0

const PREFIX_REGEX = /^three(?=[A-Z])/

function validateInstance(type: string, props: HostConfig['props'], root: RootStore): void {
  // Explicit extend() registrations first, then the three namespace of this root's renderer
  const name = toPascalCase(type)
  const target = resolveConstructor(name, root)

  // Validate element target
  if (type !== 'primitive' && !target) {
    // WebGL roots have no node materials; point at the renderer that does
    if (name.endsWith('NodeMaterial')) {
      assertNodeMaterialSupported(root.getState(), { isNodeMaterial: true, type: name })
    }
    throw new Error(
      `R3F: ${name} is not part of the THREE namespace! Did you forget to extend? See: https://docs.pmnd.rs/react-three-fiber/api/objects#using-3rd-party-objects-declaratively`,
    )
  }

  // Validate primitives
  if (type === 'primitive' && !props.object) throw new Error(`R3F: Primitives without 'object' are invalid!`)

  // Node material instances: <primitive object={m} /> or <mesh material={m} />
  assertNodeMaterialSupported(root.getState(), props.object)
  assertNodeMaterialSupported(root.getState(), props.material)

  // Throw if an object or literal was passed for args
  if (props.args !== undefined && !Array.isArray(props.args)) throw new Error('R3F: The args prop must be an array!')
}

function createInstance(type: string, props: HostConfig['props'], root: RootStore): HostConfig['instance'] {
  // Remove three* prefix from elements if native element not present
  type = resolveConstructor(toPascalCase(type), root) ? type : type.replace(PREFIX_REGEX, '')

  validateInstance(type, props, root)

  // Regenerate the R3F instance for primitives to simulate a new object
  if (type === 'primitive' && props.object?.__r3f) delete props.object.__r3f

  return prepare(props.object, root, type, props)
}

function hideInstance(instance: HostConfig['instance']): void {
  if (!instance.isHidden) {
    if (instance.props.attach && instance.parent?.object) {
      detach(instance.parent, instance)
    } else if (isObject3D(instance.object)) {
      instance.previousVisible = instance.object.visible
      instance.object.visible = false
    }

    instance.isHidden = true
    invalidateInstance(instance)
  }
}

function unhideInstance(instance: HostConfig['instance']): void {
  if (instance.isHidden) {
    if (instance.props.attach && instance.parent?.object) {
      attach(instance.parent, instance)
    } else if (isObject3D(instance.object)) {
      instance.object.visible = instance.previousVisible ?? true
    }

    instance.previousVisible = undefined
    instance.isHidden = false
    invalidateInstance(instance)
  }
}

// https://github.com/facebook/react/issues/20271
// This will make sure events and attach are only handled once when trees are complete
function handleContainerEffects(parent: Instance, child: Instance, beforeChild?: Instance) {
  // Bail if tree isn't mounted or parent is not a container.
  // This ensures that the tree is finalized and React won't discard results to Suspense
  const state = child.root.getState()
  if (!parent.parent && parent.object !== state.scene) return

  // Create & link object on first run
  if (!child.object) {
    // Validated by createInstance, so the constructor is known to resolve
    const target = resolveConstructor(toPascalCase(child.type), child.root)!

    // Create object
    if (child.props.reuse === true) {
      acquireMaterial(child, target)
    } else {
      child.object = child.props.object ?? new target(...(child.props.args ?? []))
      child.object.__r3f = child
    }
  }

  // A GLSL material, as an element or a primitive; the `material` prop is checked in applyProps
  warnGLSLMaterialUnsupported(state, child.object)

  // Set initial props
  if (!isMaterialReference(child)) applyProps(child.object, child.props)

  // Append instance
  if (child.props.attach) {
    attach(parent, child)
  } else if (isObject3D(child.object) && isObject3D(parent.object)) {
    const childIndex = parent.object.children.indexOf(beforeChild?.object)
    if (beforeChild && childIndex !== -1) {
      // If the child is already in the parent's children array, move it to the new position
      // Otherwise, just insert it at the target position
      const existingIndex = parent.object.children.indexOf(child.object)
      if (existingIndex !== -1) {
        parent.object.children.splice(existingIndex, 1)
        const adjustedIndex = existingIndex < childIndex ? childIndex - 1 : childIndex
        parent.object.children.splice(adjustedIndex, 0, child.object)
      } else {
        child.object.parent = parent.object
        parent.object.children.splice(childIndex, 0, child.object)
        child.object.dispatchEvent({ type: 'added' })
        parent.object.dispatchEvent({ type: 'childadded', child: child.object })
      }
    } else {
      parent.object.add(child.object)
    }
  }

  // What the parent contains changed: tracked groups above it measure their bounds again
  invalidateVisibilityBounds(parent.object)

  // Link subtree
  for (const childInstance of child.children) handleContainerEffects(child, childInstance)

  // Tree was updated, request a frame
  invalidateInstance(child)
}

function appendChild(parent: HostConfig['instance'], child: HostConfig['instance'] | HostConfig['textInstance']) {
  if (!child) return
  if (isReusableMaterial(parent)) throw new Error('R3F: Reusable materials cannot have children.')

  // Remove existing child if it exists (re-order to last)
  // This emulates DOM appendChild behavior: https://developer.mozilla.org/en-US/docs/Web/API/Node/appendChild
  if (child.parent === parent) {
    const existingIndex = parent.children.indexOf(child)
    if (existingIndex !== -1) parent.children.splice(existingIndex, 1)
  }

  // Link instances
  child.parent = parent

  // Append child
  parent.children.push(child)

  // Attach tree once complete
  handleContainerEffects(parent, child)
}

function insertBefore(
  parent: HostConfig['instance'],
  child: HostConfig['instance'] | HostConfig['textInstance'],
  beforeChild: HostConfig['instance'] | HostConfig['textInstance'],
) {
  if (!child || !beforeChild) return
  if (isReusableMaterial(parent)) throw new Error('R3F: Reusable materials cannot have children.')

  // Remove existing child if it exists (re-order)
  // This mirrors the logic in handleContainerEffects for object.children
  if (child.parent === parent) {
    const existingIndex = parent.children.indexOf(child)
    if (existingIndex !== -1) parent.children.splice(existingIndex, 1)
  }

  // Link instances
  child.parent = parent

  // Insert at target position (or append if beforeChild not found)
  const beforeChildIndex = parent.children.indexOf(beforeChild)
  if (beforeChildIndex !== -1) parent.children.splice(beforeChildIndex, 0, child)
  else parent.children.push(child)

  // Attach tree once complete
  handleContainerEffects(parent, child, beforeChild)
}

function disposeOnIdle(object: any) {
  if (typeof object.dispose === 'function') {
    const handleDispose = () => {
      try {
        object.dispose()
      } catch {
        // no-op
      }
    }

    // In a testing environment, cleanup immediately
    if (typeof IS_REACT_ACT_ENVIRONMENT !== 'undefined') handleDispose()
    // Otherwise, using a real GPU so schedule cleanup to prevent stalls
    else scheduleCallback(idlePriority, handleDispose)
  }
}

function removeChild(
  parent: HostConfig['instance'],
  child: HostConfig['instance'] | HostConfig['textInstance'],
  dispose?: boolean,
) {
  if (!child) return

  // Unlinking clears the parent, so note whether the child was in the tree to begin with
  const wasLinked = !!child.parent

  // Unlink instances
  child.parent = null
  const childIndex = parent.children.indexOf(child)
  if (childIndex !== -1) parent.children.splice(childIndex, 1)

  // Eagerly tear down tree
  if (child.object && parent.object && child.props.attach) {
    detach(parent, child)
  } else if (isObject3D(child.object) && isObject3D(parent.object)) {
    parent.object.remove(child.object)
    removeInteractivity(findInitialRoot(child), child.object)
  }
  if (parent.object) invalidateVisibilityBounds(parent.object)

  // Allow objects to bail out of unmount disposal with dispose={null}
  const shouldDispose = child.props.dispose !== null && dispose !== false

  // Recursively remove instance children
  for (let i = child.children.length - 1; i >= 0; i--) {
    const node = child.children[i]
    removeChild(child, node, shouldDispose)
  }
  child.children.length = 0

  // Construction can fail before the host object has been created.
  if (!child.object) return

  // Unlink instance object
  const wasSharedMaterial = releaseMaterial(child, shouldDispose, disposeOnIdle)
  if (!wasSharedMaterial) delete child.object.__r3f

  // Dispose object whenever the reconciler feels like it.
  // Never dispose of primitives because their state may be kept outside of React!
  // In order for an object to be able to dispose it
  //   - has a dispose method
  //   - cannot be a <primitive object={...} />
  //   - cannot be a THREE.Scene, because three has broken its own API
  if (!wasSharedMaterial && shouldDispose && child.type !== 'primitive' && child.object.type !== 'Scene') {
    disposeOnIdle(child.object)
  }

  // Tree was updated, request a frame for top-level instance (invalidateInstance would skip it, since
  // unlinking cleared its parent). Ask the initial root, not a portal layer, whose copy of `internal`
  // does not follow `active`: once the root unmounts it has left the scheduler and nothing is drawn
  if (dispose === undefined && wasLinked) {
    const state = findInitialRoot(child).getState()
    if (state.internal.active && state.internal.frames === 0) state.invalidate()
  }
}

function setFiberRef(fiber: Fiber, publicInstance: HostConfig['publicInstance']): void {
  for (const _fiber of [fiber, fiber.alternate]) {
    if (_fiber !== null) {
      if (typeof _fiber.ref === 'function') {
        _fiber.refCleanup?.()
        const cleanup = _fiber.ref(publicInstance)
        if (typeof cleanup === 'function') _fiber.refCleanup = cleanup
      } else if (_fiber.ref) {
        _fiber.ref.current = publicInstance
      }
    }
  }
}

const reconstructed: [oldInstance: HostConfig['instance'], props: HostConfig['props'], fiber: Fiber][] = []

function flushReconstructedInstances(): void {
  if (reconstructed.length === 0) return

  try {
    swapReconstructedInstances()
  } finally {
    reconstructed.length = 0
  }
}

function swapReconstructedInstances(): void {
  // Detach instance
  for (const [instance] of reconstructed) {
    const parent = instance.parent
    if (parent) {
      if (instance.props.attach) {
        detach(parent, instance)
      } else if (isObject3D(instance.object) && isObject3D(parent.object)) {
        parent.object.remove(instance.object)
      }

      for (const child of instance.children) {
        if (child.props.attach) {
          detach(instance, child)
        } else if (isObject3D(child.object) && isObject3D(instance.object)) {
          instance.object.remove(child.object)
        }
      }
    }

    // If the old instance is hidden, we need to unhide it.
    // React assumes it can discard instances since they're pure for DOM.
    // This isn't true for us since our lifetimes are impure and longliving.
    // So, we manually check if an instance was hidden and unhide it.
    if (instance.isHidden) unhideInstance(instance)

    // The old object must not survive in the interaction manager as a dead raycast target (#3778).
    // How it leaves depends on whether a replacement is coming: the second loop hands its state to
    // the new object via swapInteractivity, and scrubbing it here would destroy exactly what that
    // transfer needs. Only orphans — instances with no parent, which the second loop skips — are
    // removed outright.
    if (isObject3D(instance.object) && !instance.parent) {
      removeInteractivity(findInitialRoot(instance), instance.object)
    }
    // Dispose of old object if able
    if (!releaseMaterial(instance, true, disposeOnIdle)) {
      if (instance.object.__r3f) delete instance.object.__r3f
      if (instance.type !== 'primitive') disposeOnIdle(instance.object)
    }
  }

  // Siblings that still hold their old, detached object
  const pending = new Set(reconstructed.map(([instance]) => instance))

  // Update instance
  for (const [instance, props, fiber] of reconstructed) {
    pending.delete(instance)
    instance.props = props

    const parent = instance.parent
    if (parent) {
      // Validated by createInstance, so the constructor is known to resolve
      const target = resolveConstructor(toPascalCase(instance.type), instance.root)!

      // Create object
      const prevObject = instance.object
      if (instance.props.reuse === true) {
        acquireMaterial(instance, target)
      } else {
        instance.object = instance.props.object ?? new target(...(instance.props.args ?? []))
        instance.object.__r3f = instance
      }
      setFiberRef(fiber, instance.object)

      // Hand the outgoing object's interaction state to its replacement before anything reads it,
      // so a hover or an in-flight pointer capture survives the swap rather than being torn down
      // and rebuilt (#3744). This also retires the old object as a raycast target, which is the
      // job the first loop skipped for exactly this reason.
      if (isObject3D(prevObject) && isObject3D(instance.object)) {
        swapInteractivity(findInitialRoot(instance), prevObject, instance.object)
      }

      // Clear appliedOnce so once() props can be reapplied to the new object
      delete instance.appliedOnce

      // The instance is reused across reconstruction, so eventCount/handlers still reflect the
      // OLD object. Reset them so applyProps re-derives handlers from the new props and
      // re-registers the NEW object in the interaction manager — otherwise prevHandlers ===
      // eventCount, the registration block is skipped, and pointer events silently stop working
      // after an args change (#3778).
      instance.eventCount = 0
      instance.handlers = {}

      // Set initial props
      if (!isMaterialReference(instance)) applyProps(instance.object, instance.props)

      if (instance.props.attach) {
        attach(parent, instance)
      } else if (isObject3D(instance.object) && isObject3D(parent.object)) {
        parent.object.add(instance.object)

        // Keep the object's place among its siblings: insert it before the next one already in the scene
        const index = parent.children.indexOf(instance)
        let next: Instance | undefined
        if (index !== -1) {
          for (let i = index + 1; i < parent.children.length; i++) {
            const sibling = parent.children[i]
            if (!pending.has(sibling) && !sibling.props.attach && sibling.object?.parent === parent.object) {
              next = sibling
              break
            }
          }
        }
        const children = parent.object.children
        const current = children.indexOf(instance.object)
        if (next && current !== -1) {
          children.splice(current, 1)
          children.splice(children.indexOf(next.object), 0, instance.object)
        }
      }

      for (const child of instance.children) {
        if (child.props.attach) {
          attach(instance, child)
        } else if (isObject3D(child.object) && isObject3D(instance.object)) {
          instance.object.add(child.object)
        }
      }

      invalidateVisibilityBounds(parent.object)

      // Tree was updated, request a frame
      invalidateInstance(instance)
    }
  }
}

// Don't handle text instances, make it no-op
const handleTextInstance = () => {}

const NO_CONTEXT: HostConfig['hostContext'] = {}

let currentUpdatePriority: number = NoEventPriority

// Mirrors react-dom's getEventPriority for parity with events outside of React
// https://github.com/facebook/react/blob/main/packages/react-dom-bindings/src/events/ReactDOMEventListener.js
function getEventPriority(type: string): number {
  switch (type) {
    case 'beforetoggle':
    case 'cancel':
    case 'click':
    case 'close':
    case 'contextmenu':
    case 'copy':
    case 'cut':
    case 'auxclick':
    case 'dblclick':
    case 'dragend':
    case 'dragstart':
    case 'drop':
    case 'focusin':
    case 'focusout':
    case 'input':
    case 'invalid':
    case 'keydown':
    case 'keypress':
    case 'keyup':
    case 'mousedown':
    case 'mouseup':
    case 'paste':
    case 'pause':
    case 'play':
    case 'pointercancel':
    case 'pointerdown':
    case 'pointerup':
    case 'ratechange':
    case 'reset':
    case 'resize':
    case 'seeked':
    case 'submit':
    case 'touchcancel':
    case 'touchend':
    case 'touchstart':
    case 'volumechange':
    case 'change':
    case 'selectionchange':
    case 'compositionstart':
    case 'compositionend':
    case 'compositionupdate':
    case 'beforeinput':
    case 'blur':
    case 'fullscreenchange':
    case 'focus':
    case 'hashchange':
    case 'popstate':
    case 'select':
    case 'selectstart':
      return DiscreteEventPriority
    case 'drag':
    case 'dragenter':
    case 'dragexit':
    case 'dragleave':
    case 'dragover':
    case 'mousemove':
    case 'mouseout':
    case 'mouseover':
    case 'pointermove':
    case 'pointerout':
    case 'pointerover':
    case 'scroll':
    case 'touchmove':
    case 'wheel':
    case 'mouseenter':
    case 'mouseleave':
    case 'pointerenter':
    case 'pointerleave':
      return ContinuousEventPriority
    case 'message': {
      switch (getCurrentPriorityLevel()) {
        case immediatePriority:
          return DiscreteEventPriority
        case userBlockingPriority:
          return ContinuousEventPriority
        case normalPriority:
        case lowPriority:
          return DefaultEventPriority
        case idlePriority:
          return IdleEventPriority
        default:
          return DefaultEventPriority
      }
    }
    default:
      return DefaultEventPriority
  }
}

function scheduleMicrotask(callback: () => void): void {
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(callback)
  } else if (typeof Promise !== 'undefined') {
    Promise.resolve()
      .then(callback)
      .catch((error: unknown) => {
        setTimeout(() => {
          throw error
        })
      })
  } else {
    setTimeout(callback)
  }
}

/**
 * R3F's React reconciler: a mutation-mode host config that turns JSX elements into three.js objects.
 * Each root's {@link RootStore} is its container, and children attach to `internal.container`
 * (a portal's target) or else the root's `scene`.
 *
 * - **Element names** resolve through `extend()` registrations first, then the three namespace of
 *   the root's renderer. A `three` prefix (`<threeLine>`) is stripped when no element by the
 *   prefixed name exists. `<primitive object={...}>` wraps an existing object.
 * - **Construction is deferred** until an instance is attached to a mounted parent, so a tree that
 *   Suspense discards never creates three objects.
 * - **Updates** apply only changed props. Changing `args` (or a primitive's `object`) reconstructs
 *   the object instead; the swap happens in `resetAfterCommit`, before layout effects, so refs
 *   already point to the new object.
 * - **Removal** detaches the object and disposes it (at idle priority, or immediately in an `act`
 *   test environment), unless it is a primitive, a `Scene`, or it or an ancestor has `dispose={null}`.
 * - **Priority**: not the primary renderer, so it runs alongside react-dom, and update priority
 *   follows react-dom's event priorities. View-transition commits are flushed synchronously, since
 *   three has nothing to animate between commits.
 *
 * `createRoot`, `createPortal` and `flushSync` drive it; app code rarely needs it directly.
 */
export const reconciler = /* @__PURE__ */ createReconciler<
  HostConfig['type'],
  HostConfig['props'],
  HostConfig['container'],
  HostConfig['instance'],
  HostConfig['textInstance'],
  HostConfig['suspenseInstance'],
  HostConfig['hydratableInstance'],
  HostConfig['formInstance'],
  HostConfig['publicInstance'],
  HostConfig['hostContext'],
  HostConfig['childSet'],
  HostConfig['timeoutHandle'],
  HostConfig['noTimeout'],
  HostConfig['TransitionStatus']
>({
  isPrimaryRenderer: false,
  warnsIfNotActing: false,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  createInstance,
  removeChild,
  appendChild,
  appendInitialChild: appendChild,
  insertBefore,
  appendChildToContainer(container, child) {
    // Use internal.container for child attachment (supports portal wrapping)
    const target = container.getState().internal.container ?? container.getState().scene
    const instance = (target as unknown as Instance<Scene>['object']).__r3f
    if (!child || !instance) return

    appendChild(instance, child)
  },
  removeChildFromContainer(container, child) {
    // Use internal.container for child attachment (supports portal wrapping)
    const target = container.getState().internal.container ?? container.getState().scene
    const instance = (target as unknown as Instance<Scene>['object']).__r3f
    if (!child || !instance) return

    removeChild(instance, child)
  },
  insertInContainerBefore(container, child, beforeChild) {
    // Use internal.container for child attachment (supports portal wrapping)
    const target = container.getState().internal.container ?? container.getState().scene
    const instance = (target as unknown as Instance<Scene>['object']).__r3f
    if (!child || !beforeChild || !instance) return

    insertBefore(instance, child, beforeChild)
  },
  getRootHostContext: () => NO_CONTEXT,
  getChildHostContext: () => NO_CONTEXT,
  commitUpdate(
    instance: HostConfig['instance'],
    type: HostConfig['type'],
    oldProps: HostConfig['props'],
    newProps: HostConfig['props'],
    fiber: Fiber,
  ) {
    // `type` is the raw JSX tag. createInstance may have stripped a `three` prefix from it
    // (`<threeLine>` → `Line`) and stored the resolved name on the instance; validating the raw
    // tag here would throw "ThreeLine is not part of the THREE namespace" on the first update.
    validateInstance(instance.type, newProps, instance.root)
    validateMaterialUpdate(instance, getInstanceProps(newProps))

    let reconstruct = false

    // Reconstruct primitives if object prop changes
    if (instance.type === 'primitive' && oldProps.object !== newProps.object) {
      reconstruct = true
    } else if (
      (oldProps.reuse === true || newProps.reuse === true) &&
      (oldProps.reuse !== newProps.reuse || oldProps.name !== newProps.name)
    ) {
      reconstruct = true
    }
    // Reconstruct instance if args were added or removed
    else if (newProps.args?.length !== oldProps.args?.length) {
      reconstruct = true
    }
    // Reconstruct instance if args were changed
    else if (newProps.args?.some((value, index) => value !== oldProps.args?.[index])) {
      reconstruct = true
    }

    // Reconstruct when args or <primitive object={...} have changes.
    // Instances are swapped at the end of the mutation phase (resetAfterCommit)
    if (reconstruct) {
      reconstructed.push([instance, getInstanceProps(newProps), fiber])
    } else {
      // Create a diff-set, flag if there are any changes
      const changedProps = diffProps(instance, newProps)

      // Replace the old prop snapshot after computing the diff
      //`attach` is preserved since it cannot be updated dynamically
      const attach = instance.props.attach
      instance.props = getInstanceProps(newProps)
      if (attach !== undefined) instance.props.attach = attach
      else delete instance.props.attach

      if (Object.keys(changedProps).length) applyProps(instance.object, changedProps)
    }
  },
  finalizeInitialChildren: (instance) => {
    // Check if any props contain fromRef markers that need to be resolved after mount
    for (const prop in instance.props) {
      if (isFromRef(instance.props[prop])) return true
    }
    return false
  },
  commitMount(instance) {
    // Apply deferred ref props after all refs are populated
    const resolved: Record<string, any> = {}
    for (const prop in instance.props) {
      const value = instance.props[prop]
      if (isFromRef(value)) {
        const { [FROM_REF]: ref, transform } = value
        if (ref.current != null) resolved[prop] = transform ? transform(ref.current) : ref.current
      }
    }
    if (Object.keys(resolved).length) applyProps(instance.object, resolved)
  },
  getPublicInstance: (instance) => instance?.object!,
  prepareForCommit: () => null,
  preparePortalMount: (container) => {
    // Prepare the container (where children attach) for portal mounting
    const target = container.getState().internal.container ?? container.getState().scene
    return prepare(target, container, '', {})
  },
  // Reconstructed instances are swapped once all mutations are committed,
  // before layout effects run so refs point to the new objects
  resetAfterCommit: flushReconstructedInstances,
  shouldSetTextContent: () => false,
  clearContainer: () => false,
  hideInstance,
  unhideInstance,
  createTextInstance: handleTextInstance,
  hideTextInstance: handleTextInstance,
  unhideTextInstance: handleTextInstance,
  // Mirrors react-dom, which flushes discrete work in microtasks
  supportsMicrotasks: true,
  scheduleMicrotask,
  scheduleTimeout: (typeof setTimeout === 'function' ? setTimeout : undefined) as any,
  cancelTimeout: (typeof clearTimeout === 'function' ? clearTimeout : undefined) as any,
  noTimeout: -1,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur() {},
  afterActiveInstanceBlur() {},
  detachDeletedInstance() {},
  prepareScopeUpdate() {},
  getInstanceFromScope: () => null,
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: () => {},
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  requestPostPaintCallback() {},
  maySuspendCommit: () => false,
  preloadInstance: () => true, // true indicates already loaded
  suspendInstance() {},
  waitForCommitToBeReady: () => null,
  NotPendingTransition: null,
  // The reconciler types use the internal ReactContext with all the hidden properties
  // so we have to cast from the public React.Context type
  HostTransitionContext: /* @__PURE__ */ React.createContext<HostConfig['TransitionStatus']>(
    null,
  ) as unknown as Reconciler.ReactContext<HostConfig['TransitionStatus']>,
  setCurrentUpdatePriority(newPriority: number) {
    currentUpdatePriority = newPriority
  },
  getCurrentUpdatePriority() {
    return currentUpdatePriority
  },
  resolveUpdatePriority() {
    if (currentUpdatePriority !== NoEventPriority) return currentUpdatePriority

    const eventType = typeof window !== 'undefined' ? window.event?.type : undefined
    if (eventType === undefined) return DefaultEventPriority
    return getEventPriority(eventType)
  },
  resetFormInstance() {},
  // @ts-ignore DefinitelyTyped is not up to date
  rendererPackageName: '@react-three/fiber',
  rendererVersion: packageData.version,

  // 19.2 Reconciler

  // https://github.com/facebook/react/pull/31975
  // https://github.com/facebook/react/pull/31999
  applyViewTransitionName(_instance: any, _name: any, _className: any) {},
  restoreViewTransitionName(_instance: any, _props: any) {},
  cancelViewTransitionName(_instance: any, _name: any, _props: any) {},
  cancelRootViewTransitionName(_rootContainer: any) {},
  restoreRootViewTransitionName(_rootContainer: any) {},
  InstanceMeasurement: null,
  measureInstance: (_instance: any) => null,
  wasInstanceInViewport: (_measurement: any): boolean => true,
  hasInstanceChanged: (_oldMeasurement: any, _newMeasurement: any): boolean => false,
  hasInstanceAffectedParent: (_oldMeasurement: any, _newMeasurement: any): boolean => false,

  // https://github.com/facebook/react/pull/32002
  // https://github.com/facebook/react/pull/34486
  suspendOnActiveViewTransition(_state: any, _container: any) {},

  // https://github.com/facebook/react/pull/32451
  // https://github.com/facebook/react/pull/32760
  // React hands the whole commit to the host when a transition touches a <ViewTransition> subtree.
  // three.js has nothing to animate between commits, so this mirrors the react-dom fallback for
  // browsers without document.startViewTransition and flushes the commit synchronously.
  startViewTransition(
    _suspendedState: null,
    _rootContainer: RootStore,
    _transitionTypes: null | string[],
    mutationCallback: () => void,
    layoutCallback: () => void,
    _afterMutationCallback: () => void,
    spawnedWorkCallback: () => void,
    _passiveCallback: () => void,
    _errorCallback: (_error: unknown) => void,
    _blockedCallback: (_reason: string) => void,
    finishedAnimation: (() => void) | null,
  ): null {
    mutationCallback()
    layoutCallback()
    // afterMutationCallback only measures for animations and spawned work schedules the passive
    // effects itself, so both are skipped. Production builds pass null for finishedAnimation
    finishedAnimation?.()
    spawnedWorkCallback()
    return null
  },
  startGestureTransition(
    _suspendedState: null,
    _rootContainer: RootStore,
    _timeline: null,
    _rangeStart: number,
    _rangeEnd: number,
    _transitionTypes: null | string[],
    mutationCallback: () => void,
    animateCallback: () => void,
    _errorCallback: (_error: unknown) => void,
    finishedAnimation: (() => void) | null,
  ): null {
    mutationCallback()
    animateCallback()
    finishedAnimation?.()
    return null
  },
  stopViewTransition(_transition: null) {},

  // https://github.com/facebook/react/pull/35564
  // Only reached with a non-null transition from startViewTransition, which never returns one here
  addViewTransitionFinishedListener(_transition: null, callback: () => void) {
    callback()
  },

  // https://github.com/facebook/react/pull/32038
  createViewTransitionInstance: (_name: string): null => null,

  // https://github.com/facebook/react/pull/32379
  // https://github.com/facebook/react/pull/32786
  getCurrentGestureOffset(_provider: null): number {
    throw new Error('startGestureTransition is not yet supported in react-three-fiber.')
  },

  // https://github.com/facebook/react/pull/32500
  cloneMutableInstance(instance: any, _keepChildren: any) {
    return instance
  },
  cloneMutableTextInstance(textInstance: any) {
    return textInstance
  },
  // React 19.2 added these for root-level view transitions. They only run for hosts that opt into
  // view transitions by returning a container from cloneRootViewTransitionContainer; R3F renders
  // into a WebGL/WebGPU canvas, where cloning the root has no meaning, so we never opt in and
  // React never calls them. They stay as no-ops rather than throws: the host config is shared by
  // every root, and a throw here would turn a React-internal probe into a hard crash for users.
  // Guarded by a test asserting a full render + unmount never reaches them.
  cloneRootViewTransitionContainer(_rootContainer: any): void {},
  removeRootViewTransitionClone(_rootContainer: any, _clone: any): void {},

  // https://github.com/facebook/react/pull/32465
  createFragmentInstance: (_fiber: any): null => null,
  updateFragmentInstanceFiber(_fiber: any, _instance: any): void {},
  commitNewChildToFragmentInstance(_child: any, _fragmentInstance: any): void {},
  deleteChildFromFragmentInstance(_child: any, _fragmentInstance: any): void {},

  // https://github.com/facebook/react/pull/32653
  measureClonedInstance: (_instance: any) => null,

  // https://github.com/facebook/react/pull/32819
  maySuspendCommitOnUpdate: (_type: any, _oldProps: any, _newProps: any) => false,
  maySuspendCommitInSyncRender: (_type: any, _props: any) => false,

  // https://github.com/facebook/react/pull/34486
  startSuspendingCommit: () => null,

  // https://github.com/facebook/react/pull/34522
  getSuspendedCommitReason: (_state: any, _rootContainer: any) => null,
})

/**
 * Force React to flush any updates inside the provided callback synchronously and immediately.
 * All the same caveats documented for react-dom's `flushSync` apply here (see https://react.dev/reference/react-dom/flushSync).
 * Nevertheless, sometimes one needs to render synchronously, for example to keep DOM and 3D changes in lock-step without
 * having to revert to a non-React solution. Note: this will only flush updates within the `Canvas` root.
 */
export function flushSync<R>(fn: () => R): R {
  // @ts-ignore - reconciler types are not maintained
  return reconciler.flushSyncFromReconciler(fn)
}
