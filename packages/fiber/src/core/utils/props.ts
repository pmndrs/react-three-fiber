import type * as THREE from 'three'
import { getThree } from '../three'
import type { Instance, EventHandlers } from '#types'
import {
  hasConstructor,
  is,
  isColorRepresentation,
  isCopyable,
  isLayers,
  isTexture,
  isUniform,
  isVectorLike,
} from './is'
import { findInitialRoot, invalidateInstance } from './instance'
import {
  registerVisibility,
  unregisterVisibility,
  updateVisibilityHandlers,
  hasVisibilityHandlers,
} from '../visibility'
import { isFromRef } from './fromRef'
import { isOnce, ONCE } from './once'
import { notifyDepreciated } from './notices'
import { assertNodeMaterialSupported, warnGLSLMaterialUnsupported } from './nodeMaterial'

//* Property Resolution & Application ==============================
// Functions for resolving, diffing, attaching, and applying props to instances

/**
 * Reserved prop names that should not be applied to Three.js objects.
 */
export const RESERVED_PROPS = [
  'children',
  'key',
  'ref',
  // Instance props
  'args',
  'dispose',
  'attach',
  'object',
  // Behavior flags
  'dispose',
]

/**
 * Regex to match event handler props (onPointer*, onClick, etc.)
 */
const EVENT_REGEX = /^on(Pointer|Drag|Drop|Click|DoubleClick|ContextMenu|Wheel)/

/**
 * Regex to match visibility event handler props (onFramed, onOccluded, onVisible)
 */
const VISIBILITY_EVENT_REGEX = /^on(Framed|Occluded|Visible)$/

/**
 * Regex to check if a dash-cased string ends with an integer (e.g., 'lights-0')
 */
const INDEX_REGEX = /-\d+$/

/**
 * Memoized prototypes for resetting props during HMR
 */
const MEMOIZED_PROTOTYPES = new Map()

/**
 * Color maps that should have colorSpace set for 8-bit textures
 * https://github.com/mrdoob/three.js/pull/27042
 * https://github.com/mrdoob/three.js/pull/22748
 */
const colorMaps = ['map', 'emissiveMap', 'sheenColorMap', 'specularColorMap', 'envMap']

/**
 * Material props three bakes into the compiled program (WebGL) or render object (WebGPU), so a change
 * after the first render only shows once `material.needsUpdate` is set. Rule: list a prop only when
 * three does NOT pick the change up on its own, since needsUpdate forces a program/render-object
 * rebuild. Checked against three r185 on WebGLRenderer and WebGPURenderer (WebGPU + WebGL2 fallback).
 *
 * Intentionally excluded because three handles them itself: `wireframe` (draw mode is chosen per
 * draw; listing it would force a WebGPU render-object rebuild), `toneMapped`, `clippingPlanes` /
 * `clipIntersection`, `forceSinglePass`, uniform-backed props (color, opacity, ...) and numeric
 * thresholds (alphaTest, clearcoat, sheen, transmission, ...) whose setters bump the version.
 * Replacing `defines` is also left out: an inline object is a new reference on every render, and a
 * pierced `defines-FOO` write resolves to the defines object, not the material.
 * https://threejs.org/manual/#en/how-to-update-things
 */
const programProps = new Set([
  'transparent',
  'vertexColors',
  'flatShading',
  'fog',
  // Culling is live, but DOUBLE_SIDED / FLIP_SIDED normal flipping is compiled in
  'side',
  'alphaHash',
  'premultipliedAlpha',
  // Both feed the OPAQUE define when the material is not transparent
  'blending',
  'alphaToCoverage',
  'dithering',
  'sizeAttenuation',
  'combine',
  'normalMapType',
  'depthPacking',
])

/**
 * Whether writing `next` over `previous` at `key` on `root` recompiles the material's shader: one of
 * the program props changing value, or a texture slot (map, normalMap, envMap, ...) gaining or losing
 * its texture. Swapping one texture for another keeps the program, so it does not count. The texture
 * rule matters on every renderer: on WebGPU, clearing a texture without needsUpdate throws.
 */
