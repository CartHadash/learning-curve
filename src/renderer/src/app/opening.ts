/**
 * The opening (new look design 2026-12-10, "Opening animation"). index.html paints the window in
 * the app icon's colour with the glass logo in the middle, so there is something to see while the
 * app loads. When the app's first screen is up, this sends the logo to the mark at the top of the
 * sidebar while the icon's colour draws into the logo's dot, and then takes the opening away.
 *
 * It never waits on anything it can't see: a hidden window, a screen with no mark and an app that
 * never loads all end the same way, with the opening gone.
 */

/** The icon's colour holds at least this long from the page's start, so it reads as one move. */
export const OPENING_HOLD_MS = 220
/** The logo's way to the sidebar. With the hold, about 0.7 s in all. */
export const OPENING_LEAVE_MS = 480
/** How much of the dot's radius the colour's circle ends at. */
const DOT_COVERS = 0.8
/** With no first screen after this long, the opening leaves anyway. */
export const OPENING_GIVE_UP_MS = 5000

/** The logo's dot, as a share of the logo's box: where its centre is, and its radius. */
function dotIn(logo: SVGSVGElement): { x: number; y: number; r: number } {
  const [left, top, side] = (logo.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number)
  const dot = logo.querySelector('.opening-flat circle')
  const at = (name: string): number => Number(dot?.getAttribute(name) ?? 0)
  return { x: (at('cx') - left) / side, y: (at('cy') - top) / side, r: at('r') / side }
}

/** A mark the logo can go to: one that is in the window, not slid out of it with the sidebar. */
function markInSight(doc: Document, win: Window): DOMRect | null {
  for (const mark of doc.querySelectorAll('#root .app-mark')) {
    const box = mark.getBoundingClientRect()
    const inSight = box.width > 0 && box.right > 0 && box.bottom > 0 && box.left < win.innerWidth
    if (inSight) return box
  }
  return null
}

/**
 * Starts the opening's second half once the app shows its first screen. Call it once, before the
 * app renders. Returns a function that ends the opening at once (for tests and for leaving early).
 */
export function playOpening(
  doc: Document = document,
  win: Window & typeof globalThis = window
): () => void {
  const opening = doc.getElementById('opening')
  const root = doc.getElementById('root')
  if (!opening) return () => {}
  const end = (): void => opening.remove()
  if (!root || win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    end()
    return end
  }

  const started = win.performance.now()
  let left = false
  const timers: number[] = []
  const stop = (): void => {
    left = true
    watcher.disconnect()
    timers.forEach((t) => win.clearTimeout(t))
    end()
  }

  const leave = (): void => {
    if (left) return
    left = true
    watcher.disconnect()
    const logo = opening.querySelector<SVGSVGElement>('.opening-logo')
    const from = logo?.getBoundingClientRect()
    const to = markInSight(doc, win)
    opening.style.setProperty('--opening-ms', `${OPENING_LEAVE_MS}ms`)
    if (logo && from && from.width > 0 && to) {
      const dot = dotIn(logo)
      const px = (n: number): string => `${n.toFixed(1)}px`
      const scale = to.width / from.width
      // The colour's circle starts wide enough to cover the window from the dot, and ends as the dot.
      const [fx, fy] = [from.left + dot.x * from.width, from.top + dot.y * from.height]
      const far = Math.hypot(Math.max(fx, win.innerWidth - fx), Math.max(fy, win.innerHeight - fy))
      const set = (name: string, value: string): void => opening.style.setProperty(name, value)
      set('--opening-from-x', px(fx))
      set('--opening-from-y', px(fy))
      set('--opening-from-r', px(far))
      set('--opening-to-x', px(to.left + dot.x * to.width))
      set('--opening-to-y', px(to.top + dot.y * to.height))
      // A little smaller than the dot, so the last of the colour ends hidden under it.
      set('--opening-to-r', px(dot.r * to.width * DOT_COVERS))
      set('--opening-dx', px(to.left + to.width / 2 - (from.left + from.width / 2)))
      set('--opening-dy', px(to.top + to.height / 2 - (from.top + from.height / 2)))
      set('--opening-scale', scale.toFixed(4))
      opening.dataset.leaving = 'mark'
    } else {
      opening.dataset.leaving = 'here'
    }
    // Its own fade ends it in a window that is showing; the timer ends it in one that is not.
    timers.push(win.setTimeout(end, OPENING_LEAVE_MS + 200))
  }

  // Every first screen carries the mark: the sidebar, the welcome page and setup.
  const ready = (): boolean => root.querySelector('.app-mark') !== null
  let waiting = false
  const check = (): void => {
    if (left || waiting || !ready()) return
    waiting = true
    const held = win.performance.now() - started
    timers.push(win.setTimeout(leave, Math.max(0, OPENING_HOLD_MS - held)))
  }
  const watcher = new win.MutationObserver(check)
  watcher.observe(root, { childList: true, subtree: true })
  timers.push(win.setTimeout(leave, OPENING_GIVE_UP_MS))
  check()
  return stop
}
