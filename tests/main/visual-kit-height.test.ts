import { describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { visualPage } from '../../src/main/engine/visual-page'

describe("the page's height", () => {
  it('is told to the lesson when it changes, and only then', async () => {
    let height = 300.4
    let resized = (): void => {}
    const heard: unknown[] = []
    const js = "visual({ compute: () => 1, draw: (ui) => ui.text('t', 'x'), tests: [] })"
    const html = visualPage({ title: 'T', code: { js, css: '' }, language: 'en' })
    const { window } = new JSDOM(html, {
      runScripts: 'dangerously',
      beforeParse: (w: Window & typeof globalThis) => {
        w.ResizeObserver = class {
          constructor(cb: () => void) {
            resized = cb
          }
          observe = vi.fn()
        } as unknown as typeof ResizeObserver
        w.HTMLElement.prototype.getBoundingClientRect = () => ({ height }) as DOMRect
        // On its own a page is its own parent, so it hears itself.
        w.addEventListener('message', (e) => heard.push(e.data))
      }
    })
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
    resized()
    resized()
    height = 300.9
    resized()
    await settle()
    expect(heard).toEqual([{ type: 'lc-visual-height', height: 301 }])
    height = 420
    resized()
    await settle()
    expect(heard).toHaveLength(2)
    window.close()
  })
})
