<h1>@react-three/fiber</h1>

[![Version](https://img.shields.io/npm/v/@react-three/fiber?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/@react-three/fiber)
[![Downloads](https://img.shields.io/npm/dt/@react-three/fiber.svg?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/@react-three/fiber)
[![Twitter](https://img.shields.io/twitter/follow/pmndrs?label=%40pmndrs&style=flat&colorA=000000&colorB=000000&logo=twitter&logoColor=000000)](https://twitter.com/pmndrs)
[![Discord](https://img.shields.io/discord/740090768164651008?style=flat&colorA=000000&colorB=000000&label=discord&logo=discord&logoColor=000000)](https://discord.gg/ZZjjNvJ)
[![Open Collective](https://img.shields.io/opencollective/all/react-three-fiber?style=flat&colorA=000000&colorB=000000)](https://opencollective.com/react-three-fiber)
[![ETH](https://img.shields.io/badge/ETH-f5f5f5?style=flat&colorA=000000&colorB=000000)](https://blockchain.com/eth/address/0x6E3f79Ea1d0dcedeb33D3fC6c34d2B1f156F2682)
[![BTC](https://img.shields.io/badge/BTC-f5f5f5?style=flat&colorA=000000&colorB=000000)](https://blockchain.com/btc/address/36fuguTPxGCNnYZSRdgdh6Ea94brCAjMbH)

<a href="https://docs.pmnd.rs/react-three-fiber/getting-started/examples"><img src="docs/banner-r3f.jpg" /></a>

react-three-fiber adalah <a href="https://reactjs.org/docs/codebase-overview.html#renderers">renderer React</a> untuk threejs.

Bangun scene Anda secara deklaratif dengan komponen yang dapat digunakan kembali dan mandiri yang bereaksi terhadap state, siap berinteraksi, dan dapat berpartisipasi dalam ekosistem React.

```bash
npm install three @types/three @react-three/fiber
```

> [!WARNING]  
> Three-fiber adalah renderer React, ia harus dipasangkan dengan versi mayor React, sama seperti react-dom, react-native, dll. @react-three/fiber@8 dipasangkan dengan react
#### Apakah ini lebih lambat daripada Threejs biasa?

Tidak. Tidak ada overhead. Komponen dirender di luar React. Ini mengungguli Threejs dalam skala berkat kemampuan penjadwalan React.

#### Apakah ini dapat mengikuti pembaruan fitur Threejs yang sering?

Ya. Ini hanya mengekspresikan Threejs dalam JSX, `<mesh />` secara dinamis berubah menjadi `new THREE.Mesh()`. Jika versi Threejs baru menamb

```jsx
import { createRoot } from 'react-dom/client'
import React, { useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'

function Box(props) {
  // This reference gives us direct access to the THREE.Mesh object
  const ref = useRef()
  // Hold state for hovered and clicked events
  const [hovered, hover] = useState(false)
  const [clicked, click] = useState(false)
  // Subscribe this component to the render-loop, rotate the mesh every frame
  useFrame((state, delta) => (ref.current.rotation.x += delta))
  // Return the view, these are regular Threejs elements expressed in JSX
  return (
    <mesh
      {...props}
      ref={ref}
      scale={clicked ? 1.5 : 1}
      onClick={(event) => click(!clicked)}
      onPointerOver={(event) => hover(true)}
      onPointerOut={(event) => hover(false)}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={hovered ? 'hotpink' : 'orange'} />
    </mesh>
  )
}

createRoot(document.getElementById('root')).render(
  <Canvas>
    <ambientLight intensity={Math.PI / 2} />
    <spotLight position={[10, 10, 10]} angle={0.15} penumbra={1} decay={0} intensity={Math.PI} />
    <pointLight position={[-10, -10, -10]} decay={0} intensity={Math.PI} />
    <Box position={[-1.2, 0, 0]} />
    <Box position={[1.2, 0, 0]} />
  </Canvas>,
)
```
<details>
  <summary>Tampilkan contoh TypeScript</summary>

```bash
npm install @types/three
```

```tsx
import * as THREE from 'three'
import { createRoot } from 'react-dom/client'
import React, { useRef, useState } from 'react'
import { Canvas, useFrame, ThreeElements } from '@react-three/fiber'

function Box(props: ThreeElements['mesh']) {
  const ref = useRef<THREE.Mesh>(null!)
  const [hovered, hover] = useState(false)
  const [clicked, click] = useState(false)
  useFrame((state, delta) => (ref.current.rotation.x += delta))
  return (
    <mesh
      {...props}
      ref={ref}
      scale={clicked ? 1.5 : 1}
      onClick={(event) => click(!clicked)}
      onPointerOver={(event) => hover(true)}
      onPointerOut={(event) => hover(false)}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={hovered ? 'hotpink' : 'orange'} />
    </mesh>
  )
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <Canvas>
    <ambientLight intensity={Math.PI / 2} />
    <spotLight position={[10, 10, 10]} angle={0.15} penumbra={1} decay={0} intensity={Math.PI} />
    <pointLight position={[-10, -10, -10]} decay={0} intensity={Math.PI} />
    <Box position={[-1.2, 0, 0]} />
    <Box position={[1.2, 0, 0]} />
  </Canvas>,
)
```
Demo langsung: https://codesandbox.io/s/icy-tree-brnsm?file=/src/App.tsx

</details>

<details>
  <summary>Tampilkan contoh React Native</summary>

Contoh ini bergantung pada react 18 dan menggunakan `expo-cli`, tetapi Anda dapat membuat proyek bare dengan templat mereka atau dengan CLI `react-native`.

```bash
# Install expo-cli, this will create our app
npm install expo-cli -g
# Create app and cd into it
expo init my-app
cd my-app
# Install dependencies
npm install three @react-three/fiber@beta react@rc
# Start
expo start
```

Beberapa konfigurasi mungkin diperlukan untuk memberi tahu bundler Metro tentang aset Anda jika Anda menggunakan `useLoader` atau abstraksi Drei seperti `useGLTF` dan `useTexture`:

```js
// metro.config.js
module.exports = {
  resolver: {
    sourceExts: ['js', 'jsx', 'json', 'ts', 'tsx', 'cjs'],
    assetExts: ['glb', 'png', 'jpg'],
  },
}
```

```tsx
import React, { useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber/native'
function Box(props) {
  const mesh = useRef(null)
  const [hovered, setHover] = useState(false)
  const [active, setActive] = useState(false)
  useFrame((state, delta) =>
</details>

---

# Dokumentasi, tutorial, contoh

Kunjungi [docs.pmnd.rs](https://docs.pmnd.rs/react-three-fiber)

# Langkah pertama

Anda perlu memahami React dan Threejs sebelum terjun ke dalamnya. Jika Anda belum yakin tentang React, konsultasikan [dokumentasi resmi React](https://react.dev/learn), terutama [bagian tentang hook](https://react.dev/reference/react). Adapun Threejs, pastikan Anda setidaknya melihat sekilas tautan berikut:

1. Pastikan Anda memiliki [pemahaman dasar tentang Threejs](https://threejs.org/manual/#en/creating-a-scene). Biarkan situs itu tetap terbuka.
2. Saat Anda sudah tahu apa itu scene, kamera, mesh, geometri, material,
Beberapa materi yang bermanfaat:

- [Threejs-docs](https://threejs.org/docs) dan [contoh](https://threejs.org/examples)
- [Discover Threejs](https://discoverthreejs.com), khususnya bab [Tips and Tricks](https://discoverthreejs.com/tips-and-tricks) untuk praktik terbaik
- [Bruno Simons Threejs Journey](https://threejs-journey.com), bisa dibilang sumber belajar terbaik, sekarang mencakup [bab R3F](https://threejs-journey.com/lessons/what-are-react-and-react-three-fiber) lengkap

<a href="https://threejs-journey.com"><img src="docs/banner-journey.jpg" /></a>

# Ekosistem

Ada ekosistem yang semarak dan luas di sekitar three-fiber, penuh dengan pustaka, helper, dan abstraksi.

- [`@react-three/drei`](https://github.com/pmndrs/drei) &ndash; helper yang berguna, ini adalah ekosistem tersendiri
- [`@react-three/gltfjsx`](https://github.com/pmndrs/gltfjsx) &ndash; mengubah GLTF menjadi komponen JSX
- [`@react-three/postprocessing`](https://github.com/pmndrs/react-postprocessing) &ndash; efek pascapemrosesan
- [`@react-three/uikit`](https://github.com/pmndrs/uikit) &ndash; komponen UI yang dirender dengan WebGL untuk three-fiber
- [`@react-three/test-renderer`](https://github.com/pmndrs/react-three-fiber/tree/master/packages/test-renderer) &ndash; untuk pengujian unit di node
- [`@react-three/offscreen`](https://github.com/pmndrs/react-three-offscreen) &ndash; kanvas offscreen/worker untuk react-three-fiber
- [`@react-three/flex`](https://github.com/pmndrs/react-three-flex) &ndash; flexbox untuk react-three-fiber
- [`@react-three/xr`](https://github.com/pmndrs/react-xr) &ndash; pengendali dan peristiwa VR/AR
- [`@react-three/csg`](https://github.com/pmndrs/react-three-csg) &ndash; geometri solid konstruktif
- [`@react-three/rapier`](https://github.com/pmndrs/react-three-rapier) &ndash; fisika 3D menggunakan Rapier
- [`@react-three/cannon`](https://github.com/pmndrs/use-cannon) &ndash; fisika 3D menggunakan Cannon
- [`@react-three/p2`](https://github.com/pmndrs/use-p2) &ndash; fisika 2D menggunakan P2
- [`@react-three/a11y`](https://github.com/pmndrs/react-three-a11y) &ndash; a11y nyata untuk scene Anda
- [`@react-three/gpu-pathtracer`](https://github.com/pmndrs/react-three-gpu-pathtracer) &ndash; path tracing realistis
- [`create-r3f-app next`](https://github.com/pmndrs/react-three-next) &ndash; starter nextjs
- [`lamina`](https://github.com/pmndrs/lamina) &ndash; material shader berbasis layer
- [`zustand`](https://github.com/pmndrs/zustand) &ndash; manajemen state berbasis flux
- [`jotai`](https://github.com/pmndrs/jotai) &ndash; manajemen state berbasis atom
- [`valtio`](https://github.com/pmndrs/valtio) &ndash; manajemen state berbasis proxy
- [`react-spring`](https://github.com/pmndrs/react-spring) &ndash; library animasi berbasis fisika pegas
- [`framer-motion-3d`](https://www.framer.com/docs/three-introduction/) &ndash; framer motion, library animasi populer
- [`use-gesture`](https://github.com/pmndrs/react-use-gesture) &ndash; gestur mouse/sentuh
- [`leva`](https://github.com/pmndrs/leva) &ndash; buat kontrol GUI dalam hitungan detik
- [`maath`](https://github.com/pmndrs/maath) &ndash; kumpulan serba ada untuk pembantu matematika
- [`miniplex`](https://github.com/hmans/miniplex) &ndash; ECS (sistem manajemen entitas)
- [`composer-suite`](https://github.com/hmans/composer-suite) &ndash; menyusun shader, partikel, efek, dan mekanika game
- [`triplex`](https://triplex.dev/) &ndash; editor visual untuk react-three-fiber

[Tren Penggunaan Keluarga @react-three](https://npm-compare.com/@react-three/a11y,@react-three/cannon,@react-three/csg,@react-three/drei,@react-three/flex,@react-three/gltfjsx,@react-three/gpu-pathtracer,@react-three/offscreen,@react-three/p2,@react-three/postprocessing,@react-three/rapier,@react-three/test-renderer,@react-three/uikit,@react-three/xr)

# Siapa yang menggunakan Three-fiber

Sebagian kecil perusahaan dan proyek yang mengandalkan three-fiber.
- [`vercel`](https://www.vercel.com) (agensi desain)
- [`basement`](https://basement.studio) (agensi desain)
- [`studio freight`](https://studiofreight.com) (agensi desain)
- [`14 islands`](https://www.14islands.com) (agensi desain)
- [`ueno`](https://dribbble.com/ueno) (agensi desain) — [video](https://twitter.com/0xca0a/status/1204373807408013312)
- [`flux.ai`](https://www.flux.ai) (pembuat PCB)
- [`colorful.app`](https://www.colorful.app) (pemodel)
- [`bezi`](https://www.bezi.com) (pemodel)
- [`readyplayer.me`](https://readyplayer.me) (konfigurator avatar)
- [`zillow`](https://www.zillow.com) (real estat)
- [`lumalabs.ai/genie`](https://lumalabs.ai/genie) (model AI)
- [`skybox.blockadelabs`](https://skybox.blockadelabs.com) (envmap AI)
- [`3dconfig`](https://3dconfig.com) (perencana denah lantai)
- [`buerli.io`](https://buerli.io) (CAD)
- [`getencube`](https://www.getencube.com) (CAD)
- [`glowbuzzer`](https://www.glowbuzzer.com) (CAD) — [video](https://twitter.com/glowbuzzer/status/1678396014644940800)
- [`triplex`](https://triplex.dev) (editor) — [video](https://twitter.com/_douges/status/1708859381369221539)
- [`theatrejs`](https://www.theatrejs.com) (editor) — [video](https://twitter.com/0xca0a/status/1566838823170068480)

# Cara berkontribusi

Jika Anda menyukai proyek ini, mohon pertimbangkan untuk membantu. Semua kontribusi diterima, begitu juga donasi ke [Opencollective](https://opencollective.com/react-three-fiber), atau dalam kripto `BTC: 36fuguTPxGCNnYZSRdgdh6Ea94brCAjMbH`, `ETH: 0x6E3f79Ea1d0dcedeb33D3fC6c34d2B1f156F2682`.

#### Pendukung

Terima kasih kepada semua pendukung kami! 🙏

<a href="https://opencollective.com/react-three-fiber#backers" target="_blank">
  <img src="https://opencollective.com/react-three-fiber/backers.svg?width=890"/>
</a>

#### Kontributor

Proyek ini ada berkat semua orang yang berkontribusi.

<a href="https://github.com/pmndrs/react-three-fiber/graphs/contributors">
  <img src="https://opencollective.com/react-three-fiber/contributors.svg?width=890" />
</a>