function changesProgram(root: any, key: string, previous: unknown, next: unknown): boolean {
  if (!root?.isMaterial || previous === next) return false
  return programProps.has(key) || isTexture(previous) !== isTexture(next)
}

/**
 * Resolves a potentially pierced property key (e.g., 'material-color' → material.color).
 * First tries the entire key as a single property, then attempts piercing.
 *
 * @param root - Root object to resolve from
 * @param key - Property key (may contain dashes for piercing)
 * @returns Object containing root, key, and target value
 *
 * @example
 * resolve(mesh, 'material-color')
 * // => { root: mesh.material, key: 'color', target: mesh.material.color }
 */
export function resolve(root: any, key: string): { root: any; key: string; target: any } {
  if (!key.includes('-')) return { root, key, target: root[key] }

  // First try the entire key as a single property (e.g., 'foo-bar')
  if (key in root) return { root, key, target: root[key] }

  // Try piercing (e.g., 'material-color' -> material.color)
  const originalKey = key
  let target = root
  const parts = key.split('-')

  for (const part of parts) {
    if (typeof target !== 'object' || target === null) {
      if (target !== undefined) {
        // Property exists but has unexpected shape
        const remaining = parts.slice(parts.indexOf(part)).join('-')
        return { root: target, key: remaining, target: undefined }
      }
      // Property doesn't exist - preserve original key for better error messages
      return { root, key: originalKey, target: undefined }
    }
    key = part
    root = target
    target = target[key]
  }

  return { root, key, target }
}

/**
 * Attaches a child instance to a parent instance.
 * Handles both string-based attachment (e.g., 'geometry', 'material-map')
 * and function-based attachment for custom logic.
 *
 * @param parent - Parent instance
 * @param child - Child instance to attach
 *
 * @example
 * // String attachment
 * <bufferGeometry attach="geometry" />
 * // Array attachment
 * <light attach="lights-0" />
 * // Function attachment
 * <thing attach={(parent, self) => { parent.customProp = self }} />
 */
export function attach(parent: Instance, child: Instance): void {
  if (is.str(child.props.attach)) {
    // If attaching into an array (foo-0), create one
    if (INDEX_REGEX.test(child.props.attach)) {
      const index = child.props.attach.replace(INDEX_REGEX, '')
      const { root, key } = resolve(parent.object, index)
      if (!Array.isArray(root[key])) root[key] = []
    }

    const { root, key } = resolve(parent.object, child.props.attach)
    child.previousAttach = root[key]
    root[key] = child.object
    if (changesProgram(root, key, child.previousAttach, child.object)) root.needsUpdate = true
  } else if (is.fun(child.props.attach)) {
    child.previousAttach = child.props.attach(parent.object, child.object)
  }
}

/**
 * Detaches a child instance from a parent instance.
 * Restores the previous value or deletes the property if it was never set.
 *
 * @param parent - Parent instance
 * @param child - Child instance to detach
 */
export function detach(parent: Instance, child: Instance): void {
  if (is.str(child.props.attach)) {
    const { root, key } = resolve(parent.object, child.props.attach)
    const previous = child.previousAttach
    // When the previous value was undefined, it means the value was never set to begin with
    if (previous === undefined) delete root[key]
    // Otherwise set the previous value
    else root[key] = previous
    if (changesProgram(root, key, child.object, previous)) root.needsUpdate = true
  } else {
    child.previousAttach?.(parent.object, child.object)
  }

  delete child.previousAttach
}

/**
 * Gets a memoized prototype instance for resetting props during HMR
 */
function getMemoizedPrototype(root: any) {
  let ctor = MEMOIZED_PROTOTYPES.get(root.constructor)
  try {
    if (!ctor) {
      ctor = new root.constructor()
      MEMOIZED_PROTOTYPES.set(root.constructor, ctor)
    }
  } catch {
    // Constructor may not be instantiable (e.g., abstract classes)
  }
  return ctor
}

/**
 * Compares old and new props to determine which properties have changed.
 * Also handles resetting removed props for HMR/fast-refresh.
 *
 * @param instance - Instance to diff props for
 * @param newProps - New props to compare against
 * @returns Object containing only changed props
 *
 * @example
 * const changes = diffProps(instance, { position: [1, 2, 3], color: 'red' })
 * // => { position: [1, 2, 3] } (only if position changed)
 */
