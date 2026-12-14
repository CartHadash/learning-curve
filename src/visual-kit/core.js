/*
 * The frame every visual is built on (visual skills design 2026-12-10, §4). A page calls
 * visual({...}) once; this file owns its steps, controls, readout and redrawing, and the hook the
 * hidden check drives. It is copied into each page when the page is built, so a later change here
 * never reaches a visual in an old lesson.
 *
 * `LC` is shared with the other kit files: LC.words (the app's words), LC.parts (what `ui` can
 * draw), and LC.ask (predict and check).
 */
;(() => {
  'use strict'
  const LC = window.LC
  const MAX_STEPS = 40
  const PLAY_MS = 1600

  const errors = []
  const note = (e) => {
    const text = String((e && e.message) || e)
    if (!errors.includes(text)) errors.push(text)
  }
  window.addEventListener('error', (e) => note(e.error || e.message))
  window.addEventListener('unhandledrejection', (e) => note(e.reason))

  // ---------- Small helpers the kit files share ----------

  LC.parts = {}
  LC.el = (tag, className, text) => {
    const e = document.createElement(tag)
    if (className) e.className = className
    if (text !== undefined) e.textContent = text
    return e
  }
  LC.svg = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const k in attrs) e.setAttribute(k, attrs[k])
    return e
  }
  LC.button = (label, onClick, className) => {
    const b = LC.el('button', 'lc-btn' + (className ? ' ' + className : ''), label)
    b.type = 'button'
    b.addEventListener('click', onClick)
    return b
  }
  /** Plain text in which `backticks` mark code. Never HTML. */
  LC.rich = (host, text) => {
    const value = text === undefined || text === null ? '' : String(text)
    if (host.lcText === value) return
    host.lcText = value
    host.replaceChildren(
      ...value.split('`').map((bit, i, all) => {
        // A lone backtick at the end opens nothing.
        if (i % 2 === 0) return document.createTextNode(bit)
        if (i === all.length - 1) return document.createTextNode('`' + bit)
        return LC.el('code', '', bit)
      })
    )
  }
  let ids = 0
  LC.id = () => 'lc-' + ++ids

  // ---------- Sand: the app's fill, the same recipe as src/shared/sand.ts ----------

  const TILE = 160
  /** The grains of the three tiles, thin to dense. */
  LC.sandGrains = (amount) => {
    let seed = 11
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    return [0.03, 0.085, 0.2].map((density) => {
      const grains = []
      const n = Math.round(TILE * TILE * density * (amount === undefined ? 1 : amount))
      for (let i = 0; i < n; i++) {
        const x = rnd() * TILE
        const y = rnd() * TILE
        grains.push({ x, y, r: 0.55 + rnd() * 0.75 })
      }
      return grains
    })
  }
  /** Paints the tiles once and keeps them as --sand-1 to --sand-3. With no canvas a fill is solid. */
  LC.sand = (amount) => {
    if (typeof window.CanvasRenderingContext2D !== 'function') return
    const far = (v, r) => (v < r ? [0, TILE] : v > TILE - r ? [0, -TILE] : [0])
    LC.sandGrains(amount).forEach((grains, i) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = TILE * 2
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.scale(2, 2)
      for (const g of grains) {
        // A grain on an edge is drawn again on the far side, so the tile repeats without a seam.
        for (const dx of far(g.x, g.r)) {
          for (const dy of far(g.y, g.r)) {
            ctx.beginPath()
            ctx.arc(g.x + dx, g.y + dy, g.r, 0, 7)
            ctx.fill()
          }
        }
      }
      document.documentElement.style.setProperty(
        '--sand-' + (i + 1),
        'url(' + canvas.toDataURL() + ')'
      )
    })
  }

  // ---------- The learner's look ("Your look" in Settings, Appearance) ----------

  /** The text fonts, by the same names and families as TEXT_FONTS in src/shared/look.ts. */
  const FONTS = {
    golos: "'Golos Text Variable', -apple-system, system-ui, sans-serif",
    plex: "'IBM Plex Sans', -apple-system, system-ui, sans-serif",
    literata: "'Literata Variable', 'Iowan Old Style', Georgia, serif",
    system: '-apple-system, system-ui, sans-serif'
  }
  const within = (v, min, max) => typeof v === 'number' && isFinite(v) && v >= min && v <= max
  let sand = null
  /**
   * Takes the look the app sends: two hues, a strength, a text font by name and a sand amount.
   * Anything that is not a number in range or a name from the list above is left as it was.
   */
  LC.look = (o) => {
    if (!o || typeof o !== 'object') return
    const root = document.documentElement.style
    if (within(o.h1, 0, 360)) root.setProperty('--look-h1', String(o.h1))
    if (within(o.h2, 0, 360)) root.setProperty('--look-h2', String(o.h2))
    if (within(o.k, 0, 1)) root.setProperty('--look-k', String(o.k))
    if (typeof o.text === 'string' && Object.prototype.hasOwnProperty.call(FONTS, o.text)) {
      root.setProperty('--font', FONTS[o.text])
    }
    if (within(o.sand, 0.2, 3) && o.sand !== sand) {
      sand = o.sand
      LC.sand(sand)
    }
  }
  // The page is told the look as it is served, and again whenever the learner changes it.
  LC.look(window.LC_LOOK)
  if (sand === null) {
    sand = 1
    LC.sand(sand)
  }
  window.addEventListener('message', (e) => {
    if (e.source === window.parent && e.data && e.data.type === 'lc-look') LC.look(e.data.look)
  })

  LC.parts.text = (host) => {
    host.classList.add('lc-text')
    return { update: (text) => LC.rich(host, text) }
  }
  LC.parts.box = (host) => ({ update: (fn, state) => fn(host, state) })

  /** Tells the lesson how tall the page is, so its frame fits. */
  function tellHeight(main) {
    if (typeof ResizeObserver === 'undefined') return
    let told = 0
    new ResizeObserver(() => {
      const height = Math.ceil(main.getBoundingClientRect().height)
      if (height === told) return
      told = height
      window.parent.postMessage({ type: 'lc-visual-height', height }, '*')
    }).observe(main)
  }

  // ---------- The page ----------

  const probe = {
    ready: false,
    steps: 0,
    controls: [],
    errors,
    set: () => {},
    goto: () => {},
    reset: () => {},
    reveal: () => {},
    parts: () => 0,
    runTests: () => []
  }
  window.__visual = probe

  window.visual = (def) => {
    for (const k of ['compute', 'draw'])
      if (typeof def[k] !== 'function') throw new Error('visual() needs a ' + k + ' function')

    const params = def.params || {}
    const first = {}
    for (const name in params) first[name] = params[name].value
    let values = { ...first }
    let step = 0
    let steps = []
    let state
    let playing = null

    // ----- Elements -----
    const main = LC.el('main', 'lc')
    const bar = LC.el('div', 'lc-bar')
    const say = LC.el('p', 'lc-say')
    say.setAttribute('role', 'status')
    const askHost = LC.el('div', 'lc-ask')
    askHost.hidden = true
    const controls = LC.el('div', 'lc-controls')
    const stage = LC.el('div', 'lc-stage' + (def.layout === 'side' ? ' lc-side' : ''))
    const readout = LC.el('dl', 'lc-readout')

    const back = LC.button(LC.words.back, () => move(step - 1))
    const next = LC.button(LC.words.next, () => move(step + 1), 'lc-strong')
    const play = LC.button(LC.words.play, () => (playing ? stop() : start()))
    const where = LC.el('span', 'lc-where')
    const nav = LC.el('div', 'lc-nav')
    nav.append(back, next, play, where)
    const reset = LC.button(LC.words.reset, () => resetAll(), 'lc-quiet')
    bar.append(nav, reset)
    const trouble = LC.el('p', 'lc-trouble', LC.words.cant_show)
    trouble.setAttribute('role', 'status')
    trouble.hidden = true
    main.append(bar, say, controls, askHost, trouble, stage, readout)
    document.body.append(main)
    tellHeight(main)

    // ----- Controls -----
    const widgets = {}
    for (const name in params) {
      const w = makeControl(params[name], (v) => {
        stop()
        values[name] = v
        render()
      })
      widgets[name] = w
      controls.append(w.host)
      probe.controls.push({ name, values: w.tries })
    }
    controls.hidden = !controls.childElementCount
    bar.hidden = !def.steps
    if (!def.steps) controls.append(reset)

    // ----- Steps -----
    const readSteps = () => {
      const all = (typeof def.steps === 'function' ? def.steps({ ...values }) : def.steps) || []
      if (all.length > MAX_STEPS)
        throw new Error('There are ' + all.length + ' steps; the most is ' + MAX_STEPS)
      steps = all
      step = Math.max(0, Math.min(step, steps.length - 1))
      probe.steps = steps.length
    }
    /** Only names some step sets follow the steps; the rest stay as the learner left them. */
    const applySets = () => {
      for (const s of steps) for (const k in s.set || {}) values[k] = first[k]
      for (const s of steps.slice(0, step + 1)) Object.assign(values, s.set)
    }
    const go = (i) => {
      step = Math.max(0, Math.min(i, steps.length - 1))
      applySets()
      render()
    }
    const move = (i) => {
      stop()
      go(i)
    }
    const stop = () => {
      if (playing) window.clearTimeout(playing)
      playing = null
      play.textContent = LC.words.play
    }
    const tick = () => {
      go(step + 1)
      // A question is there to be answered before the next step gives it away.
      if (step >= steps.length - 1 || ui.asking) stop()
      else playing = window.setTimeout(tick, PLAY_MS)
    }
    const start = () => {
      if (step >= steps.length - 1) go(0)
      if (ui.asking) return
      playing = window.setTimeout(tick, PLAY_MS)
      play.textContent = LC.words.pause
    }
    const resetAll = () => {
      stop()
      values = { ...first }
      step = 0
      if (LC.ask) LC.ask.restart()
      render()
    }

    // ----- Drawing -----
    const shown = new Map()
    let drawn
    const ui = { asking: false }
    for (const kind in LC.parts)
      ui[kind] = (id, data) => {
        const key = kind + ':' + id
        if (drawn.has(key)) throw new Error('Two parts are called "' + id + '"')
        let part = shown.get(key)
        if (!part) {
          const host = LC.el('div', 'lc-part')
          host.dataset.part = id
          part = { host, kind, id, ...LC.parts[kind](host) }
          shown.set(key, part)
        }
        // Parts sit in the order they are drawn; one already in place is left alone.
        const at = stage.children[drawn.size]
        if (at !== part.host) stage.insertBefore(part.host, at || null)
        drawn.add(key)
        part.update(data, state, ui)
      }

    const compute = (p, i) => def.compute({ ...first, ...p }, i === undefined ? 0 : i)

    const render = () => {
      let fine = true
      try {
        readSteps()
        state = def.compute({ ...values }, step)
        ui.asking = LC.ask ? LC.ask.update(askHost, ctx()) : false
        drawn = new Set()
        def.draw(ui, state, { ...values }, step)
        for (const [key, part] of [...shown])
          if (!drawn.has(key)) {
            part.host.remove()
            shown.delete(key)
          }
        if (LC.ask) LC.ask.attach((id) => shown.get('grid:' + id))
        drawReadout()
      } catch (e) {
        note(e)
        fine = false
      }
      // What was drawn before belongs to another setting, so it must not stay up.
      trouble.hidden = fine
      stage.hidden = !fine
      if (!fine) for (const part of [readout, askHost]) part.hidden = true
      for (const name in widgets) widgets[name].show(values[name])
      nav.hidden = !steps.length || !fine
      say.hidden = nav.hidden
      if (say.hidden) return
      LC.rich(say, steps[step].say)
      where.textContent = step + 1 + ' / ' + steps.length
      back.disabled = step === 0
      next.disabled = step === steps.length - 1
      play.disabled = ui.asking
    }
    const ctx = () => ({ def, state, values: { ...values }, step, render })

    const drawReadout = () => {
      // The numbers would give a prediction away.
      const rows = def.readout && !ui.asking ? def.readout(state, { ...values }) : []
      readout.hidden = !rows.length
      const text = JSON.stringify(rows)
      if (readout.lcText === text) return
      readout.lcText = text
      readout.replaceChildren(
        ...rows.map(([label, value]) => {
          const row = LC.el('div')
          const dt = LC.el('dt')
          const dd = LC.el('dd')
          LC.rich(dt, label)
          LC.rich(dd, value)
          row.append(dt, dd)
          return row
        })
      )
    }

    // ----- The hook for the hidden check -----
    probe.set = (name, v) => {
      values[name] = v
      render()
    }
    probe.goto = (i) => move(i)
    probe.reset = resetAll
    probe.reveal = () => {
      if (LC.ask) LC.ask.reveal(def)
      render()
    }
    probe.parts = () => shown.size
    probe.runTests = () =>
      (def.tests || []).map((t) => {
        try {
          return { fact: String(t.fact), ok: t.run(compute) === true }
        } catch (e) {
          return { fact: String(t.fact), ok: false, error: String((e && e.message) || e) }
        }
      })

    readSteps()
    applySets()
    render()
    probe.ready = true
  }

  // ---------- Controls: each gives { host, show(value), tries } ----------

  function makeControl(p, change) {
    if (p.type === 'slider') return slider(p, change)
    if (p.type === 'switch') return toggle(p, change)
    if (p.type === 'choice') return choice(p, change)
    throw new Error('There is no control of type "' + p.type + '"')
  }

  function slider(p, change) {
    const host = LC.el('div', 'lc-slider')
    const input = LC.el('input')
    input.type = 'range'
    input.id = LC.id()
    input.min = p.min
    input.max = p.max
    input.step = p.step === undefined ? 1 : p.step
    const label = LC.el('label')
    label.htmlFor = input.id
    LC.rich(label, p.label)
    const out = LC.el('output')
    out.htmlFor = input.id
    const words = (v) => String(p.format ? p.format(v) : v)
    input.addEventListener('input', () => change(Number(input.value)))
    // The track, as in the app: a thin line, ink up to a round handle that glides to its place.
    const track = LC.el('span', 'lc-track')
    const rail = LC.el('i', 'lc-rail')
    rail.append(LC.el('i', 'lc-fill'))
    track.append(rail, input, LC.el('i', 'lc-thumb'))
    host.append(label, track, out)
    return {
      host,
      tries: [p.min, p.max],
      show: (v) => {
        if (Number(input.value) !== v) input.value = v
        const span = p.max - p.min
        track.style.setProperty('--p', span > 0 ? Math.min(1, Math.max(0, (v - p.min) / span)) : 0)
        out.textContent = words(v)
        if (p.format) input.setAttribute('aria-valuetext', words(v))
      }
    }
  }

  function toggle(p, change) {
    const host = LC.el('div', 'lc-switch')
    const input = LC.el('input')
    input.type = 'checkbox'
    input.id = LC.id()
    input.setAttribute('role', 'switch')
    const label = LC.el('label')
    label.htmlFor = input.id
    LC.rich(label, p.label)
    input.addEventListener('change', () => change(input.checked))
    host.append(input, label)
    return { host, tries: [false, true], show: (v) => (input.checked = v === true) }
  }

  function choice(p, change) {
    const options = p.options.map((o) => (Array.isArray(o) ? o : [o, String(o)]))
    const host = LC.el('fieldset', 'lc-choice')
    const legend = LC.el('legend')
    LC.rich(legend, p.label)
    const row = LC.el('div', 'lc-options')
    host.append(legend, row)
    const name = LC.id()
    const inputs = options.map(([value, text]) => {
      const input = LC.el('input')
      input.type = 'radio'
      input.name = name
      input.id = LC.id()
      const label = LC.el('label')
      label.htmlFor = input.id
      LC.rich(label, text)
      input.addEventListener('change', () => input.checked && change(value))
      row.append(input, label)
      return input
    })
    return {
      host,
      tries: options.map(([value]) => value),
      show: (v) => inputs.forEach((input, i) => (input.checked = options[i][0] === v))
    }
  }
})()
