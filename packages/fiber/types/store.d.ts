import type * as React from 'react'
import type * as THREE from 'three'
import type { WebGPURenderer, CanvasTarget } from 'three/webgpu'
import type { StoreApi } from 'zustand'
import type { UseBoundStoreWithEqualityFn } from 'zustand/traditional'
import type { DomEvent, EventManager, PointerCaptureTarget, ThreeEvent, VisibilityEntry } from './events'
import type { ThreeCamera } from './utils'
import type { SchedulerApi } from './scheduler'
import type { ForRegisteredRenderer, R3FRenderer, R3FRendererSupport } from './register'

//* Renderer Types ========================================

// `R3FRenderer` -- the type of `state.renderer` -- is the union of both renderers unless the app
// registered one (types/register.d.ts). Re-exported here for the many places that import it.
export type { R3FRenderer }

//* Core Store Types ========================================

export type Subscription = {
  ref: React.RefObject<RenderCallback>
  priority: number
  store: RootStore
}

/** Per-pointer state for multi-touch and XR support */
export type PointerState = {
  /** Objects currently hovered by this pointer */
  hovered: Map<string, ThreeEvent<DomEvent>>
  /** Objects capturing this pointer */
  captured: Map<THREE.Object3D, PointerCaptureTarget>
  /** Initial click position [x, y] */
  initialClick: [x: number, y: number]
  /** Objects hit on initial click */
  initialHits: THREE.Object3D[]
}

export type Dpr = number | [min: number, max: number]

export interface Size {
  width: number
  height: number
  top: number
  left: number
}

export type Frameloop = 'always' | 'demand' | 'never'

export interface Viewport extends Size {
  /** The initial pixel ratio */
  initialDpr: number
  /** Current pixel ratio */
  dpr: number
  /** size.width / viewport.width */
  factor: number
  /** Camera distance */
  distance: number
  /** Camera aspect ratio: width / height */
  aspect: number
}

export type RenderCallback = (state: RootState, delta: number, frame?: XRFrame) => void

export interface Performance {
  /** Current performance normal, between min and max */
  current: number
  /** How low the performance can go, between 0 and max */
  min: number
  /** How high the performance can go, between min and max */
  max: number
  /** Time until current returns to max in ms */
  debounce: number
  /** Sets current to min, puts the system in regression */
  regress: () => void
}

