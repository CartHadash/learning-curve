// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENING, landing, playOpening } from '../../src/renderer/src/app/opening'
import {
  markShape,
  openingLogo,
  openingWeights,
  withOpeningLogo
} from '../../scripts/icon/draw.mjs'

const html = readFileSync(join(__dirname, '../../src/renderer/index.html'), 'utf8')
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'))
const styles = html.slice(html.indexOf('<style>'), html.indexOf('</style>'))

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

/** The app's first screen arriving: the sidebar, away (as every launch starts) or held out. */
function showApp({ out = false } = {}): void {
  const root = document.getElementById('root')!
  root.innerHTML =
    '<div class="app"><aside class="rail"><svg class="app-mark"></svg></aside><main></main></div>'
  const rail = root.querySelector<HTMLElement>('.rail')!
  // Away, the sidebar is slid 252 px out of the window to the left.
  if (!out) rail.style.transform = 'matrix(1, 0, 0, 1, -252, 0)'
  place(root.querySelector('.app-mark'), box(out ? 34 : 34 - 252, 62, 22))
}

/** The welcome page: a big mark in the middle of the window. */
function showWelcome(): void {
  const root = document.getElementById('root')!
  root.innerHTML = '<div class="setup-welcome"><svg class="app-mark"></svg></div>'
  place(root.querySelector('.app-mark'), box(654, 300, 72))
}

let reduced = false
let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers()
  document.documentElement.dataset.opening = 'wait'
  document.body.innerHTML = body
  reduced = false
  visibility = 'visible'
  sessionStorage.clear()
  history.replaceState(null, '', '/?opening=1')
  window.matchMedia = ((query: string) => ({ matches: reduced, media: query })) as never
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
  Object.defineProperty(window, 'innerWidth', { value: 1380, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 880, configurable: true })
  place(document.querySelector('.opening-mark'), box(624, 374, 132))
})

afterEach(() => {
  vi.useRealTimers()
})

const opening = (): HTMLElement | null => document.getElementById('opening')
const appState = (): string | undefined => document.documentElement.dataset.opening
/** Lets the MutationObserver's callback run, then the timers up to `ms`. */
const after = async (ms: number): Promise<void> => {
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(ms)
}
const num = (name: string): number => parseFloat(opening()!.style.getPropertyValue(name))

