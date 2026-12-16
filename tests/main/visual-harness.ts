/** Opens a finished visual in jsdom and runs its scripts, so tests use the page learners get. */
import { JSDOM } from 'jsdom'
import { visualPage } from '../../src/main/engine/visual-page'
import type { Language } from '../../src/shared/i18n'
import type { KitLook } from '../../src/shared/look'
import { withLook } from '../../src/main/visuals/demo-protocol'

export interface VisualProbe {
  ready: boolean
  kind: 'hands-on' | 'watch'
  steps: number
  controls: Array<{ name: string; values: Array<number | string | boolean> }>
  errors: string[]
  set(name: string, value: unknown): void
  goto(i: number): void
  reset(): void
  reveal(): void
  parts(): number
  runTests(): Array<{ fact: string; ok: boolean; error?: string }>
}

export interface OpenVisual {
  window: Window & typeof globalThis & { __visual: VisualProbe; log: unknown[] }
  document: Document
  probe: VisualProbe
  button(name: string | RegExp): HTMLButtonElement
  /** The text a learner can see: nothing from hidden elements. */
  text(): string
}

/** `js` is the builder's script; `before` runs first, for a test's own hooks. */
export function openVisual(
  js: string,
  o: {
    language?: Language
    css?: string
    look?: KitLook
    /** Runs before the page's scripts, for a test's own clock or observers. */
    before?: (w: Window & typeof globalThis) => void
    /** Where the page seems to be opened from, e.g. with ?full. */
    url?: string
  } = {}
): OpenVisual {
  const page = visualPage({
    title: 'Test',
    code: { js, css: o.css ?? '' },
    language: o.language ?? 'en'
  })
  // As the app serves it: told the learner's look in its first line.
  const html = o.look ? withLook(page, o.look) : page
  const window = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    ...(o.url ? { url: o.url } : {}),
    beforeParse: (w: Window & typeof globalThis & { log: unknown[] }) => {
      w.log = []
      o.before?.(w)
    }
  }).window as OpenVisual['window']
  const document = window.document
  return {
    window,
    document,
    get probe() {
      return window.__visual
    },
    button(name) {
      const all = [...document.querySelectorAll('button')].filter((b) => !b.closest('[hidden]'))
      const label = (b: Element): string =>
        (b.getAttribute('aria-label') ?? b.textContent ?? '').trim()
      const hit = all.find((b) =>
        typeof name === 'string' ? label(b) === name : name.test(label(b))
      )
      if (!hit) throw new Error(`No button "${name}" in: ${all.map(label).join(' | ')}`)
      return hit
    },
    text() {
      const copy = document.body.cloneNode(true) as HTMLElement
      copy.querySelectorAll('script, style, [hidden]').forEach((n) => n.remove())
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
    }
  }
}

/**
 * A clock the test moves by hand: animation frames, timers and whether the page is in view.
 * Installed before the page's scripts run, so the kit only ever sees this one.
 */
export interface HandClock {
  install(w: Window & typeof globalThis): void
  advance(ms: number): void
  see(inView: boolean): void
}

export function handClock(o: { reduce?: boolean } = {}): HandClock {
  let now = 0
  let ids = 0
  const frames = new Map<number, (t: number) => void>()
  const timers = new Map<number, { at: number; fn: () => void }>()
  let seen: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null
  return {
    install(w: Window & typeof globalThis) {
      w.requestAnimationFrame = (cb) => (frames.set(++ids, cb), ids)
      w.cancelAnimationFrame = (id) => void frames.delete(id)
      w.setTimeout = ((fn: () => void, ms = 0) => (
        timers.set(++ids, { at: now + ms, fn }),
        ids
      )) as never
      w.clearTimeout = ((id: number) => void timers.delete(id)) as never
      w.matchMedia = ((q: string) => ({
        matches: !!o.reduce && q.includes('reduce')
      })) as never
      w.IntersectionObserver = class {
        constructor(cb: typeof seen) {
          seen = cb
        }
        observe = (): void => undefined
      } as never
    },
    /** Moves time on in frames of 16 ms. */
    advance(ms: number) {
      const end = now + ms
      while (now < end) {
        now = Math.min(end, now + 16)
        for (const [id, t] of [...timers])
          if (t.at <= now) {
            timers.delete(id)
            t.fn()
          }
        const due = [...frames]
        frames.clear()
        for (const [, cb] of due) cb(now)
      }
    },
    see(inView: boolean) {
      seen?.([{ isIntersecting: inView }])
    }
  }
}