export interface InternalState {
  interaction: THREE.Object3D[]
  subscribers: Subscription[]
  /** Per-pointer state (hover, capture, click tracking) - replaces hovered, capturedMap, initialClick, initialHits */
  pointerMap: Map<number, PointerState>
  /** Pointers needing raycast this frame (used with frameTimedRaycasts) */
  pointerDirty: Map<number, DomEvent>
  /** Last event received (for events.update() compatibility) */
  lastEvent: React.RefObject<DomEvent | null>
  /** @deprecated Use pointerMap.get(pointerId).hovered instead */
  hovered: Map<string, ThreeEvent<DomEvent>>
  /** @deprecated Use pointerMap.get(pointerId).captured instead */
  capturedMap: Map<number, Map<THREE.Object3D, PointerCaptureTarget>>
  /** @deprecated Use pointerMap.get(pointerId).initialClick instead */
  initialClick: [x: number, y: number]
  /** @deprecated Use pointerMap.get(pointerId).initialHits instead */
  initialHits: THREE.Object3D[]
  /** Visibility event registry (onFramed, onOccluded, onVisible) */
  visibilityRegistry: Map<string, VisibilityEntry>
  /** Whether occlusion queries are enabled (WebGPU only) */
  occlusionEnabled: boolean
  /** Reference to the invisible occlusion observer mesh */
  occlusionObserver: THREE.Mesh | null
  /** Cached occlusion results from render pass - keyed by Object3D */
  occlusionCache: Map<THREE.Object3D, boolean | null>
  /** Internal helper group for R3F system objects (occlusion observer, etc.) */
  helperGroup: THREE.Group | null
  active: boolean
  priority: number
  frames: number
  subscribe: (callback: React.RefObject<RenderCallback>, priority: number, store: RootStore) => () => void
  /** Internal renderer storage - use state.renderer or state.gl to access */
  actualRenderer: R3FRenderer
  /**
   * The renderer support `configure()` loaded for this root: the three namespace of that flavour
   * (JSX constructors, core's classes) and the renderer-specific classes core needs by name.
   * Selected once, from the entry's provider, and copied into portals with the rest of `internal`.
   */
  support: R3FRendererSupport
  /**
   * Releases this root's lease on its renderer. The last release disposes a renderer R3F created;
   * a renderer passed in as an instance is never disposed by R3F.
   */
  releaseRenderer?: () => void | Promise<void>
  /** Global scheduler reference (for useFrame hook) */
  scheduler: SchedulerApi | null
  /**
   * Replaces `renderer.render(scene, camera)` in the default render job when set. Set it with
   * `setRenderOverride(store, fn)`; the job keeps its fps throttle, error handling and user
   * render-phase takeover. Used by `useRenderPipeline`.
   */
  renderOverride?: (() => void) | null
  /** This root's unique ID in the global scheduler */
  rootId?: string
  /** Registered id of the default render job, retained across configure calls. */
  renderJobId?: string
  /** Scheduler id reserved when a primary publishes its renderer, before root jobs are installed. */
  pendingRootId?: string
  /** Default scheduler predecessor when borrowing a primary renderer. */
  sharedAfter?: string
  /** Function to unregister this root from the global scheduler */
  unregisterRoot?: () => void
  /** Function to stop following devicePixelRatio changes */
  unwatchDpr?: () => void
  /** Container for child attachment (scene for root, original container for portals) */
  container?: THREE.Object3D
  /**
   * The CanvasTarget this root sizes and renders through.
   *
   * A primary (`<Canvas id>`) owns the renderer's default target -- the one three itself built
   * around the canvas element -- so sizing it is sizing the renderer. A secondary owns a target
   * R3F created for its own element. Either way there is exactly one target per canvas element,
   * and the canvas-target job makes it the renderer's active one before this root renders.
   * Absent on WebGL and on a WebGPU canvas that is neither a primary nor sharing, where the renderer
   * is sized directly.
   * @see https://threejs.org/docs/#api/en/renderers/common/CanvasTarget
   */
  canvasTarget?: CanvasTarget
  /**
   * Set when this root's canvas target has been resized and the backend's cached render pass
   * descriptor (which holds a depth-stencil view built once per canvas) is therefore stale.
   *
   * Flushed by the canvas-target job in the `start` phase, which is the only place this root's
   * target is guaranteed to be the renderer's active one — `backend.updateSize()` operates on
   * whatever `getCanvasTarget()` returns, so calling it from the resize subscription would
   * invalidate some other canvas's descriptor instead.
   *
   * @see https://github.com/pmndrs/react-three-fiber/issues/3847
   */
  canvasTargetSizeDirty?: boolean
  /**
   * Whether multi-canvas rendering is active.
   * True on a `<Canvas primary>` once another canvas shares its renderer, and on that canvas.
   * When true, setCanvasTarget is called before each render.
   */
  isMultiCanvas?: boolean
  /**
   * Whether this canvas is a secondary canvas sharing another's renderer: it found a
   * `<Canvas primary>` (automatically, or through `share="id"`) and borrows its renderer.
   */
  isSecondary?: boolean
  /**
   * The id of the primary canvas this secondary canvas shares.
   * Only set when isSecondary is true and the primary has an `id`.
   */
  targetId?: string
  /**
   * This secondary stopped sharing because the primary's renderer fell back to its
   * WebGL2 backend (#3965): it owns the renderer it constructed, so it is not
   * `isSecondary` (which marks a canvas borrowing another's renderer).
   */
  sharedRendererFallback?: boolean
  /**
   * Function to withdraw this primary canvas from the registry.
   * Only set on a `<Canvas primary>`.
   */
  unregisterPrimary?: () => void
  /**
   * Function to stop tracking this canvas as one that built its own WebGPU renderer while no primary
   * existed (for the late-primary warning).
   */
  untrackStandalone?: () => void
  /** Whether canvas dimensions are forced to even numbers */
  forceEven?: boolean
}

export interface XRManager {
  connect: () => void
  disconnect: () => void
}

//* Root State Interface ====================================

