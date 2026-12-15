// Learning Curve landing page: smooth scrolling and the scroll-driven scenes.
// Each tall `.scene` holds a sticky full-screen `.stage`; a scene's progress runs from 0 (its top
// reaches the top of the window) to 1 (its stage is about to scroll away). Every scene draws itself
// from that one number, so scrolling back plays everything in reverse.
import Lenis from 'lenis'
import { initGraph } from './graph.js'

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
// Where `p` sits between `a` and `b`, as 0..1.
const span = (p, a, b) => clamp((p - a) / (b - a))
const easeOut = (t) => 1 - Math.pow(1 - t, 3)
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 })
document.querySelectorAll('a[href^="#"]').forEach((a) =>
  a.addEventListener('click', (e) => {
    const target = document.querySelector(a.getAttribute('href'))
    if (!target) return
    e.preventDefault()
    lenis.scrollTo(target, { duration: 1.6 })
  })
)

const scenes = {}
const progressOf = (el) => {
  const r = el.getBoundingClientRect()
  const run = r.height - innerHeight
  return run <= 0 ? 0 : clamp(-r.top / run)
}

// ---------- 1. hero ----------
{
  const el = document.querySelector('[data-scene="hero"]')
  const line = el.querySelector('.hero-curve-line')
  const ball = el.querySelector('.hero-ball')
  const copy = el.querySelector('.hero-copy')
  const glow = el.querySelector('.hero-glow')
  const hint = el.querySelector('.scroll-hint')
  const len = line.getTotalLength()
  line.style.strokeDasharray = `${len}`
  scenes.hero = (p) => {
    const t = 0.06 + 0.94 * easeInOut(span(p, 0, 0.9))
    line.style.strokeDashoffset = `${len * (1 - t)}`
    const pt = line.getPointAtLength(len * t)
    const sx = innerWidth / 1600
    const sy = innerHeight / 900
    const x = pt.x * sx
    const y = pt.y * sy
    ball.style.transform = `translate(${x}px, ${y}px) scale(${1 + 0.4 * t})`
    glow.style.setProperty('--gx', `${(x / innerWidth) * 100}%`)
    glow.style.setProperty('--gy', `${(y / innerHeight) * 100}%`)
    const c = span(p, 0.04, 0.5)
    copy.style.opacity = `${1 - c}`
    copy.style.transform = `translateY(${-c * 90}px) scale(${1 - c * 0.06})`
    copy.style.filter = c > 0 ? `blur(${c * 10}px)` : ''
    hint.style.opacity = `${1 - span(p, 0, 0.08)}`
  }
}

// ---------- 2. wall of text becomes steps ----------
{
  const el = document.querySelector('[data-scene="wall"]')
  const wall = el.querySelector('.wall-text')
  const frame = el.querySelector('.wall-frame')
  const steps = [...el.querySelectorAll('.wall-steps li')]
  const chat = [
    ['you', 'why is the sky blue?'],
    ['ai', "Great question! The blue colour of the sky is caused by a phenomenon known as Rayleigh scattering, which describes how electromagnetic radiation interacts with particles that are much smaller than its wavelength. To understand this fully, it helps to first consider the nature of sunlight itself, which, although it appears white, is in fact composed of a continuous spectrum of wavelengths spanning roughly 380 to 750 nanometres, each corresponding to a different perceived colour."],
    ['ai', "When this light enters the Earth's atmosphere, it encounters nitrogen and oxygen molecules. These molecules have electron clouds that oscillate in response to the incoming electric field, effectively becoming tiny dipole antennas that re-radiate light in many directions. The intensity of this re-radiated light scales with the inverse fourth power of the wavelength, which means that shorter wavelengths are scattered far more strongly than longer ones. Blue light at around 450 nm is therefore scattered roughly 5.5 times more than red light at around 700 nm."],
    ['ai', "You might reasonably ask why the sky is not violet, given that violet light has an even shorter wavelength. There are several contributing factors. First, the solar spectrum contains less violet than blue to begin with. Second, some violet light is absorbed high in the atmosphere. Third, and perhaps most importantly, the human eye has three types of cone cells whose sensitivities overlap, and the combined response to the scattered spectrum is perceived as a sky blue rather than violet."],
    ['ai', "This same principle explains the reds and oranges of sunrise and sunset. When the sun is low on the horizon, its light travels through a much greater thickness of atmosphere before reaching you. Along this longer path most of the blue light is scattered out of the direct beam, leaving the longer red and orange wavelengths to dominate. Clouds, by contrast, appear white because their water droplets are comparable in size to the wavelengths of visible light, a regime described by Mie scattering, which scatters all wavelengths roughly equally."],
    ['you', 'wait, what was the first part again?'],
    ['ai', "Of course! To recap: sunlight contains all colours. The atmosphere scatters shorter wavelengths more strongly due to Rayleigh scattering, which scales as one over the wavelength to the fourth power. Blue is scattered more than red, and for reasons involving the solar spectrum, absorption and human colour vision, we perceive the result as blue. Would you like me to go deeper into the mathematics of dipole radiation, the history of Lord Rayleigh's work, or the differences between Rayleigh and Mie scattering?"],
    ['you', "ok… I think so? I'll come back to this later"],
  ]
  wall.innerHTML = chat
    .map(([who, text]) => `<p class="${who === 'you' ? 'you' : ''}">${text}</p>`)
    .join('')
  scenes.wall = (p) => {
    const run = Math.max(0, wall.scrollHeight - frame.clientHeight * 0.75)
    const s = easeInOut(span(p, 0.02, 0.42))
    const squash = span(p, 0.4, 0.56)
    wall.style.transform = `translateY(${-run * s}px) scale(${1 - squash * 0.08})`
    wall.style.opacity = `${1 - squash}`
    wall.style.filter = squash > 0 ? `blur(${squash * 12}px)` : ''
    el.classList.toggle('flipped', p > 0.48)
    steps.forEach((li, i) => {
      const t = easeOut(span(p, 0.5 + i * 0.045, 0.62 + i * 0.045))
      li.style.opacity = `${t}`
      li.style.transform = `translateY(${(1 - t) * 24}px) scale(${0.97 + 0.03 * t})`
      li.querySelector('.tick').classList.toggle('on', p > 0.74 + i * 0.04)
    })
  }
}

