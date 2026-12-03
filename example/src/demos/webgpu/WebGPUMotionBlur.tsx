/**
 * WebGPU Motion Blur Render Pipeline Example
 *
 * Demonstrates:
 * - WebGPU render pipeline with motion blur effect
 * - useRenderPipeline hook for easy pipeline setup
 * - useUniforms for reactive blur amount control
 * - Animated GLTF model with skeletal animation
 *
 * Based on three.js example: webgpu_postprocessing_motion_blur.html
 *
 * NOTE: We use GLTFLoader directly instead of drei's useGLTF because
 * drei imports from 'three' not 'three/webgpu', causing MRT compatibility issues.
 */

import { useRef, useEffect, useState, useMemo } from 'react'
// @react-three/fiber types `state.renderer` as a WebGPURenderer, which this demo needs for `renderer.backend`
import { Canvas, useFrame, useTexture, useThree } from '@react-three/fiber'
import { useControls } from 'leva'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three/webgpu'
import { mrt, output, velocity, screenUV, texture, uv } from 'three/tsl'
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { useUniforms, useRenderPipeline } from '@react-three/tsl'

//* Render Pipeline Manager ==============================
// This component sets up and manages the render pipeline
// Uses useRenderPipeline hook - no manual useFrame needed!

function RenderPipelineManager() {
  useRenderPipeline(
    // mainCB - receives the creator state, set outputNode explicitly. `uniforms.blurAmount` is
    // registered by Experience; reading it here (not in a closure) tracks it, so a replaced
    // uniform rebuilds the graph and a new .value needs no rebuild.
    ({ renderPipeline, passes, uniforms }) => {
      const { blurAmount } = uniforms

      // Get the rendered textures
      const beauty = passes.scenePass.getTextureNode()
      const vel = passes.scenePass.getTextureNode('velocity')

      const mBlur = motionBlur(beauty, vel.mul(blurAmount))

      // Add vignette effect for polish
      // Creates a darkening at the edges of the screen
      const vignette = screenUV.distance(0.5).remap(0.6, 1).mul(2).clamp().oneMinus()

      // Explicitly set the output node
      renderPipeline.outputNode = mBlur.mul(vignette)

      // Return passes to share (optional)
      return { beauty, velocity: vel, motionBlur: mBlur }
    },
    // setupCB - configure MRT on the default scenePass
    ({ passes }) => {
      passes.scenePass.setMRT(
        mrt({
          output,
          velocity,
        }),
      )
    },
  )

  return null
}

//* Animated Character (Xbot) ==============================
// Skeletal animation to showcase motion blur on character movement
// Uses GLTFLoader directly for WebGPU compatibility

// Module-level cache for HMR - preserves model across hot reloads
// This prevents WebGPU SkinningNode cache corruption
let cachedModel: { scene: THREE.Group; mixer: THREE.AnimationMixer; animations: THREE.AnimationClip[] } | null = null