export function diffProps<T = any>(instance: Instance<T>, newProps: Instance<T>['props']): Instance<T>['props'] {
  const changedProps: Instance<T>['props'] = {}

  // Sort through props
  for (const prop in newProps) {
    // Skip reserved keys
    if (RESERVED_PROPS.includes(prop) || (prop === 'reuse' && (instance.object as any).isMaterial)) continue
    // Skip if props match
    if (is.equ(newProps[prop], instance.props[prop])) continue

    // Props changed, add them
    changedProps[prop] = newProps[prop]

    // Reset pierced props
    for (const other in newProps) {
      if (other.startsWith(`${prop}-`)) changedProps[other] = newProps[other]
    }
  }

  // Reset removed props for HMR
  for (const prop in instance.props) {
    if (
      RESERVED_PROPS.includes(prop) ||
      (prop === 'reuse' && (instance.object as any).isMaterial) ||
      newProps.hasOwnProperty(prop)
    ) {
      continue
    }

    const { root, key } = resolve(instance.object, prop)

    // https://github.com/mrdoob/three.js/issues/21209
    // HMR/fast-refresh relies on the ability to cancel out props, but threejs has no means to
    // do this. So a removed prop is reset to whatever a freshly constructed instance of the
    // same class carries. This is attempted for every class: gating it on a zero-length
    // constructor excluded every material, geometry and camera (all take a parameters object)
    // and wrote a literal `0` instead, which turned a removed `color` black and a removed `map`
    // into a broken texture slot. When no default instance can be built, the prop is left alone.
    if (typeof root?.constructor === 'function') {
      const ctor = getMemoizedPrototype(root)
      if (!is.und(ctor)) changedProps[prop] = ctor[key]
    }
  }

  return changedProps
}

/**
 * Applies a set of props to a Three.js object.
 * Handles special cases like colors, vectors, textures, events, and pierced props.
 *
 * @param object - Three.js object to apply props to
 * @param props - Props to apply
 * @returns The object with props applied
 *
 * @example
 * applyProps(mesh, { position: [0, 1, 0], 'material-color': 'red' })
 */
