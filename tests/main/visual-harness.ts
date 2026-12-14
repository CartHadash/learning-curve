/** Opens a finished visual in jsdom and runs its scripts, so tests use the page learners get. */
import { JSDOM } from 'jsdom'
import { visualPage } from '../../src/main/engine/visual-page'
import type { Language } from '../../src/shared/i18n'
import type { KitLook } from '../../src/shared/look'
import { withLook } from '../../src/main/visuals/demo-protocol'

export interface VisualProbe {
  ready: boolean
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
  o: { language?: Language; css?: string; look?: KitLook } = {}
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
    beforeParse: (w: { log: unknown[] }) => (w.log = [])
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
