// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OPENING_GIVE_UP_MS,
  OPENING_HOLD_MS,
  OPENING_LEAVE_MS,
  playOpening
} from '../../src/renderer/src/app/opening'
import { openingLogo, withOpeningLogo } from '../../scripts/icon/draw.mjs'

const html = readFileSync(join(__dirname, '../../src/renderer/index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'))

/** A box on the screen, for an element jsdom never lays out. */
const box = (left: number, top: number, side: number): DOMRect =>
  ({
    left,
    top,
    width: side,
    height: side,
    right: left + side,
    bottom: top + side,
    x: left,
    y: top,
    toJSON: () => ({})
  }) as DOMRect

function place(el: Element | null, rect: DOMRect): void {
  if (el) el.getBoundingClientRect = () => rect
}

/** The app's first screen arriving: a sidebar with the mark in it. */
function showApp(markBox: DOMRect | null = box(24, 54, 22)): void {
  const root = document.getElementById('root')!
  root.innerHTML = '<div class="app"><nav class="rail"><svg class="app-mark"></svg></nav></div>'
  if (markBox) place(root.querySelector('.app-mark'), markBox)
}

let reduced = false

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = body
  reduced = false
  window.matchMedia = ((query: string) => ({ matches: reduced, media: query })) as never
  Object.defineProperty(window, 'innerWidth', { value: 1380, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 880, configurable: true })
  place(document.querySelector('.opening-logo'), box(638, 388, 104))
})

afterEach(() => {
  vi.useRealTimers()
})

const opening = (): HTMLElement | null => document.getElementById('opening')
/** Lets the MutationObserver's callback run, then the timers up to `ms`. */
const after = async (ms: number): Promise<void> => {
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(ms)
}

describe('the opening screen in index.html', () => {
  it("is the app icon's colour with the glass logo in the middle, over everything", () => {
    expect(opening()?.getAttribute('aria-hidden')).toBe('true')
    expect(html).toMatch(/\.opening-ground \{[^}]*linear-gradient\(160deg, #5e59bb, #002a68\)/)
    expect(html).toMatch(/#opening \{[^}]*place-items: center;[^}]*pointer-events: none;/)
    expect(opening()?.querySelector('.opening-glass path')?.getAttribute('stroke')).toBe(
      'url(#opening-glass)'
    )
  })

  it('holds the logo the icon script draws (npm run icon after a change)', () => {
    expect(html).toContain(openingLogo())
    expect(withOpeningLogo(html)).toBe(html)
  })

  it('is not shown at all under Reduce Motion', () => {
    const rule = html.slice(html.indexOf('prefers-reduced-motion: reduce'))
    expect(rule.slice(0, rule.indexOf('</style>'))).toMatch(/#opening \{\s*display: none;/)
  })

  it('goes away on its own if the app never says it is ready', () => {
    expect(html).toMatch(/#opening \{[^}]*animation: opening-give-up 300ms 6s forwards;/)
  })

  it('gives each move keyframes of its own name, so leaving starts afresh', () => {
    // An animation already running under a name is not restarted by a new rule with that name:
    // the fade at the end would count from the page's start, and the opening would vanish at once.
    const names = (rule: RegExp): string[] =>
      [...(html.match(rule)?.[0] ?? '').matchAll(/animation: (opening-[a-z-]+)/g)].map((m) => m[1])
    expect(names(/#opening \{[^}]*\}/)).toEqual(['opening-give-up'])
    expect(names(/#opening\[data-leaving\] \{[^}]*\}/)).toEqual(['opening-end'])
    for (const name of ['give-up', 'end', 'fade', 'in', 'gather', 'travel'])
      expect(html).toContain(`@keyframes opening-${name} {`)
  })

  it('moves only what a compositor or one paint can move: no layout property', () => {
    const frames = html.slice(html.indexOf('@keyframes opening-gather'), html.indexOf('</style>'))
    const moved = [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1])
    expect(new Set(moved)).toEqual(
      new Set(['clip-path', 'transform', 'opacity', 'visibility', 'display'])
    )
  })
})

describe('playOpening', () => {
  it("waits for the app's first screen, then sends the logo to the sidebar's mark", async () => {
    playOpening()
    await after(1000)
    expect(opening()?.dataset.leaving).toBeUndefined()

    showApp()
    await after(OPENING_HOLD_MS)
    const el = opening()!
    expect(el.dataset.leaving).toBe('mark')
    // The logo's centre goes from (690, 440) to the mark's (35, 65), and shrinks to its size.
    expect(el.style.getPropertyValue('--opening-dx')).toBe('-655.0px')
    expect(el.style.getPropertyValue('--opening-dy')).toBe('-375.0px')
    expect(Number(el.style.getPropertyValue('--opening-scale'))).toBeCloseTo(22 / 104, 4)
    expect(el.style.getPropertyValue('--opening-ms')).toBe(`${OPENING_LEAVE_MS}ms`)
  })

  it("draws the icon's colour into the logo's dot: a circle from the whole window down to the dot", async () => {
    playOpening()
    showApp()
    await after(OPENING_HOLD_MS)
    const style = opening()!.style
    const num = (name: string): number => parseFloat(style.getPropertyValue(name))
    // The dot sits at (676, 714) r 78 in a 586 box from (246, 217).
    const [dx, dy, dr] = [(676 - 246) / 586, (714 - 217) / 586, 78 / 586]
    expect(num('--opening-from-x')).toBeCloseTo(638 + dx * 104, 0)
    expect(num('--opening-from-y')).toBeCloseTo(388 + dy * 104, 0)
    // Wide enough to reach the far corner of the window from there.
    const [fx, fy] = [num('--opening-from-x'), num('--opening-from-y')]
    expect(num('--opening-from-r')).toBeGreaterThanOrEqual(Math.hypot(fx, fy) - 0.1)
    expect(num('--opening-to-x')).toBeCloseTo(24 + dx * 22, 0)
    expect(num('--opening-to-y')).toBeCloseTo(54 + dy * 22, 0)
    // It ends a little inside the dot, so no rim of the icon's colour shows round it.
    expect(num('--opening-to-r')).toBeCloseTo(dr * 22 * 0.8, 1)
  })

  it('is gone when the move is over, in a window that shows it or not', async () => {
    playOpening()
    showApp()
    await after(OPENING_HOLD_MS + OPENING_LEAVE_MS + 200)
    expect(opening()).toBeNull()
  })

  it('clears where it stands when the mark is out of sight (the sidebar is hidden)', async () => {
    playOpening()
    showApp(box(-220, 54, 22))
    await after(OPENING_HOLD_MS)
    expect(opening()?.dataset.leaving).toBe('here')
    await after(OPENING_LEAVE_MS + 200)
    expect(opening()).toBeNull()
  })

  it('leaves anyway when no first screen ever comes', async () => {
    playOpening()
    await after(OPENING_GIVE_UP_MS)
    expect(opening()?.dataset.leaving).toBe('here')
    await after(OPENING_LEAVE_MS + 200)
    expect(opening()).toBeNull()
  })

  it('does not play under Reduce Motion: the opening is taken away at once', () => {
    reduced = true
    playOpening()
    expect(opening()).toBeNull()
  })

  it('does nothing on a page without an opening', () => {
    document.body.innerHTML = '<div id="root"></div>'
    expect(() => playOpening()()).not.toThrow()
  })
})
