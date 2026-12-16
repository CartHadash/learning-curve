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
  LC.parts.box = (host) => {
    // The page's own drawing: centred, and as large as the room allows.
    host.classList.add('lc-own')
    return { update: (fn, state) => fn(host, state) }
  }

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

  // ---------- What the learner did, for the tutor ----------

  /*
   * A short summary of this opening of the page: his answers to its questions, the settings he
   * stopped at, how far he stepped and how often he played a watch again. Sent to the lesson a
   * moment after each change, and only once there is something to tell (a page just looked at
   * says nothing). The app checks and cuts it again: this is only a courtesy to keep it small.
   */
  const TELL_MS = 700
  const SETTLE_MS = 450
  const trail = {
    run: 'r' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36),
    asks: [],
    controls: {},
    order: [],
    steps: null,
    replays: 0
  }
  let telling = null
  const short = (v, max) => {
    const s = String(v === undefined || v === null ? '' : v)
    return s.length > max ? s.slice(0, max) : s
  }
  const tell = () => {
    if (window.parent === window) return
    if (telling !== null) window.clearTimeout(telling)
    telling = window.setTimeout(() => {
      telling = null
      const controls = trail.order.map((n) => trail.controls[n]).filter((c) => c.tried.length)
      const steps = trail.steps && trail.steps.reached > 1 ? trail.steps : undefined
      if (!trail.asks.length && !controls.length && !steps && !trail.replays) return
      const activity = { asks: trail.asks, controls, steps, replays: trail.replays }
      window.parent.postMessage({ type: 'lc-visual-activity', run: trail.run, activity }, '*')
    }, TELL_MS)
  }
  const settling = {}
  LC.trail = {
    /** He checked an answer to one of the page's questions, or asked to see it (a = null). */
    ask: (question, a, right) => {
      const q = short(question, 200)
      let entry = trail.asks.find((x) => x.q === q)
      if (!entry) {
        if (trail.asks.length >= 6) return
        entry = { q, tries: [], shown: false }
        trail.asks.push(entry)
      }
      if (a === null) entry.shown = true
      else if (entry.tries.length < 6) entry.tries.push({ a: short(a, 80), right: !!right })
      tell()
    },
    /** A control he moved: counted where he stops, not every value a drag passes. */
    control: (name, label, text, start) => {
      if (settling[name]) window.clearTimeout(settling[name])
      settling[name] = window.setTimeout(() => {
        settling[name] = null
        let c = trail.controls[name]
        if (!c) {
          if (trail.order.length >= 8) return
          c = trail.controls[name] = { name, label: short(label, 60), tried: [], last: '' }
          trail.order.push(name)
        }
        const value = short(text, 24)
        c.last = value
        // Back where it started is no try of its own, but it is where he left it.
        if (value !== start && !c.tried.includes(value) && c.tried.length < 12) c.tried.push(value)
        tell()
      }, SETTLE_MS)
    },
    knows: (name) => Object.prototype.hasOwnProperty.call(trail.controls, name),
    step: (i, of) => {
      const reached = Math.max(trail.steps ? trail.steps.reached : 0, i + 1)
      trail.steps = { reached, of }
      tell()
    },
    replay: () => {
      trail.replays += 1
      tell()
    }
  }

  // ---------- The page ----------

  // Opened over the whole window, the page has room to lay itself out wide (DemoCard asks so).
  if (/[?&]full(&|=|$)/.test(window.location.search))
    document.documentElement.dataset.frame = 'full'

  const probe = {
    ready: false,
    kind: 'hands-on',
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

  /** A hands-on visual is moved by the learner; a watch plays a process by itself. */
  const KINDS = ['hands-on', 'watch']
  /** A watch scene's motion when it doesn't say, and the stillness after it to read its line. */
  const SCENE_MS = 2400
  const HOLD_MS = 1200
  const bounded = (v, min, max, missing) =>
    typeof v === 'number' && isFinite(v) ? Math.min(max, Math.max(min, v)) : missing
  const sceneMs = (s) => bounded(s.ms, 200, 20000, SCENE_MS)
  const holdMs = (s) => bounded(s.hold, 0, 10000, HOLD_MS)
  const sceneLength = (s) => sceneMs(s) + holdMs(s)
  /** A watch starts a moment after it comes into view, so the eye has landed first. */
  const START_MS = 500
  const reduced = () => !!(LC.motion && LC.motion.reduced)

  window.visual = (def) => {
    for (const k of ['compute', 'draw'])
      if (typeof def[k] !== 'function') throw new Error('visual() needs a ' + k + ' function')
    const kind = def.kind === undefined ? 'hands-on' : def.kind
    if (!KINDS.includes(kind))
      throw new Error('A visual\'s kind is "watch" or left out, not "' + kind + '"')
    const watch = kind === 'watch'
    if (watch && def.params && Object.keys(def.params).length)
      throw new Error('A watch has no controls: leave params out')
    if (watch && def.ask && def.ask.length)
      throw new Error('A watch asks nothing: leave ask out and let the lesson ask')
    if (watch && !def.steps)
      throw new Error('A watch needs steps: the scenes it plays, each with say and ms')
    if (def.loop !== undefined && def.loop !== false && !(watch && def.loop === true))
      throw new Error('Only a watch can loop, with loop: true')
    /** A watch that goes round again after its last scene, until it is paused or out of view. */
    const loop = watch && def.loop === true
    probe.kind = kind
    /** How many times a looping watch has gone round since it last started from the beginning. */
    LC.lap = 0

    const params = watch ? {} : def.params || {}
    const first = {}
    for (const name in params) first[name] = params[name].value
    let values = { ...first }
    let step = 0
    let steps = []
    let state
    let playing = null
    /** How far the scene on screen has got, from 0 to 1; a hands-on visual is always at its end. */
    let t = 1

    // ----- Elements -----
    const main = LC.el('main', 'lc')
    main.dataset.kind = kind
    // A still: nothing to move, step through or answer, so over the whole window it stands alone.
    if (!watch && !Object.keys(params).length && !def.steps && !(def.ask && def.ask.length))
      main.dataset.still = ''
    const bar = LC.el('div', 'lc-bar')
    const say = LC.el('p', 'lc-say')
    say.setAttribute('role', 'status')
    const askHost = LC.el('div', 'lc-ask')
    askHost.hidden = true
    // Every control in one place, under the picture, with the numbers they give.
    const dock = LC.el('div', 'lc-dock')
    const controls = LC.el('div', 'lc-controls')
    const stage = LC.el('div', 'lc-stage' + (def.layout === 'side' ? ' lc-side' : ''))
    const readout = LC.el('dl', 'lc-readout')
    dock.append(controls, readout)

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

    // A watch: the picture, its line underneath like a subtitle, then Pause and Replay.
    const player = LC.el('div', 'lc-player')
    const toggle = LC.button(LC.words.play, () => (running ? pause(true) : resume()), 'lc-toggle')
    const replay = LC.button(LC.words.replay, () => again(), 'lc-quiet')
    const progress = LC.el('div', 'lc-progress')
    progress.setAttribute('role', 'progressbar')
    progress.setAttribute('aria-label', LC.words.progress)
    progress.setAttribute('aria-valuemin', '0')
    progress.setAttribute('aria-valuemax', '100')
    player.append(toggle, progress, replay)

    if (watch) main.append(stage, say, readout, player, trouble)
    else main.append(bar, say, askHost, trouble, stage, dock)
    document.body.append(main)
    tellHeight(main)

    // ----- Controls, in their groups -----
    const widgets = {}
    const groups = new Map()
    const groupFor = (name) => {
      const key = name === undefined || name === null ? '' : String(name)
      let body = groups.get(key)
      if (body) return body
      const host = LC.el('div', 'lc-group')
      if (key) {
        const heading = LC.el('p', 'lc-key')
        heading.id = LC.id()
        LC.rich(heading, key)
        host.setAttribute('role', 'group')
        host.setAttribute('aria-labelledby', heading.id)
        host.append(heading)
      }
      body = LC.el('div', 'lc-group-body')
      host.append(body)
      controls.append(host)
      groups.set(key, body)
      return body
    }
    /** A control's value as he sees it, for the tutor's summary. */
    const shownAs = (name, v) => {
      const p = params[name]
      try {
        if (p.type === 'switch') return v ? 'on' : 'off'
        if (p.type === 'choice') {
          const o = p.options.find((x) => (Array.isArray(x) ? x[0] : x) === v)
          return Array.isArray(o) ? o[1] : String(v)
        }
        return String(p.format ? p.format(v) : v)
      } catch {
        return String(v)
      }
    }
    const tried = (name) =>
      LC.trail.control(
        name,
        params[name].label || name,
        shownAs(name, values[name]),
        shownAs(name, first[name])
      )
    for (const name in params) {
      const w = makeControl(params[name], (v) => {
        stop()
        values[name] = v
        render()
        tried(name)
      })
      widgets[name] = w
      groupFor(params[name].group).append(w.host)
      probe.controls.push({ name, values: w.tries })
    }
    // Columns that make even rows: two by two for four, three across for three, five or six.
    for (const body of groups.values()) {
      const n = [...body.children].filter((c) => !c.classList.contains('lc-wide')).length
      const cols = n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3
      body.style.setProperty('--cols', String(cols))
      body.style.setProperty('--cols-narrow', String(Math.min(cols, 2)))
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
      LC.trail.step(step, steps.length)
    }
    const stop = () => {
      if (playing) window.clearTimeout(playing)
      playing = null
      play.textContent = LC.words.play
    }
    const tick = () => {
      go(step + 1)
      LC.trail.step(step, steps.length)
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
    /**
     * A part moves sliders itself, as a dragged point on a plane does: each value is kept inside
     * its slider and on its steps, so the picture shows only settings the slider could make.
     */
    LC.change = (patch) => {
      if (watch) return
      let moved = false
      for (const name in patch) {
        const p = params[name]
        const v = Number(patch[name])
        if (!p || p.type !== 'slider' || !Number.isFinite(v)) continue
        const by = p.step === undefined ? 1 : p.step
        const snapped = by > 0 ? p.min + Math.round((v - p.min) / by) * by : v
        const fit = Number(Math.min(p.max, Math.max(p.min, snapped)).toFixed(10))
        if (values[name] !== fit) {
          values[name] = fit
          moved = true
          tried(name)
        }
      }
      if (!moved) return
      stop()
      render()
    }
    const resetAll = () => {
      stop()
      if (LC.motion) LC.motion.stopAll()
      values = { ...first }
      step = 0
      if (LC.ask) LC.ask.restart()
      render()
      // What he had moved is now back where it started, and the summary says so.
      for (const name in params) if (LC.trail.knows(name)) tried(name)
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

    /** Whether the last drawing worked. */
    let fine = true
    const render = () => {
      fine = true
      try {
        readSteps()
        if (watch && !steps.length) throw new Error('A watch needs at least one scene in steps')
        state = def.compute({ ...values }, step)
        ui.asking = LC.ask && !watch ? LC.ask.update(askHost, ctx()) : false
        drawn = new Set()
        // Where the visual is now, for parts that keep moving between frames.
        LC.now = { step, t }
        def.draw(ui, state, { ...values }, step, t)
        for (const [key, part] of [...shown])
          if (!drawn.has(key)) {
            part.host.remove()
            shown.delete(key)
          }
        // Pictures side by side are matched to each other once all of them are drawn.
        const all = [...shown.values()]
        for (const part of all) if (part.settle) part.settle(all)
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
      dock.hidden = controls.hidden && readout.hidden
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

    // ----- Watching: the scenes play by themselves, one after another -----
    let pos = 0 // milliseconds into the scene on screen
    let running = false
    let frame = null
    let last = null
    let held = false // paused by the learner, so coming back into view doesn't start it again
    let ended = false
    let starting = null

    /** A new scene's line fades in; with Reduce Motion the whole picture does, calmly. */
    const arrive = () => {
      const quiet = reduced()
      const fade = (el, from, ms) => {
        if (typeof el.animate === 'function')
          el.animate([{ opacity: from }, { opacity: 1 }], {
            duration: ms,
            easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)'
          })
      }
      fade(say, 0, 240)
      if (quiet) fade(stage, 0.15, 520)
    }
    const segments = []
    let told = -1
    const showProgress = () => {
      if (segments.length !== steps.length) {
        segments.length = 0
        progress.replaceChildren(
          ...steps.map(() => {
            const seg = LC.el('i', 'lc-seg')
            seg.append(LC.el('i'))
            segments.push(seg)
            return seg
          })
        )
      }
      const scene = steps[step] ? sceneLength(steps[step]) : 1
      segments.forEach((seg, i) => {
        const p = i < step ? 1 : i > step ? 0 : Math.min(1, pos / scene)
        if (seg.lcP !== p) seg.style.setProperty('--p', String((seg.lcP = p)))
      })
      let done = pos
      let total = 0
      steps.forEach((s, i) => {
        total += sceneLength(s)
        if (i < step) done += sceneLength(s)
      })
      const percent = total ? Math.round((100 * Math.min(done, total)) / total) : 0
      if (percent !== told) progress.setAttribute('aria-valuenow', String((told = percent)))
    }
    const paint = () => {
      t = reduced() || !steps[step] ? 1 : Math.min(1, pos / sceneMs(steps[step]))
      render()
      showProgress()
      // A scene that can't be drawn stops the show instead of failing sixty times a second.
      if (!fine && running) pause(false)
    }
    const frameAt = (now) => {
      frame = null
      if (!running) return
      if (last === null) last = now
      // After a hidden tab or a slow frame it carries on from where it was, without a jump.
      pos += Math.min(100, Math.max(0, now - last))
      last = now
      while (pos >= sceneLength(steps[step])) {
        if (step >= steps.length - 1 && loop && !reduced()) {
          pos -= sceneLength(steps[step])
          step = 0
          LC.lap += 1
          arrive()
          continue
        }
        if (step >= steps.length - 1) {
          pos = sceneLength(steps[step])
          finish()
          break
        }
        pos -= sceneLength(steps[step])
        step += 1
        arrive()
      }
      paint()
      if (running) frame = window.requestAnimationFrame(frameAt)
    }
    const resume = () => {
      held = false
      if (ended) {
        restart()
        LC.trail.replay()
      }
      if (running || !fine) return
      running = true
      last = null
      toggle.textContent = LC.words.pause
      main.dataset.playing = ''
      frame = window.requestAnimationFrame(frameAt)
    }
    const pause = (byLearner) => {
      if (byLearner) held = true
      running = false
      if (frame !== null) window.cancelAnimationFrame(frame)
      frame = null
      toggle.textContent = LC.words.play
      delete main.dataset.playing
    }
    const finish = () => {
      pause(false)
      ended = true
      main.dataset.ended = ''
    }
    const restart = () => {
      LC.lap = 0
      ended = false
      delete main.dataset.ended
      pos = 0
      if (step !== 0) arrive()
      step = 0
      paint()
    }
    const again = () => {
      pause(false)
      restart()
      resume()
      LC.trail.replay()
    }
    const waitToBeSeen = () => {
      const want = () => {
        starting = null
        if (!held && !ended && !running) resume()
      }
      if (typeof window.IntersectionObserver !== 'function') {
        starting = window.setTimeout(want, START_MS)
        return
      }
      new window.IntersectionObserver(
        (entries) => {
          const seen = entries[entries.length - 1].isIntersecting
          if (starting !== null) window.clearTimeout(starting)
          starting = null
          if (seen) starting = window.setTimeout(want, START_MS)
          else if (running) pause(false)
        },
        { threshold: 0.5 }
      ).observe(stage)
    }

    // ----- The hook for the hidden check -----
    probe.set = (name, v) => {
      values[name] = v
      render()
    }
    probe.goto = (i) => {
      if (!watch) return move(i)
      // The check looks at each scene as it starts, half way and at its end.
      pause(true)
      ended = false
      delete main.dataset.ended
      step = Math.max(0, Math.min(i, steps.length - 1))
      for (const f of [0, 0.5, 1]) {
        pos = f * sceneMs(steps[step] || {})
        paint()
      }
    }
    probe.reset = () => {
      if (!watch) return resetAll()
      pause(true)
      restart()
    }
    probe.reveal = () => {
      if (LC.ask && !watch) LC.ask.reveal(def)
      render()
    }
    probe.parts = () => shown.size
    probe.runTests = () =>
      (def.tests || []).map((test) => {
        try {
          return { fact: String(test.fact), ok: test.run(compute) === true }
        } catch (e) {
          return { fact: String(test.fact), ok: false, error: String((e && e.message) || e) }
        }
      })

    readSteps()
    applySets()
    if (watch) {
      paint()
      waitToBeSeen()
    } else render()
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
    // A long row of options takes the whole width of its group.
    const host = LC.el('fieldset', 'lc-choice' + (options.length > 3 ? ' lc-wide' : ''))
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
