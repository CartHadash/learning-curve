/**
 * The opening (his pick 2026-12-12, demo 1, "the l writes itself"; plan before-batch-10 §6). On
 * his own ground the l of the mark writes itself in one stroke, the dot drops onto its foot and
 * settles, then the mark travels to the sidebar's mark while the app rises in: about 1.6 s.
 * index.html holds the mark and its styles; this runs the timeline.
 *
 * It plays once a launch: the main process asks for it in the first window only (?opening=1), and
 * a reload of that window doesn't play it again. A press or a key ends it at once. It never waits
 * on what it can't see: a window that stays hidden, an app that never shows its first screen and
 * a screen with no mark to go to all end with the app showing.
 */

export const OPENING = {
  /** The l, written in one stroke. */
  write: 520,
  /** The dot's drop onto the l's foot, starting as the stroke comes round it. */
  dropAt: 460,
  drop: 420,
  /** The earliest the mark sets off: the dot has settled, and a beat. */
  leaveAt: 1050,
  /** The mark's way to the sidebar; the app starts rising this long after it sets off. */
  travel: 560,
  riseAfter: 100,
  rise: 420,
  /** Reduce Motion: the still mark shows at least this long, then cross-fades with the app. */
  still: 300,
  /** The mark fading where it is (Reduce Motion, or nowhere to go). */
  fade: 240,
  /** With no first screen by this long after the start, the mark fades where it is. */
  giveUp: 5000,
  /** A window still hidden this long after the page started gets no opening. */
  waitForWindow: 2500
} as const

/** Set in the window's session once the opening has played, so a reload doesn't play it again. */
const PLAYED = 'lc-opening-played'

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** How far a computed transform moves its element sideways (the e of its matrix). */
function sideways(transform: string): number {
  const parts = /matrix\(([^)]*)\)/.exec(transform)?.[1].split(',')
  return parts ? Number(parts[4]) : 0
}

/**
 * Where the mark goes: a mark of the app's that is in the window (the sidebar held out, the
 * welcome page), or else the sidebar's mark where it sits when the sidebar is out, to fade there
 * (`away`): the sidebar starts away, at the window's left edge. Null with no mark at all.
 */
export function landing(doc: Document, win: Window): { box: Box; away: boolean } | null {
  const inSight = (b: Box): boolean =>
    b.width > 0 &&
    b.left + b.width > 0 &&
    b.top + b.height > 0 &&
    b.left < win.innerWidth &&
    b.top < win.innerHeight
  for (const mark of doc.querySelectorAll('#root .app-mark')) {
    const box = mark.getBoundingClientRect()
    if (inSight(box)) return { box, away: false }
  }
  const mark = doc.querySelector('#root .rail .app-mark')
  const rail = mark?.closest('.rail')
  if (!mark || !rail) return null
  const b = mark.getBoundingClientRect()
  const box = {
    left: b.left - sideways(win.getComputedStyle(rail).transform),
    top: b.top,
    width: b.width,
    height: b.height
  }
  return inSight(box) ? { box, away: true } : null
}

/**
 * Runs the opening. Call it once, after the look is applied and before the app renders. Returns
 * the way to end it at once.
 */
export function playOpening(
  doc: Document = document,
  win: Window & typeof globalThis = window
): () => void {
  const html = doc.documentElement
  const opening = doc.getElementById('opening')
  const root = doc.getElementById('root')
  const timers: number[] = []
  const later = (ms: number, then: () => void): void => {
    timers.push(win.setTimeout(then, ms))
  }
  let watcher: MutationObserver | null = null
  let done = false

  const end = (): void => {
    if (done) return
    done = true
    timers.forEach((t) => win.clearTimeout(t))
    watcher?.disconnect()
    win.removeEventListener('pointerdown', end, true)
    win.removeEventListener('keydown', end, true)
    doc.removeEventListener('visibilitychange', shown)
    opening?.remove()
    delete html.dataset.opening
  }

  const first = new URLSearchParams(win.location.search).get('opening') === '1'
  if (!opening || !root || !first || win.sessionStorage.getItem(PLAYED)) {
    end()
    return end
  }
  win.sessionStorage.setItem(PLAYED, '1')
  const css: [string, number][] = [
    ['write', OPENING.write],
    ['drop-at', OPENING.dropAt],
    ['drop', OPENING.drop],
    ['travel', OPENING.travel],
    ['rise', OPENING.rise],
    ['fade', OPENING.fade]
  ]
  for (const [name, ms] of css) html.style.setProperty(`--opening-${name}`, `${ms}ms`)
  // A press or a key ends it. A key also goes on to the app; a press before the app shows lands
  // on the opening, so it never reaches a button nobody can see.
  win.addEventListener('pointerdown', end, true)
  win.addEventListener('keydown', end, true)

  const begin = (): void => {
    doc.removeEventListener('visibilitychange', shown)
    timers.forEach((t) => win.clearTimeout(t))
    const still = !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    opening.dataset.phase = still ? 'still' : 'write'

    let due = false
    let left = false
    const leave = (): void => {
      if (left) return
      left = true
      watcher?.disconnect()
      const mark = opening.querySelector('.opening-mark')
      const from = mark?.getBoundingClientRect()
      const to = still ? null : landing(doc, win)
      if (!from || from.width === 0 || !to) {
        opening.dataset.leave = 'here'
        html.dataset.opening = still ? 'fade' : 'rise'
        later(still ? OPENING.fade : OPENING.rise, end)
        return
      }
      const px = (n: number): string => `${n.toFixed(1)}px`
      const set = (name: string, value: string): void => opening.style.setProperty(name, value)
      set('--opening-dx', px(to.box.left + to.box.width / 2 - (from.left + from.width / 2)))
      set('--opening-dy', px(to.box.top + to.box.height / 2 - (from.top + from.height / 2)))
      set('--opening-scale', (to.box.width / from.width).toFixed(4))
      opening.dataset.leave = to.away ? 'away' : 'mark'
      later(OPENING.riseAfter, () => (html.dataset.opening = 'rise'))
      // It lands as the app's own mark: the two swap in the same frame.
      later(OPENING.travel, end)
    }

    // Every first screen carries the mark: the sidebar, the welcome page and setup.
    const leaveIfReady = (): void => {
      if (due && root.querySelector('.app-mark')) leave()
    }
    watcher = new win.MutationObserver(leaveIfReady)
    watcher.observe(root, { childList: true, subtree: true })
    later(still ? OPENING.still : OPENING.leaveAt, () => {
      due = true
      leaveIfReady()
    })
    later(OPENING.giveUp, leave)
  }

  // A window made hidden reports itself visible (Electron); one that is truly out of sight
  // (minimised, covered) plays the opening when it shows, or not at all.
  function shown(): void {
    if (doc.visibilityState === 'visible') begin()
  }
  if (doc.visibilityState === 'visible') begin()
  else {
    doc.addEventListener('visibilitychange', shown)
    later(OPENING.waitForWindow, end)
  }
  return end
}
