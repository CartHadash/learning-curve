// The marble hall: six figures, one per teaching voice. Pointing at one (or focusing it with the
// keyboard) turns it towards you, lights it, eases the camera in on it, dims everything else, and
// shows what it is like.
// Figures load from assets/busts/<id>.glb (see tools/busts: one matching set, already sized so every
// face is the same); if a file can't be read, a turned-marble stand-in takes its place.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const PERSONAS = [
  {
    id: 'guided',
    who: 'Played by Athena, who guided young Telemachus in disguise as Mentor.',
    name: 'Guided',
    line: 'A clear, friendly tutor: plain explanations and honest feedback.',
    say: '“Here’s the idea in two sentences. Now tell me which of these follows from it.”',
  },
  {
    id: 'socratic',
    who: 'Played by Socrates, who taught only by asking questions.',
    name: 'Socratic',
    line: 'Questions first: you reach each idea yourself, with “Just tell me” when you want it straight.',
    say: '“What do you think happens to the light that never reaches your eye?”',
  },
  {
    id: 'exam-coach',
    who: 'Played by Miltiades, the general who planned the win at Marathon.',
    name: 'Exam coach',
    line: 'Taught for the exam: command terms, mark-scheme wording, and where marks get lost.',
    say: '“That’s a four-mark question and you’ve earned two. What’s missing?”',
  },
  {
    id: 'hands-on',
    who: 'Played by Heracles, known for twelve labours, not lectures.',
    name: 'Hands-on',
    line: 'Learn by doing: short tasks, debugging and practice over long explanations.',
    say: '“Before I explain anything, move the slider and watch the colour change.”',
  },
  {
    id: 'feynman',
    who: 'Played by Homer, who taught a whole world by retelling stories.',
    name: 'Feynman technique',
    line: 'You explain each idea in plain words to a classmate who missed the lesson.',
    say: '“Your friend missed today. Explain scattering to them in three sentences.”',
  },
  {
    id: 'spot-the-mistake',
    who: 'Played by Chrysippus, the logician who hunted for flaws in arguments.',
    name: 'Spot the mistake',
    line: 'Each step shows a worked solution with an error planted in it, sometimes none, for you to find.',
    say: '“One line of this solution is wrong. Which one, and why?”',
  },
]

// ---------- a marble texture, painted once ----------
function marbleTexture() {
  const W = 512
  const H = 1024
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const img = g.createImageData(W, H)
  // value noise
  const P = new Uint8Array(512)
  for (let i = 0; i < 256; i++) P[i] = i
  for (let i = 255; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
    ;[P[i], P[j]] = [P[j], P[i]]
  }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i]
  const fade = (t) => t * t * (3 - 2 * t)
  const hash = (x, y) => P[(P[x & 255] + y) & 255] / 255
  const noise = (x, y) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = fade(x - xi)
    const yf = fade(y - yi)
    const a = hash(xi, yi)
    const b = hash(xi + 1, yi)
    const cc = hash(xi, yi + 1)
    const d = hash(xi + 1, yi + 1)
    return a + (b - a) * xf + (cc - a) * yf + (a - b - cc + d) * xf * yf
  }
  const fbm = (x, y) => {
    let v = 0
    let amp = 0.5
    for (let o = 0; o < 5; o++) {
      v += amp * noise(x, y)
      x *= 2
      y *= 2
      amp *= 0.5
    }
    return v
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = fbm(x / 90, y / 90)
      const vein = Math.abs(Math.sin((x * 0.012 + y * 0.02 + n * 6) * Math.PI))
      const v = Math.pow(vein, 0.18)
      const base = 232 + fbm(x / 30, y / 30) * 18
      const k = base * (0.82 + 0.18 * v)
      const i = (y * W + x) * 4
      img.data[i] = k
      img.data[i + 1] = k * 0.985
      img.data[i + 2] = k * 0.96
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  return tex
}

// The busts are modelled in millimetres and exported in metres; this makes the heads about
// 0.8 scene units wide. Every bust shares it, so the set stays matched.
const BUST_SCALE = 13