function AnimatedCharacter({ speed = 1 }: { speed?: number }) {
  const group = useRef<THREE.Group>(null!)
  const [model, setModel] = useState<THREE.Group | null>(cachedModel?.scene ?? null)
  const mixerRef = useRef<THREE.AnimationMixer | null>(cachedModel?.mixer ?? null)
  const renderer = useThree((s) => s.renderer)

  // Load GLTF model directly (not using drei's useGLTF for WebGPU compatibility). Loading in an
  // effect rather than useLoader lets the model survive hot updates through cachedModel.
  useEffect(() => {
    // If we have a cached model from HMR, use it
    if (cachedModel) {
      setModel(cachedModel.scene)
      mixerRef.current = cachedModel.mixer
      return
    }

    let disposed = false
    const loader = new GLTFLoader()

    // eslint-disable-next-line @react-three/prefer-useloader -- loads into the module-level cachedModel so the skinned model survives HMR
    loader.load('/models/Xbot.glb', (gltf) => {
      // Don't set state if component unmounted during load
      if (disposed) return

      const scene = gltf.scene

      // Enable shadows on all meshes
      scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true
          child.receiveShadow = true
        }
      })

      // Set up animation mixer
      const mixer = new THREE.AnimationMixer(scene)
      mixerRef.current = mixer

      // Play animation (index 3 is usually a good run/walk animation)
      if (gltf.animations.length > 0) {
        const clip = gltf.animations[3] || gltf.animations[0]
        const action = mixer.clipAction(clip)
        action.play()
      }

      // Cache for HMR
      cachedModel = { scene, mixer, animations: gltf.animations }
      setModel(scene)
    })

    return () => {
      disposed = true

      // Before unmounting, preserve skeleton state to prevent SkinningNode errors
      if (cachedModel?.scene) {
        cachedModel.scene.traverse((child) => {
          const mesh = child as THREE.SkinnedMesh
          if (mesh.isSkinnedMesh && mesh.skeleton) {
            // previousBoneMatrices is added by WebGPU's SkinningNode and is not in three's Skeleton types
            const skeleton = mesh.skeleton as any
            // Ensure previousBoneMatrices exists and is populated
            if (skeleton.boneMatrices) {
              if (!skeleton.previousBoneMatrices) {
                skeleton.previousBoneMatrices = new Float32Array(skeleton.boneMatrices.length)
              }
              skeleton.previousBoneMatrices.set(skeleton.boneMatrices)
            }
          }
        })
      }

      // Clear renderer's node cache to force SkinningNode recreation
      try {
        // three types `backend` as the abstract Backend, which does not declare the node cache
        const backend = renderer.backend as any
        if (backend?.nodes?.cache) backend.nodes.cache.clear()
      } catch {
        // Ignore cache clear errors
      }
    }
  }, [renderer])

  // Update animation speed
  useEffect(() => {
    if (mixerRef.current) {
      mixerRef.current.timeScale = speed
    }
  }, [speed])

  // Ensure skeleton.previousBoneMatrices exists when model changes
  // This fixes HMR issues where SkinningNode expects it but skeleton was recreated
  useEffect(() => {
    if (!model) return

    model.traverse((child) => {
      const mesh = child as THREE.SkinnedMesh
      if (mesh.isSkinnedMesh && mesh.skeleton) {
        const skeleton = mesh.skeleton as any
        // Initialize previousBoneMatrices if missing (required by WebGPU SkinningNode)
        if (skeleton.boneMatrices && !skeleton.previousBoneMatrices) {
          skeleton.previousBoneMatrices = new Float32Array(skeleton.boneMatrices.length)
          skeleton.previousBoneMatrices.set(skeleton.boneMatrices)
        }
      }
    })
  }, [model])

  // Update animation mixer each frame
  useFrame((_, delta) => {
    mixerRef.current?.update(delta)
  })

  if (!model) return null

  return (
    <group ref={group} rotation={[0, Math.PI / 2, 0]}>
      <primitive object={model} />
    </group>
  )
}

//* Animated Torus ==============================
// Rotating torus with UV texture to showcase motion blur

interface AnimatedTorusProps {
  position: [number, number, number]
  direction?: 1 | -1
}

function AnimatedTorus({ position, direction = 1 }: AnimatedTorusProps) {
  const meshRef = useRef<THREE.Mesh>(null!)
  const map = useTexture('/images/uv_grid_opengl.jpg')
  map.colorSpace = THREE.SRGBColorSpace

  // Animate rotation
  useFrame((_, delta) => {
    if (!meshRef.current) return
    meshRef.current.rotation.y += delta * 4 * direction
  })

  return (
    <mesh ref={meshRef} position={position}>
      <torusGeometry args={[0.8, 0.3, 16, 32]} />
      <meshBasicMaterial map={map} />
    </mesh>
  )
}

//* Scaling Torus ==============================
// Torus that pulses in scale to show motion blur on scale changes

function ScalingTorus({ position }: { position: [number, number, number] }) {
  const meshRef = useRef<THREE.Mesh>(null!)
  const map = useTexture('/images/uv_grid_opengl.jpg')
  map.colorSpace = THREE.SRGBColorSpace

  // Animate scale pulsing
  useFrame(({ elapsed }) => {
    if (!meshRef.current) return
    const scale = 1 + Math.sin(elapsed * 10) * 0.2
    meshRef.current.scale.setScalar(scale)
  })

  return (
    <mesh ref={meshRef} position={position}>
      <torusGeometry args={[0.8, 0.3, 16, 32]} />
      <meshBasicMaterial map={map} />
    </mesh>
  )
}