// ---------- 3. the window rolls out to fill the screen ----------
{
  const el = document.querySelector('[data-scene="app"]')
  const win = el.querySelector('.win')
  const lead = el.querySelector('.app-lead')
  // The window's corner controls would end up under the page's own logo and GitHub link.
  const corners = el.querySelectorAll('.win-bar i, .win-time')
  const [start, probe, step, check] = el.querySelectorAll('.pane')
  const typed = el.querySelector('.typed')
  const topic = 'Why is the sky blue?'
  const caps = [...el.querySelectorAll('.cap')]
  const lines = [...el.querySelectorAll('.tree-line')]
  const nodes = [...el.querySelectorAll('.tree-nodes circle')]
  const lens = lines.map((l) => l.getTotalLength())
  lines.forEach((l, i) => (l.style.strokeDasharray = `${lens[i]}`))
  // Which nodes light up, and when, as the tree grows during the teaching phase.
  const lightAt = [0.15, 0.55, 0.55, 0.95, 2, 2, 2]

  scenes.app = (p) => {
    const g = easeInOut(span(p, 0.0, 0.24))
    const s = 0.52 + 0.48 * g
    win.style.setProperty('--s', `${s}`)
    win.style.setProperty('--y', `${(1 - g) * 12}vh`)
    win.style.setProperty('--r', `${22 * (1 - g)}px`)
    const l = span(p, 0.02, 0.16)
    lead.style.opacity = `${1 - l}`
    lead.style.transform = `translateY(${-l * 40}px)`
    const fade = `${1 - span(p, 0.08, 0.2)}`
    corners.forEach((c) => (c.style.opacity = fade))

    const phase = p < 0.44 ? 0 : p < 0.72 ? 1 : 2
    typed.textContent = topic.slice(0, Math.round(span(p, 0.06, 0.17) * topic.length))
    start.classList.toggle('show', p <= 0.21)
    probe.classList.toggle('show', p > 0.21 && phase === 0)
    probe.classList.toggle('picked', p > 0.33)
    step.classList.toggle('show', phase === 1)
    check.classList.toggle('show', phase === 2)
    check.classList.toggle('picked', p > 0.84)
    caps.forEach((c, i) => c.classList.toggle('show', p > 0.24 && p < 0.97 && i === phase))

    const t = easeInOut(span(p, 0.44, 0.68))
    lines.forEach((ln, i) => (ln.style.strokeDashoffset = `${lens[i] * (1 - t)}`))
    nodes.forEach((n, i) => {
      n.classList.toggle('lit', t >= lightAt[i] && t < 0.95)
      n.classList.toggle('now', i === 3 && t >= 0.95)
    })
    if (t >= 0.95) nodes.slice(0, 3).forEach((n) => n.classList.add('lit'))
  }
}

// ---------- 5. graph of ideas ----------
{
  const el = document.querySelector('[data-scene="graph"]')
  const lines = [...el.querySelectorAll('.graph-lines span')]
  const draw = initGraph(el.querySelector('.graph-canvas'))
  scenes.graph = (p) => {
    const phase = p < 0.5 ? 0 : p < 0.76 ? 1 : 2
    lines.forEach((s, i) => s.classList.toggle('show', i === phase))
    draw(p)
  }
}

// ---------- 6. tools track moves sideways ----------
{
  const el = document.querySelector('[data-scene="tools"]')
  const track = el.querySelector('.track')
  scenes.tools = (p) => {
    const run = Math.max(0, track.scrollWidth - innerWidth + innerWidth * 0.07)
    track.style.transform = `translateX(${-run * easeInOut(span(p, 0.06, 0.94))}px)`
  }
}

// ---------- 7. words light up ----------
{
  const el = document.querySelector('[data-scene="yours"]')
  const text = el.querySelector('.reveal-text')
  text.innerHTML = text.textContent
    .trim()
    .split(/\s+/)
    .map((w) => `<span class="w">${w}</span> `)
    .join('')
  const words = [...text.querySelectorAll('.w')]
  scenes.yours = (p) => {
    const n = Math.round(span(p, 0.05, 0.75) * words.length)
    words.forEach((w, i) => w.classList.toggle('on', i < n))
    el.classList.toggle('done', p > 0.78)
  }
}

// ---------- the frame loop ----------
const nav = document.querySelector('.nav')
const sceneEls = [...document.querySelectorAll('[data-scene]')]
function frame(time) {
  lenis.raf(time)
  nav.classList.toggle('scrolled', scrollY > innerHeight * 0.4)
  for (const el of sceneEls) {
    const r = el.getBoundingClientRect()
    // Only draw scenes that are on screen (plus a little margin).
    if (r.bottom < -innerHeight * 0.2 || r.top > innerHeight * 1.2) continue
    scenes[el.dataset.scene]?.(progressOf(el))
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

// The marble hall loads three.js, so it starts only when it gets near the screen.
const hall = document.querySelector('.scene-personas')
new IntersectionObserver(
  (entries, obs) => {
    if (!entries.some((e) => e.isIntersecting)) return
    obs.disconnect()
    import('./personas.js').then((m) => m.initPersonas(hall))
  },
  { rootMargin: '100% 0px' }
).observe(hall)