export function applyProps<T = any>(object: Instance<T>['object'], props: Instance<T>['props']): Instance<T>['object'] {
  const instance = object.__r3f
  const rootState = instance && findInitialRoot(instance).getState()
  const prevHandlers = instance?.eventCount

  for (const prop in props) {
    const value = props[prop]

    // Don't mutate reserved keys
    if (RESERVED_PROPS.includes(prop) || (prop === 'reuse' && (object as any).isMaterial)) continue

    // `onUpdate` was an R3F hook (called after every prop update) until v10 and is now an ordinary
    // prop, assigned by name like any other. The notice fires wherever it is used, not only where
    // the assignment is inert: on a Texture it becomes three's callback fired *after* a GPU upload,
    // so the v9 idiom `onUpdate={(self) => (self.needsUpdate = true)}` no longer flags a changed
    // `image` for upload, and on a TSL Node it replaces the `Node.onUpdate()` method. Both change
    // behavior silently.
    if (prop === 'onUpdate') {
      notifyDepreciated({
        heading: 'onUpdate is no longer an R3F prop',
        body:
          'v10 removed the onUpdate hook: R3F no longer calls it after prop updates. The value is assigned to the object by name. ' +
          "On a Texture that sets three's Texture.onUpdate, which the renderer calls after a GPU upload, not after prop changes. " +
          'On a node it replaces the Node.onUpdate() method. On other objects it is never called.\n\n' +
          'Use an effect keyed on the props that change, read the object in useFrame, or use a ref callback.',
        link: 'https://docs.pmnd.rs/react-three-fiber/migration/v10#onupdate-removed',
      })
    }

    // Deal with pointer events, including removing them if undefined
    if (instance && EVENT_REGEX.test(prop)) {
      if (typeof value === 'function') instance.handlers[prop as keyof EventHandlers] = value as any
      else delete instance.handlers[prop as keyof EventHandlers]
      instance.eventCount = Object.keys(instance.handlers).length
      continue
    }

    // Deal with visibility events (onFramed, onOccluded, onVisible)
    if (instance && VISIBILITY_EVENT_REGEX.test(prop)) {
      if (typeof value === 'function') instance.handlers[prop as keyof EventHandlers] = value as any
      else delete instance.handlers[prop as keyof EventHandlers]
      instance.eventCount = Object.keys(instance.handlers).length
      continue
    }

    // Ignore setting undefined props
    // https://github.com/pmndrs/react-three-fiber/issues/274
    if (value === undefined) continue

    // Deferred refs are resolved in commitMount, which re-scans instance.props for them once
    // the target ref is populated. Skip here so the sentinel is never applied as a raw value.
    if (isFromRef(value)) continue

    // Handle mount-only method calls
    if (isOnce(value)) {
      // Skip if already applied on this instance
      if (instance?.appliedOnce?.has(prop)) continue

      // Mark as applied
      if (instance) {
        instance.appliedOnce ??= new Set()
        instance.appliedOnce.add(prop)
      }

      const { root: targetRoot, key: targetKey } = resolve(object, prop)
      const args = value[ONCE]

      if (typeof targetRoot[targetKey] === 'function') {
        // Method call - invoke with arguments
        targetRoot[targetKey](...(args === true ? [] : args))
      } else if (args !== true && args.length > 0) {
        // Property - apply first argument as value
        targetRoot[targetKey] = args[0]
      }
      continue
    }

    // A hidden host keeps its intended visibility until Activity/Suspense reveals it.
    if (prop === 'visible' && instance?.isHidden && instance.previousVisible !== undefined) {
      instance.previousVisible = value as boolean
      continue
    }

    let { root, key, target } = resolve(object, prop)

    // Throw an error if we attempted to set a pierced prop to a non-object
    if (target === undefined && (typeof root !== 'object' || root === null)) {
      throw Error(`R3F: Cannot set "${prop}". Ensure it is an object before setting "${key}".`)
    }

    // If the existing value is null and the new value is vector-like (has set/copy methods),
    // create an intermediate instance to prevent mutation of the incoming value.
    // This prevents issues where ColorA gets mutated to ColorB when alternating between values.
    if (target === null && hasConstructor(value) && isVectorLike(value)) {
      target = new (value.constructor as new () => typeof value)()
      root[key] = target
    }

    // Layers must be written to the mask property
    if (isLayers(target) && isLayers(value)) {
      target.mask = value.mask
    }

    // Set colors if valid color representation for automatic conversion (copy)
    // Use duck-typing (.isColor) instead of instanceof to handle multiple THREE instances
    else if ((target as THREE.Color)?.isColor && isColorRepresentation(value)) {
      ;(target as THREE.Color).set(value)
    }
    // Copy if properties match signatures and implement math interface (likely read-only)
    else if (isCopyable(target) && hasConstructor(value) && target.constructor === value.constructor) {
      target.copy(value)
    }
    // Set array types
    else if (isVectorLike(target) && Array.isArray(value)) {
      if ('fromArray' in target && typeof target.fromArray === 'function') target.fromArray(value)
      else target.set(...value)
    }
    // Set literal types
    else if (isVectorLike(target) && is.num(value)) {
      // Allow setting array scalars
      if ('setScalar' in target && typeof target.setScalar === 'function') target.setScalar(value)
      // Otherwise just set single value
      else target.set(value)
    }
    // ShaderMaterial uniforms must keep a stable target reference so that pierced updates
    // (uniforms-foo-value) and references held by animation code keep working across renders.
    else if ((root as THREE.ShaderMaterial).isShaderMaterial && key === 'uniforms' && is.obj(value)) {
      if (!is.obj(root.uniforms)) root.uniforms = {}
      const uniforms = root.uniforms as Record<string, THREE.Uniform>
      const nextUniforms = value as Record<string, THREE.Uniform | { value: unknown }>

      for (const name in nextUniforms) {
        const uniform = nextUniforms[name]
        const targetUniform = uniforms[name]

        if (targetUniform) {
          Object.assign(targetUniform, uniform)
        } else {
          const nextUniform = isUniform(uniform) ? uniform.clone() : new (getThree().Uniform)(uniform.value)
          uniforms[name] = nextUniform
        }
      }
    }
    // Else, just overwrite the value
    else {
      if (key === 'material') {
        assertNodeMaterialSupported(rootState, value)
        warnGLSLMaterialUnsupported(rootState, value)
      }
      const previous = root[key]
      root[key] = value

      // Trigger shader recompilation when node props change on materials
      if (key.endsWith('Node') && (root as any).isMaterial) {
        ;(root as any).needsUpdate = true
      }
      // ... and when a prop the program is compiled from changes (#3892)
      else if (changesProgram(root, key, previous, value)) {
        ;(root as any).needsUpdate = true
      }

      // Auto-assign color space to 8-bit input textures (color maps)
      // Most 8-bit textures are authored in sRGB regardless of output display space
      // https://github.com/pmndrs/react-three-fiber/issues/344
      // https://github.com/mrdoob/three.js/pull/25857
      const three = rootState && getThree()
      if (
        three &&
        rootState.renderer?.outputColorSpace === three.SRGBColorSpace &&
        colorMaps.includes(key) &&
        isTexture(value) &&
        (root[key] as unknown as THREE.Texture | undefined)?.isTexture &&
        // sRGB textures must be RGBA8 since r137 https://github.com/mrdoob/three.js/pull/23129
        root[key].format === three.RGBAFormat &&
        root[key].type === three.UnsignedByteType
      ) {
        root[key].colorSpace = rootState.textureColorSpace
      }
    }
  }

  // Register event handlers
  if (
    instance?.parent &&
    rootState?.internal &&
    (instance.object as unknown as THREE.Object3D | undefined)?.isObject3D &&
    prevHandlers !== instance.eventCount
  ) {
    const object = instance.object as unknown as THREE.Object3D
    // Pre-emptively remove the instance from the interaction manager
    const index = rootState.internal.interaction.indexOf(object)
    if (index > -1) rootState.internal.interaction.splice(index, 1)
    // Add the instance to the interaction manager only when it has handlers
    if (instance.eventCount && object.raycast !== null) {
      rootState.internal.interaction.push(object)
    }
  }

  // Register/update visibility handlers (onFramed, onOccluded, onVisible)
  //
  // Deliberately NOT behind the `prevHandlers !== instance.eventCount` gate above. That gate
  // compares a handler *count*, so swapping `onOccluded` for a different function leaves the
  // count unchanged and the block never runs — and the registry keeps a snapshot of the OLD
  // closure. Inline handlers (`onFramed={() => …}`) produce a new function every render, which
  // is the common case, so the user's updated callback would simply never fire.
  if (
    instance?.parent &&
    rootState?.internal &&
    (instance.object as unknown as THREE.Object3D | undefined)?.isObject3D
  ) {
    const object = instance.object as unknown as THREE.Object3D
    const root = findInitialRoot(instance)
    const visibilityHandlers = {
      onFramed: instance.handlers.onFramed,
      onOccluded: instance.handlers.onOccluded,
      onVisible: instance.handlers.onVisible,
    }

    if (hasVisibilityHandlers(visibilityHandlers)) {
      // Update in place when already tracked, so the last-known visibility state survives.
      // Re-registering would reset it and re-fire events that did not change (see
      // updateVisibilityHandlers). Falls through to a fresh registration on first sight.
      if (!updateVisibilityHandlers(root, object, visibilityHandlers)) {
        registerVisibility(root, object, visibilityHandlers)
      }
    } else {
      // Remove from visibility registry if no visibility handlers remain
      unregisterVisibility(root, object)
    }
  }

  // Auto-attach geometries and materials
  if (instance && instance.props.attach === undefined) {
    if ((instance.object as unknown as THREE.BufferGeometry).isBufferGeometry) instance.props.attach = 'geometry'
    else if ((instance.object as unknown as THREE.Material).isMaterial) instance.props.attach = 'material'
  }

  // Instance was updated, request a frame
  if (instance) invalidateInstance(instance)

  return object
}