//* Floor ==============================
// Uses MeshPhongNodeMaterial for proper WebGPU MRT velocity support

function Floor() {
  const floorColor = useTexture('/images/FloorsCheckerboard_S_Diffuse.jpg', (t) => setupRepeat(t))

  // Create NodeMaterial with TSL texture node (like vanilla example)
  // Memoize to avoid recreating on every render
  const floorMaterial = useMemo(() => {
    const mat = new THREE.MeshPhongNodeMaterial()
    const floorUV = uv().mul(5)
    mat.colorNode = texture(floorColor, floorUV)
    return mat
  }, [floorColor])

  return (
    <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={floorMaterial}>
      <planeGeometry args={[15, 15]} />
    </mesh>
  )
}

//* Walls (Background Box) ==============================
// Uses MeshPhongNodeMaterial for proper WebGPU MRT velocity support

function Walls() {
  const wallColor = useTexture('/images/FloorsCheckerboard_S_Diffuse.jpg', (t) => setupRepeat(t))

  // Create NodeMaterial with TSL texture node (like vanilla example)
  // Memoize to avoid recreating on every render
  const wallMaterial = useMemo(() => {
    const mat = new THREE.MeshPhongNodeMaterial({ side: THREE.BackSide })
    const wallUV = uv().mul(5)
    mat.colorNode = texture(wallColor, wallUV)
    return mat
  }, [wallColor])

  return (
    <mesh material={wallMaterial}>
      <boxGeometry args={[15, 15, 15]} />
    </mesh>
  )
}

//* Lights ==============================

function Lights() {
  return (
    <>
      {/* Sun light with shadows */}
      <directionalLight
        position={[4, 4, 2]}
        intensity={5}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={0.1}
        shadow-camera-far={10}
        shadow-camera-left={-2}
        shadow-camera-right={2}
        shadow-camera-top={2}
        shadow-camera-bottom={-2}
        shadow-bias={-0.001}
      />
      {/* Sky ambient */}
      <hemisphereLight args={['#74ccf4', '#333366', 5]} />
      {/* Water ambient */}
      <hemisphereLight args={['#333366', '#74ccf4', 5]} />
    </>
  )
}

//* Experience (Main Scene Content) ==============================

function Experience() {
  // Leva controls for blur amount and animation speed
  const levaControls = useControls('Motion Blur', {
    blurAmount: { value: 1.0, min: 0, max: 3, step: 0.1 },
    speed: { value: 1.0, min: 0, max: 2, step: 0.1 },
    autoRotate: { value: true },
    effect: { value: true },
  })

  // Register the blur uniform; RenderPipelineManager reads it from its callback state
  useUniforms({ blurAmount: levaControls.blurAmount })

  return (
    <>
      <Lights />
      <Floor />
      <Walls />

      {/* Animated character - uses module-level cache for HMR resilience */}
      <AnimatedCharacter speed={levaControls.speed} />

      {/* Animated torus objects to showcase motion blur */}
      <AnimatedTorus position={[3.5, 1.5, -4]} direction={1} />
      <ScalingTorus position={[-3.5, 1.5, -4]} />

      {/* Render pipeline manager - takes over rendering while mounted; unmounting it frees the pipeline */}
      {levaControls.effect && <RenderPipelineManager />}

      {/* Camera controls with auto-rotate */}
      <OrbitControls
        autoRotate={levaControls.autoRotate}
        autoRotateSpeed={1}
        minDistance={1}
        maxDistance={10}
        maxPolarAngle={Math.PI / 2}
        target={[0, 1, 0]}
        enableDamping
        dampingFactor={0.05}
      />
    </>
  )
}

//* Main App Export ==============================

export default function WebGPUMotionBlur() {
  return (
    <Canvas renderer={{ shadows: true }} camera={{ fov: 50, position: [0, 1.5, 4.5], near: 0.25, far: 30 }}>
      <fog attach="fog" args={['#0487e2', 7, 25]} />
      <Experience />
    </Canvas>
  )
}

// helper util to setup repeatings
function setupRepeat(texture: THREE.Texture) {
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(5, 5)
  texture.colorSpace = THREE.SRGBColorSpace
}
