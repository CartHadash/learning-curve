import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** How close to the end of the page counts as "back at the newest text", in px. */
const THRESHOLD_PX = 32

/** Keys that scroll the page up when focus is not in a text box. */
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])

/** Whether the scroll position is at (or within a short distance of) the bottom. */
export function isNearBottom(
  el: { scrollTop: number; scrollHeight: number; clientHeight: number },
  threshold = THRESHOLD_PX
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold
}

function typingIn(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

/**
 * Keeps the lesson pinned to its newest text while he is reading at the bottom, and leaves him
 * alone as soon as he scrolls up. Put the returned ref on an element inside the scrolling
 * container; `changeKey` should change whenever new content arrives. It is a callback ref, so
 * it starts watching when that element appears: the screens show "Opening…" first, and a
 * listener set up on the first render would find no page and never watch at all.
 *
 * It goes by what he does, not only by where the page is: the browser animates a wheel or
 * trackpad scroll over several frames, so a moment after he starts scrolling up the page is
 * still within a few pixels of the bottom. Judging by position alone, the next piece of text
 * would pull him back down and cancel the rest of his scroll (the flicker he saw). So an upward
 * wheel turn, an upward key or any upward movement of the page lets go at once, and it follows
 * again only when he scrolls back down to the end.
 */
export function useStickToBottom(
  changeKey: unknown,
  /** The scrolling page around the anchor: the app's main area, or a page of its own (setup). */
  scroller = '.main'
): (el: HTMLDivElement | null) => void {
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null)
  const stuck = useRef(true)

  useEffect(() => {
    const container = anchor?.closest<HTMLElement>(scroller)
    if (!container) return
    container.scrollTop = container.scrollHeight
    let lastTop = container.scrollTop

    const onWheel = (e: WheelEvent): void => {
      if (e.deltaY < 0) stuck.current = false
    }
    const onKey = (e: KeyboardEvent): void => {
      if (typingIn(e.target)) return
      if (UP_KEYS.has(e.key) || (e.key === ' ' && e.shiftKey)) stuck.current = false
    }
    const onScroll = (): void => {
      const top = container.scrollTop
      const atEnd = isNearBottom(container, 2)
      // Moving up lets go, unless the page only clamped to a new, shorter bottom.
      if (top < lastTop && !atEnd) stuck.current = false
      else if (isNearBottom(container)) stuck.current = true
      lastTop = top
    }
    container.addEventListener('wheel', onWheel, { passive: true })
    container.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('keydown', onKey, true)
    return () => {
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('scroll', onScroll)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, scroller])

  // After new content renders (before paint), follow it only if he is at the bottom.
  useLayoutEffect(() => {
    const container = anchor?.closest<HTMLElement>(scroller)
    if (container && stuck.current) container.scrollTop = container.scrollHeight
  }, [anchor, changeKey, scroller])

  return setAnchor
}
