/**
 * @fileoverview WebGPU renderer support
 *
 * The one module in fiber that imports `three/webgpu` and `three/tsl`. `@react-three/fiber` reaches
 * it as a dynamic import when the first root asks for WebGPU, so nothing of three's WebGPU renderer
 * and node system is downloaded before a Canvas mounts, and an app on `/legacy` never downloads it.
 */

import * as THREE from 'three/webgpu'
import { uniform, nodeObject } from 'three/tsl'
import type { WebGPUSupport } from '#types'

export const webgpuSupport: WebGPUSupport = {
  kind: 'webgpu',
  three: THREE,
  Renderer: THREE.WebGPURenderer,
  RenderTarget: THREE.RenderTarget,
  CubeRenderTarget: THREE.CubeRenderTarget,
  CanvasTarget: THREE.CanvasTarget,
  // What the occlusion observer (core/visibility.ts) is built from
  occlusion: {
    Node: THREE.Node,
    NodeUpdateType: THREE.NodeUpdateType,
    MeshBasicNodeMaterial: THREE.MeshBasicNodeMaterial,
    uniform,
    nodeObject,
  },
}