describe('the opening in index.html', () => {
  it('holds the mark the icon script draws (npm run icon after a change)', () => {
    expect(html).toContain(openingLogo())
    expect(withOpeningLogo(html)).toBe(html)
    // The sidebar's mark exactly: its line, written as one dash, and the learner's dot colour.
    expect(openingLogo()).toContain('d="M388 292 V598 Q388 728 518 728" pathLength="1"')
    expect(openingLogo()).toContain('fill="var(--mark-dot)"')
  })

  it("is drawn at the big icon's weight and lands at the sidebar mark's, with no jump", () => {
    const { drawn, landed } = openingWeights()
    expect(drawn).toEqual({ width: 94, dot: 58 })
    // Where it lands, it is the sidebar's mark exactly.
    expect(landed).toEqual({ width: markShape().width, dot: markShape().dot.r })
    expect(openingLogo()).toContain(`stroke-width="${drawn.width}"`)
    expect(openingLogo()).toContain(`r="${drawn.dot}"`)
    expect(openingLogo()).toContain(`viewBox="${markShape().viewBox}"`)
    // On the way there, with the travel's own time and ease, the line and the dot grow to it.
    const travel = 'var(--opening-travel) cubic-bezier(0.77, 0, 0.175, 1) forwards'
    expect(styles).toContain(`animation: opening-line-lands ${travel};`)
    expect(styles).toContain(`animation: opening-dot-lands ${travel};`)
    expect(styles).toMatch(
      new RegExp(`@keyframes opening-line-lands \\{\\s*to \\{\\s*stroke-width: ${landed.width}px;`)
    )
    expect(styles).toContain(`transform: scale(calc(${landed.dot} / ${drawn.dot}));`)
    // Only when it travels: under Reduce Motion, or with nowhere to go, it fades as it was drawn.
    for (const rule of styles.matchAll(/^\s+(#opening[^{]*) \{[^}]*-lands/gm))
      expect(rule[1]).toMatch(/^#opening:is\(\[data-leave='mark'\], \[data-leave='away'\]\) /)
    expect([...styles.matchAll(/animation: opening-(line|dot)-lands/g)]).toHaveLength(2)
  })

  it("is drawn on his own ground, in the text colour: no colour of the icon's", () => {
    expect(styles).not.toMatch(/#5e59bb|#002a68|linear-gradient/)
    expect(styles).toMatch(/#opening \{[^}]*color: var\(--text\);/)
  })

  it('starts with the app waiting unseen, and goes away on its own if the script never runs', () => {
    expect(html).toContain('<html data-opening="wait">')
    expect(styles).toMatch(/#opening \{[^}]*animation: opening-give-up 300ms 6s forwards;/)
    expect(styles).toMatch(
      /html\[data-opening='wait'\] body > :not\(#opening\) \{[^}]*animation: opening-reveal 300ms 6s forwards;/
    )
  })

  it('moves only what a compositor or one paint can move: no layout property', () => {
    const frames = styles.slice(styles.indexOf('@keyframes'))
    const moved = [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1])
    expect(new Set(moved)).toEqual(
      new Set(['stroke-dashoffset', 'stroke-width', 'transform', 'opacity', 'visibility'])
    )
  })

  it('takes about 1.6 s from the first stroke to the mark landing', () => {
    expect(OPENING.leaveAt + OPENING.travel).toBeGreaterThanOrEqual(1500)
    expect(OPENING.leaveAt + OPENING.travel).toBeLessThanOrEqual(1700)
    // The dot lands after the stroke has come round the foot, and settles before the mark leaves.
    expect(OPENING.dropAt).toBeLessThan(OPENING.write)
    expect(OPENING.dropAt + OPENING.drop).toBeLessThan(OPENING.leaveAt)
    // The app has risen before the mark lands.
    expect(OPENING.riseAfter + OPENING.rise).toBeLessThanOrEqual(OPENING.travel)
  })
})

describe('playOpening', () => {
  it('writes the l, waits for the dot to settle, then travels to the sidebar as the app rises', async () => {
    playOpening()
    expect(opening()?.dataset.phase).toBe('write')
    expect(document.documentElement.style.getPropertyValue('--opening-write')).toBe(
      `${OPENING.write}ms`
    )
    showApp()
    await after(OPENING.leaveAt - 1)
    expect(opening()?.dataset.leave).toBeUndefined()
    expect(appState()).toBe('wait')

    await after(1)
    expect(opening()?.dataset.leave).toBe('away')
    await after(OPENING.riseAfter)
    expect(appState()).toBe('rise')
    await after(OPENING.travel - OPENING.riseAfter)
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()
  })

  it("with the sidebar away, goes to the sidebar mark's place when out, and fades there", async () => {
    playOpening()
    showApp()
    await after(OPENING.leaveAt)
    expect(opening()?.dataset.leave).toBe('away')
    // From the opening mark's centre (690, 440) to the sidebar's mark when out: (45, 73).
    expect(num('--opening-dx')).toBeCloseTo(45 - 690, 1)
    expect(num('--opening-dy')).toBeCloseTo(73 - 440, 1)
    expect(num('--opening-scale')).toBeCloseTo(22 / 132, 4)
  })

  it('lands on a mark in sight and hands over to it', async () => {
    playOpening()
    showApp({ out: true })
    await after(OPENING.leaveAt)
    expect(opening()?.dataset.leave).toBe('mark')
    expect(num('--opening-dx')).toBeCloseTo(45 - 690, 1)

    document.body.innerHTML = body
    place(document.querySelector('.opening-mark'), box(624, 374, 132))
    sessionStorage.clear()
    playOpening()
    showWelcome()
    await after(OPENING.leaveAt)
    expect(opening()?.dataset.leave).toBe('mark')
    expect(num('--opening-scale')).toBeCloseTo(72 / 132, 4)
  })

  it('on a slow start, holds the finished mark until the first screen comes', async () => {
    playOpening()
    await after(3000)
    expect(opening()?.dataset.leave).toBeUndefined()
    expect(appState()).toBe('wait')
    showApp()
    await after(0)
    expect(opening()?.dataset.leave).toBe('away')
    await after(OPENING.travel)
    expect(opening()).toBeNull()
  })

  it('gives up when no first screen ever comes: the mark fades where it is', async () => {
    playOpening()
    await after(OPENING.giveUp)
    expect(opening()?.dataset.leave).toBe('here')
    expect(appState()).toBe('rise')
    await after(OPENING.rise)
    expect(opening()).toBeNull()
  })

  it('under Reduce Motion shows the still mark, then cross-fades with the app: no drawing, no travel', async () => {
    reduced = true
    playOpening()
    expect(opening()?.dataset.phase).toBe('still')
    showApp()
    await after(OPENING.still)
    expect(opening()?.dataset.leave).toBe('here')
    expect(appState()).toBe('fade')
    await after(OPENING.fade)
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()
  })

  it('ends at once on a press or a key', async () => {
    playOpening()
    await after(300)
    window.dispatchEvent(new Event('pointerdown'))
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()

    document.documentElement.dataset.opening = 'wait'
    document.body.innerHTML = body
    sessionStorage.clear()
    playOpening()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()
  })

  it('stops listening once it has ended', async () => {
    const end = playOpening()
    end()
    document.documentElement.dataset.opening = 'wait'
    window.dispatchEvent(new Event('pointerdown'))
    expect(appState()).toBe('wait')
  })

  it('plays once a launch: not on a reload, not in a later window', () => {
    playOpening()
    expect(opening()?.dataset.phase).toBe('write')

    // A reload: the same window's session remembers it played.
    document.documentElement.dataset.opening = 'wait'
    document.body.innerHTML = body
    playOpening()
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()

    // A window made later in the launch is not asked for it.
    document.documentElement.dataset.opening = 'wait'
    document.body.innerHTML = body
    sessionStorage.clear()
    history.replaceState(null, '', '/')
    playOpening()
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()
  })

  it('in a window out of sight, waits for it to show', async () => {
    visibility = 'hidden'
    playOpening()
    await after(1000)
    expect(opening()?.dataset.phase).toBeUndefined()
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(opening()?.dataset.phase).toBe('write')
    // The wait for the window no longer ends it.
    await after(OPENING.waitForWindow)
    expect(opening()).not.toBeNull()
  })

  it('in a window that never shows, ends without playing', async () => {
    visibility = 'hidden'
    playOpening()
    await after(OPENING.waitForWindow)
    expect(opening()).toBeNull()
    expect(appState()).toBeUndefined()
  })

  it('does nothing on a page without an opening', () => {
    document.body.innerHTML = '<div id="root"></div>'
    expect(() => playOpening()()).not.toThrow()
  })
})

describe('landing', () => {
  it('finds no place on a screen without a mark', () => {
    document.getElementById('root')!.innerHTML = '<main></main>'
    expect(landing(document, window)).toBeNull()
  })
})