export interface RootState {
  /** Set current state */
  set: StoreApi<RootState>['setState']
  /** Get current state */
  get: StoreApi<RootState>['getState']
  /**
   * The store of the canvas that owns this root's renderer.
   * - For primary/independent canvases: points to its own store (self-reference)
   * - For secondary canvases: points to the primary canvas's store
   * - Portals copy it from their parent
   *
   * Anything shared per renderer rather than per canvas (e.g. @react-three/tsl's resources)
   * resolves through it.
   */
  primaryStore: RootStore
  /** @deprecated Use `renderer` instead. The instance of the renderer (typed as WebGLRenderer for backwards compat) */
  gl: ForRegisteredRenderer<WebGPURenderer, THREE.WebGLRenderer, THREE.WebGLRenderer>
  /**
   * The renderer instance. Both renderers unless the app registered one
   * (`declare module '@react-three/fiber' { interface Register { renderer: 'webgpu' } }`), or the
   * entry decides it (`/legacy`; the root entry's hooks are typed for WebGPU).
   */
  renderer: R3FRenderer
  /** Inspector of the webGPU Renderer. Init in the canvas */
  inspector: any // Inspector type from three/webgpu

  /** Default camera */
  camera: ThreeCamera
  /** Camera frustum for visibility checks - auto-updated each frame when autoUpdateFrustum is true */
  frustum: THREE.Frustum
  /** Whether to automatically update the frustum each frame (default: true) */
  autoUpdateFrustum: boolean
  /** Default scene (may be overridden in portals to point to the portal container) */
  scene: THREE.Scene
  /** The actual root THREE.Scene - always points to the true scene, even inside portals */
  rootScene: THREE.Scene
  /** Default raycaster */
  raycaster: THREE.Raycaster
  /** Event layer interface, contains the event handler and the node they're connected to */
  events: EventManager<any>
  /** XR interface */
  xr: XRManager
  /** Currently used controls */
  controls: THREE.EventDispatcher | null
  /** Normalized event coordinates */
  pointer: THREE.Vector2
  /** @deprecated Normalized event coordinates, use "pointer" instead! */
  mouse: THREE.Vector2
  /** Color space assigned to 8-bit input textures (color maps). Most textures are authored in sRGB. */
  textureColorSpace: THREE.ColorSpace
  /** Render loop flags */
  frameloop: Frameloop
  performance: Performance
  /** Reactive pixel-size of the canvas */
  size: Size
  /** Reactive size of the viewport in threejs units */
  viewport: Viewport & {
    getCurrentViewport: (
      camera?: ThreeCamera,
      target?: THREE.Vector3 | Parameters<THREE.Vector3['set']>,
      size?: Size,
    ) => Omit<Viewport, 'dpr' | 'initialDpr'>
  }
  /** Flags the canvas for render, but doesn't render in itself */
  invalidate: (frames?: number, stackFrames?: boolean) => void
  /** Advance (render) one step */
  advance: (timestamp: number, runGlobalEffects?: boolean) => void
  /** Shortcut to setting the event layer */
  setEvents: (events: Partial<EventManager<any>>) => void
  /** Shortcut to manual sizing. No args resets to props/container. Single arg creates square. */
  setSize: (width?: number, height?: number, top?: number, left?: number) => void
  /** Shortcut to manual setting the pixel ratio */
  setDpr: (dpr: Dpr) => void
  /** Shortcut to setting frameloop flags. No args resets to 'always'. */
  setFrameloop: (frameloop?: Frameloop) => void
  /** Set error state to propagate to error boundary */
  setError: (error: Error | null) => void
  /** Current error state (null when no error) */
  error: Error | null
  /** Global Texture registry (key → Texture, usually keyed by URL) - use useTextures() hook for access + lifecycle */
  textures: Map<string, THREE.Texture>
  /** Internal: refcount per texture key, driven by mounted useTexture consumers (registry enrollment is on by default) */
  _textureRefs: Map<string, number>
  /** Internal: whether setSize() has taken ownership of canvas dimensions */
  _sizeImperative: boolean
  /** Internal: stored size props from Canvas for reset functionality */
  _sizeProps: { width?: number; height?: number } | null
  /** When the canvas was clicked but nothing was hit */
  onPointerMissed?: (event: MouseEvent) => void
  /** When a dragover event has missed any target */
  onDragOverMissed?: (event: DragEvent) => void
  /** When a drop event has missed any target */
  onDropMissed?: (event: DragEvent) => void
  /** If this state model is layered (via createPortal) then this contains the previous layer */
  previousRoot?: RootStore
  /** Internals */
  internal: InternalState
  // flags for triggers
  // if we are using the webGl renderer, this will be true
  isLegacy: ForRegisteredRenderer<false, true, boolean>
  // regardless of renderer, if the system supports webGpu, this will be true
  webGPUSupported: boolean
  //if we are on native
  isNative: boolean
}

export type RootStore = UseBoundStoreWithEqualityFn<StoreApi<RootState>>
