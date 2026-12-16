import { useLayoutEffect, useState, type RefObject } from 'react'

export interface AnchorBox {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where an element inside `host` sits, in the host's own coordinates: the stages lay a
 * `data-tour` anchor over a part of a real component (the plan tree, one dot of the map) without
 * changing that component. Measured again when the host changes size, when anything inside it
 * moves (the map places its dots with `transform`, and refits when its box is measured), on any
 * scroll, and when an animation or transition ends.
 */
export function useAnchorBox(
  host: RefObject<HTMLElement | null>,
  find: (host: HTMLElement) => Element | null
): AnchorBox | null {
  const [box, setBox] = useState<AnchorBox | null>(null)

  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    let frame = 0
    const measure = (): void => {
      const target = find(el)
      if (!target) return
      const h = el.getBoundingClientRect()
      const r = target.getBoundingClientRect()
      const next = { left: r.left - h.left, top: r.top - h.top, width: r.width, height: r.height }
      setBox((prev) =>
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next
      )
    }
    // After the component's own reaction to the same change has been drawn.
    const later = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    measure()
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    resized?.observe(el)
    const moved = new MutationObserver(later)
    moved.observe(el, { subtree: true, attributes: true, attributeFilter: ['transform', 'class'] })
    window.addEventListener('resize', later)
    // A scroll moves the host (a sticky header) without moving what it measures (the tree, fixed
    // to the window): the column's own scroll does not bubble, so it is caught on the way down.
    window.addEventListener('scroll', later, true)
    // So does the end of an entrance: while the screen slides in, its transform makes the fixed
    // tree move with it, and nothing above is told when the slide is over.
    window.addEventListener('animationend', later, true)
    window.addEventListener('transitionend', later, true)
    return () => {
      cancelAnimationFrame(frame)
      resized?.disconnect()
      moved.disconnect()
      window.removeEventListener('resize', later)
      window.removeEventListener('scroll', later, true)
      window.removeEventListener('animationend', later, true)
      window.removeEventListener('transitionend', later, true)
    }
    // `find` is a fixed lookup per stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host])

  return box
}