// ---------- a stand-in bust, turned on a lathe ----------
function standInBust(i) {
  // A classical bust profile (radius, height), varied a little per figure.
  const k = 1 + ((i % 3) - 1) * 0.06
  const pts = [
    [0.0, 0.0],
    [0.62, 0.0],
    [0.62, 0.08],
    [0.5, 0.14],
    [0.46, 0.22],
    [0.56, 0.3],
    [0.74 * k, 0.48],
    [0.8 * k, 0.72],
    [0.66 * k, 0.98],
    [0.3, 1.1],
    [0.22, 1.22],
    [0.24, 1.34],
    [0.36, 1.48],
    [0.4, 1.66],
    [0.36, 1.86],
    [0.22, 1.98],
    [0.0, 2.02],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const geo = new THREE.LatheGeometry(pts, 72)
  geo.computeVertexNormals()
  return geo
}

export function initPersonas(section) {
  const canvas = section.querySelector('.hall-canvas')
  const hits = section.querySelector('.hall-hits')
  const card = section.querySelector('.persona-card')
  const nameEl = card.querySelector('.persona-name')
  const lineEl = card.querySelector('.persona-line')
  const tryEl = card.querySelector('.persona-try')
  const whoEl = card.querySelector('.persona-who')

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.25

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100)
  camera.position.set(0, 2.1, 15)
  camera.lookAt(0, 1.2, 0)

  scene.add(new THREE.HemisphereLight(0xb9b0ff, 0x120f22, 0.35))
  const key = new THREE.DirectionalLight(0xfff1de, 2.2)
  key.position.set(-5, 8, 6)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -9
  key.shadow.camera.right = 9
  key.shadow.camera.top = 6
  key.shadow.camera.bottom = -3
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x9d8cff, 2.6)
  rim.position.set(4, 4, -6)
  scene.add(rim)
  const spot = new THREE.SpotLight(0xd9d0ff, 0, 14, 0.38, 0.6, 1.2)
  spot.position.set(0, 8, 5)
  scene.add(spot, spot.target)

  // floor that catches the shadows and fades into the page
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(14, 64),
    new THREE.ShadowMaterial({ color: 0x05030f, opacity: 0.45 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const loader = new GLTFLoader().setDRACOLoader(
    new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/')
  )
  const marble = marbleTexture()
  const figures = PERSONAS.map((p, i) => {
    const group = new THREE.Group()
    const mat = new THREE.MeshPhysicalMaterial({
      map: marble,
      roughness: 0.38,
      clearcoat: 0.3,
      clearcoatRoughness: 0.5,
      sheen: 0.4,
      sheenColor: new THREE.Color(0xc8beff),
    })
    // plinth
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x2a2640, roughness: 0.6, metalness: 0.05 })
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.1, 1.25), plinthMat)
    plinth.position.y = 0.55
    plinth.castShadow = plinth.receiveShadow = true
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 1.4), plinthMat)
    cap.position.y = 1.14
    const bust = new THREE.Mesh(standInBust(i), mat)
    bust.position.y = 1.18
    bust.castShadow = true
    const turn = new THREE.Group()
    turn.add(bust)
    group.add(plinth, cap, turn)
    scene.add(group)

    // Swap in the scanned bust when its file is there.
    loader.load(
      `assets/busts/${p.id}.glb`,
      (gltf) => {
        const model = gltf.scene
        fig.mats = []
        model.traverse((o) => {
          if (!o.isMesh) return
          o.castShadow = true
          o.material = mat.clone()
          fig.mats.push(o.material)
        })
        // The socle's axis is the model's origin and its base is at y = 0.
        model.scale.setScalar(BUST_SCALE)
        model.position.y = 1.18
        turn.remove(bust)
        turn.add(model)
      },
      undefined,
      (err) => {
        // Couldn't read it: keep the stand-in.
        console.warn(`marble hall: ${p.id}`, err)
      }
    )

    const fig = { p, group, turn, mats: [mat], plinthMat, light: 1, lift: 0, yaw: 0, phase: Math.random() * 6 }
    return fig
  })

  // One button per figure, for the keyboard and screen readers; it follows its figure on screen so
  // the focus ring sits around it. The pointer is handled by pick() below instead.
  const buttons = figures.map((f, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'listitem')
    b.setAttribute('aria-label', `${f.p.name}: ${f.p.line}`)
    b.addEventListener('focus', () => focus(i))
    b.addEventListener('blur', () => focus(-1))
    b.addEventListener('click', () => focus(i))
    hits.appendChild(b)
    return b
  })
  hits.style.display = 'block'

  // Each figure's area on screen, as it is drawn now (`live`) and from the resting view (`still`),
  // refreshed every frame. The chosen figure keeps hold while the pointer is anywhere from where it
  // stood to where it is drawn now (the camera slides it towards the middle as it eases in, and the
  // pointer follows it there); another figure takes over only once the pointer is over where that
  // one is drawn and outside that stretch.
  const live = figures.map(() => ({ x0: 0, x1: 0, y0: 0, y1: 0 }))
  const still = figures.map(() => ({ x0: 0, x1: 0, y0: 0, y1: 0 }))
  const inside = (r, x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1
  const span = { x0: 0, x1: 0, y0: 0, y1: 0 }
  function pick(x, y) {
    if (active >= 0) {
      const a = live[active]
      const b = still[active]
      span.x0 = Math.min(a.x0, b.x0)
      span.x1 = Math.max(a.x1, b.x1)
      span.y0 = Math.min(a.y0, b.y0)
      span.y1 = Math.max(a.y1, b.y1)
      if (inside(span, x, y)) return active
    }
    let best = -1
    let bestD = Infinity
    live.forEach((r, i) => {
      if (!inside(r, x, y)) return
      const d = Math.abs(x - (r.x0 + r.x1) / 2)
      if (d < bestD) [best, bestD] = [i, d]
    })
    return best
  }
  function pointAt(e, now) {
    const box = hits.getBoundingClientRect()
    const i = pick(e.clientX - box.left, e.clientY - box.top)
    if (i === active) clearTimeout(leaveTimer)
    else if (i >= 0) focus(i)
    else if (now) focus(-1)
    else focusLater(-1)
  }
  hits.addEventListener('pointermove', (e) => pointAt(e, false))
  hits.addEventListener('pointerdown', (e) => pointAt(e, true))
  hits.addEventListener('pointerleave', () => focusLater(-1))

  let active = -1
  // Leaving a figure waits a moment, so sliding across to the next one doesn't swing the camera
  // back out and in again.
  let leaveTimer = 0
  function focusLater(i) {
    clearTimeout(leaveTimer)
    leaveTimer = setTimeout(() => focus(i), 140)
  }
  function focus(i) {
    clearTimeout(leaveTimer)
    active = i
    section.classList.toggle('focusing', i >= 0)
    if (i >= 0) {
      const p = figures[i].p
      nameEl.textContent = p.name
      lineEl.textContent = p.line
      tryEl.textContent = p.say
      whoEl.textContent = p.who
    }
    card.classList.toggle('show', i >= 0)
  }

  // Where the camera rests with nothing chosen.
  const rest = { pos: new THREE.Vector3(), look: new THREE.Vector3() }
  const restCam = camera.clone()
  const look = new THREE.Vector3()
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function layout() {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    narrow = w < 820
    // Narrow screens stand the figures in rows, seen from above: three across, or two on a phone.
    const cols = w < 520 ? 2 : 3
    const rows = 6 / cols
    figures.forEach((f, i) => {
      if (narrow) {
        const col = i % cols
        const row = (i / cols) | 0
        f.group.position.set((col - (cols - 1) / 2) * 2.75, 0, (row - (rows - 1) / 2) * -(cols === 2 ? 4.4 : 3.8))
      } else {
        const x = (i - 2.5) * 2.75
        f.group.position.set(x, 0, -Math.pow(x / 6.9, 2) * 2.2)
      }
    })
    // Pull the camera back until every figure fits across the screen.
    const needed = narrow ? cols * 2.75 + 0.8 : 16.6
    const dist = needed / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.aspect
    // seen steeply from above on narrow screens, so each row clears the one in front
    const far = Math.max(narrow ? 14 : 14.5, dist)
    rest.pos.set(0, narrow ? far * 0.78 : 2.5, far)
    rest.look.set(0, narrow ? 0.9 : 0.6, 0)
    restCam.aspect = camera.aspect
    restCam.position.copy(rest.pos)
    restCam.lookAt(rest.look)
    restCam.updateProjectionMatrix()
    restCam.updateMatrixWorld()
    aims.clear()
    if (!started) {
      camera.position.copy(rest.pos)
      look.copy(rest.look)
    }
    camera.updateProjectionMatrix()
  }
  let started = false
  let narrow = false
  // On a narrow screen the card covers the lower half, so aim the camera to put the chosen head
  // at a fixed height in the upper part (found once per figure by halving, then remembered).
  const aimCam = camera.clone()
  const aims = new Map()
  const head = new THREE.Vector3()
  function aimAbove(i, from, to) {
    if (!aims.has(i)) {
      const p = figures[i].group.position
      head.set(p.x, 2.1, p.z)
      aimCam.aspect = camera.aspect
      aimCam.updateProjectionMatrix()
      aimCam.position.copy(from)
      let lo = -2
      let hi = 8
      for (let n = 0; n < 24; n++) {
        const mid = (lo + hi) / 2
        aimCam.lookAt(p.x * 0.6, 2.1 - mid, p.z)
        aimCam.updateMatrixWorld()
        if (v.copy(head).project(aimCam).y < 0.42) lo = mid
        else hi = mid
      }
      aims.set(i, new THREE.Vector3(p.x * 0.6, 2.1 - lo, p.z))
    }
    return to.copy(aims.get(i))
  }
  layout()
  started = true
  new ResizeObserver(layout).observe(canvas)
  const camTo = new THREE.Vector3()
  const lookTo = new THREE.Vector3()

  const v = new THREE.Vector3()
  const dim = new THREE.Color()
  // The screen box around a figure (half the spacing to each side, floor to above the head).
  function area(f, cam, r) {
    const p = f.group.position
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const sx = (x, y) => {
      v.set(x, y, p.z).project(cam)
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h]
    }
    const [l] = sx(p.x - 1.375, 1.6)
    const [rr] = sx(p.x + 1.375, 1.6)
    const [, top] = sx(p.x, 3.4)
    const [, bottom] = sx(p.x, 0)
    r.x0 = l
    r.x1 = rr
    r.y0 = top
    r.y1 = bottom
  }
  let visible = true
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(section)

  const clock = new THREE.Clock()
  renderer.setAnimationLoop(() => {
    if (!visible) return
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = clock.elapsedTime
    const k = 1 - Math.exp(-dt * 9) // spring-ish smoothing

    figures.forEach((f, i) => {
      const on = active === i
      const target = active < 0 ? 1 : on ? 1.1 : 0.05
      f.light += (target - f.light) * k
      f.lift += ((on ? 0.12 : 0) - f.lift) * k
      // Idle sway; the focused figure turns to face you.
      const idle = Math.sin(t * 0.4 + f.phase) * (f.p.sway ?? 0.28)
      f.yaw += ((on ? 0 : idle) - f.yaw) * k * 0.6
      f.turn.rotation.y = (f.p.face ?? 0) + f.yaw + (i - 2.5) * -0.08
      f.turn.position.y = f.lift
      dim.setScalar(f.light)
      f.mats.forEach((m) => {
        m.color.copy(dim)
        m.envMapIntensity = f.light
        m.specularIntensity = Math.min(1, f.light)
        m.sheen = 0.4 * f.light
        m.clearcoat = 0.3 * f.light
      })
      f.plinthMat.color.setRGB(0.045 * f.light, 0.04 * f.light, 0.075 * f.light)

      // its area on screen, now and at rest; the button follows the drawn one
      area(f, camera, live[i])
      area(f, restCam, still[i])
      const r = live[i]
      buttons[i].style.cssText = `position:absolute;pointer-events:none;left:${r.x0}px;top:${r.y0}px;width:${r.x1 - r.x0}px;height:${r.y1 - r.y0}px`
    })

    const f = figures[active]
    // The chosen figure: ease the camera partway over and in towards its face.
    camTo.copy(rest.pos)
    lookTo.copy(rest.look)
    if (f && !reduceMotion.matches) {
      const p = f.group.position
      if (narrow) {
        // seen from high above: move straight towards the head
        camTo.lerp(lookTo.set(p.x, 1.9, p.z), 0.45)
        aimAbove(active, camTo, lookTo)
      } else {
        camTo.x += p.x * 0.62
        camTo.y -= 0.4
        camTo.z += (p.z + 1.5 - camTo.z) * 0.42
        lookTo.set(rest.look.x + (p.x - rest.look.x) * 0.8, rest.look.y + 0.8, rest.look.z + (p.z - rest.look.z) * 0.8)
      }
    }
    const kc = reduceMotion.matches ? 1 : 1 - Math.exp(-dt * 3.2) // slower and softer than the lights
    camera.position.lerp(camTo, kc)
    look.lerp(lookTo, kc)
    camera.lookAt(look)
    spot.intensity += ((f ? 60 : 0) - spot.intensity) * k
    if (f) {
      spot.position.set(f.group.position.x, 8, f.group.position.z + 4)
      spot.target.position.set(f.group.position.x, 1.6, f.group.position.z)
    }
    renderer.render(scene, camera)
  })
}
