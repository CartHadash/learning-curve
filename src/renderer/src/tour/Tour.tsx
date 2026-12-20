import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { STOPS, type Stop } from './stops'
import { clipBox, holeFor, placeCard, type Box, type CardSide } from './placement'
import './tour.css'

/** How long a stop waits for its target to appear (the host may still be switching screens). */
export const FIND_FOR = 500
/** How long the closing card stays before the tour ends on its own. */
/** The card's width in tour.css. */
const CARD_W = 360
export const CLOSE_AFTER = 2400

/** The four start-screen menus that stop 1's table explains. */
const ROWS = ['mode', 'model', 'effort', 'style'] as const

interface Place {
  hole: Box
  /** No target: the veil covers everything and the card sits in the middle. */
  empty: boolean
  card: { x: number; y: number; side?: CardSide; w?: number; h?: number }
}

const boxOf = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height })

/** The nearest ancestor of `el` that scrolls (the main column, on every screen the tour shows). */
function scrollArea(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (/(auto|scroll|overlay)/.test(`${s.overflowX} ${s.overflowY}`)) return p
  }
  return null
}

/**
 * Where `el` can be seen inside its scroll area: the area's box, less the sticky bars pinned over
 * it (the lesson's header above, its message box below). A sticky sibling of `el` or of one of
 * its ancestors counts: before it in the page, it covers the top; after it, the bottom.
 */
function visibleArea(el: Element, area: HTMLElement): Box {
  const box = boxOf(area.getBoundingClientRect())
  let top = box.y
  let bottom = box.y + box.h
  for (let at: Element | null = el; at && at !== area; at = at.parentElement) {
    let before = true
    for (const sib of Array.from(at.parentElement?.children ?? [])) {
      if (sib === at) {
        before = false
        continue
      }
      if (getComputedStyle(sib).position !== 'sticky') continue
      const r = sib.getBoundingClientRect()
      if (r.height === 0) continue
      if (before) top = Math.max(top, r.bottom)
      else bottom = Math.min(bottom, r.top)
    }
  }
  return { x: box.x, y: top, w: box.w, h: Math.max(0, bottom - top) }
}

/**
 * Brings a stop's target into sight, scrolling as little as it can: first as the browser sees it,
 * then past any sticky bar that still covers it. Works inside the inert main column too.
 */
function bringIntoView(el: Element, pad: number): void {
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  const area = scrollArea(el)
  if (!area) return
  const seen = visibleArea(el, area)
  const r = el.getBoundingClientRect()
  const top = r.top - pad
  const bottom = r.bottom + pad
  let dy = 0
  // Too tall to fit: its top shows; otherwise whichever edge is hidden comes into sight.
  if (bottom - top > seen.h || top < seen.y) dy = top - seen.y
  else if (bottom > seen.y + seen.h) dy = bottom - (seen.y + seen.h)
  if (dy !== 0) area.scrollTop += dy
}

const samePlace = (a: Place | null, b: Place): boolean =>
  a !== null &&
  a.empty === b.empty &&
  a.hole.x === b.hole.x &&
  a.hole.y === b.hole.y &&
  a.hole.w === b.hole.w &&
  a.hole.h === b.hole.h &&
  a.card.x === b.card.x &&
  a.card.y === b.card.y &&
  a.card.side === b.card.side &&
  a.card.w === b.card.w &&
  a.card.h === b.card.h

/**
 * The first-time tour (first-time experience design 2026-12-05): a veil over the window with a
 * rounded hole round the thing each stop is about, and a card beside it that explains it. The
 * host shows the right screen for each stop when told by `onStop`; the tour finds the stop's
 * `data-tour` element on the next frame and cuts the hole round it. Keys: → and Enter next, ←
 * back, Esc skips. After the last stop a short closing card ends the tour.
 */
export function Tour({
  motion,
  onStop,
  onEnd
}: {
  /** Whether the hole and card glide between stops (Appearance › Motion). */
  motion: boolean
  /** A stop is shown: the host switches to its screen. */
  onStop: (stop: Stop) => void
  /** The tour is over, by Done (after the closing card) or by Skip. Called once. */
  onEnd: (how: 'done' | 'skip') => void
}): JSX.Element {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [closing, setClosing] = useState(false)
  const [place, setPlace] = useState<Place | null>(null)
  // The first placement lands at once; only later moves glide.
  const [glide, setGlide] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const stop = STOPS[index]
  const last = index === STOPS.length - 1

  const onStopRef = useRef(onStop)
  const onEndRef = useRef(onEnd)
  useLayoutEffect(() => {
    onStopRef.current = onStop
    onEndRef.current = onEnd
  })

  const ended = useRef(false)
  const end = useCallback((how: 'done' | 'skip'): void => {
    if (ended.current) return
    ended.current = true
    onEndRef.current(how)
  }, [])

  const next = useCallback((): void => {
    if (last) setClosing(true)
    else setIndex((i) => i + 1)
  }, [last])
  const back = useCallback((): void => setIndex((i) => Math.max(0, i - 1)), [])

  // Each stop: tell the host, then find the target from the next frame on and keep the hole on it.
  useEffect(() => {
    const target = closing ? null : stop.target
    if (!closing) onStopRef.current(stop)
    const started = Date.now()
    let frame = 0
    let watched: Element | null = null
    // The target scrolled into sight for this stop (once, so he can scroll it away himself).
    let shown: Element | null = null
    const later = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    if (cardRef.current) resized?.observe(cardRef.current)
    // A target that moves without changing size (an anchor positioned by style) is no resize.
    const moved = typeof MutationObserver === 'undefined' ? null : new MutationObserver(later)

    function measure(): void {
      const el = target ? document.querySelector(`[data-tour="${target}"]`) : null
      if (target && !el && Date.now() - started < FIND_FOR) {
        frame = requestAnimationFrame(measure)
        return
      }
      if (el !== watched) {
        if (watched) resized?.unobserve(watched)
        moved?.disconnect()
        if (el) {
          resized?.observe(el)
          moved?.observe(el, { attributes: true, attributeFilter: ['style', 'class'] })
        }
        watched = el
      }
      const view = { w: window.innerWidth, h: window.innerHeight }
      const c = cardRef.current?.getBoundingClientRect()
      // Its own width (as the CSS gives it), not the squeezed one a last placement left.
      // And its whole height, not the cut one a last placement left: its words may be scrolling.
      const words = cardRef.current?.querySelector<HTMLElement>('.tour-card-content')
      const card = {
        w: c ? Math.min(CARD_W, view.w - 24) : 0,
        h: c ? c.height + (words ? words.scrollHeight - words.clientHeight : 0) : 0
      }
      let placed: Place
      if (el) {
        if (el !== shown) {
          shown = el
          bringIntoView(el, stop.pad)
        }
        const grown = holeFor(boxOf(el.getBoundingClientRect()), stop.pad, view)
        // Only what can be seen of it: the hole never spills over the bars pinned over its scroll
        // area, or past the area's edge.
        const area = scrollArea(el)
        const hole = area ? clipBox(grown, visibleArea(el, area)) : grown
        placed = { hole, empty: false, card: placeCard(hole, card, view) }
      } else {
        placed = {
          hole: { x: view.w / 2, y: view.h / 2, w: 0, h: 0 },
          empty: true,
          card: { x: Math.max(12, (view.w - card.w) / 2), y: Math.max(12, (view.h - card.h) / 2) }
        }
      }
      setPlace((prev) => (samePlace(prev, placed) ? prev : placed))
    }

    later()
    window.addEventListener('resize', later)
    // A scroll anywhere (the main column's own scroll does not bubble) moves the target too.
    window.addEventListener('scroll', later, true)
    return () => {
      cancelAnimationFrame(frame)
      resized?.disconnect()
      moved?.disconnect()
      window.removeEventListener('resize', later)
      window.removeEventListener('scroll', later, true)
    }
  }, [stop, closing])

  const placed = place !== null
  useEffect(() => {
    if (!placed) return
    const frame = requestAnimationFrame(() => setGlide(true))
    return () => cancelAnimationFrame(frame)
  }, [placed])

  // Focus: on Next whenever a stop is shown; on the card itself while it says goodbye.
  useEffect(() => {
    if (closing) cardRef.current?.focus({ preventScroll: true })
    else nextRef.current?.focus({ preventScroll: true })
  }, [index, closing])

  // The closing card ends the tour on its own after a moment.
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => end('done'), CLOSE_AFTER)
    return () => clearTimeout(timer)
  }, [closing, end])

  // Keys belong to the tour while it runs. Captured on the window so nothing behind reacts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing) return
      const handled = (): void => {
        e.preventDefault()
        e.stopPropagation()
      }
      // Over, and fading out: the keys still go nowhere, and the tour stays where it ended.
      if (ended.current) return handled()
      // A held key repeats: only the first press counts, so holding Enter at Done can't skip
      // past the closing card, nor a held arrow run through the stops.
      if (e.repeat && e.key !== 'Tab') return handled()
      if (closing) {
        handled()
        end('done')
        return
      }
      const card = cardRef.current
      if (e.key === 'Escape') {
        handled()
        end('skip')
      } else if (e.key === 'ArrowRight') {
        handled()
        next()
      } else if (e.key === 'ArrowLeft') {
        handled()
        back()
      } else if (e.key === 'Enter') {
        handled()
        // Enter on Skip or Back does what that button says; anywhere else it goes on.
        const on = document.activeElement
        if (on instanceof HTMLButtonElement && on !== nextRef.current && card?.contains(on))
          on.click()
        else next()
      } else if (e.key === 'Tab' && card) {
        handled()
        const items = Array.from(card.querySelectorAll<HTMLElement>('button:not(:disabled)'))
        if (items.length === 0) return
        const at = items.indexOf(document.activeElement as HTMLElement)
        const to = e.shiftKey
          ? items[at <= 0 ? items.length - 1 : at - 1]
          : items[at === -1 || at === items.length - 1 ? 0 : at + 1]
        to.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closing, next, back, end])

  const rowName = (row: (typeof ROWS)[number]): string =>
    row === 'mode'
      ? `${t('app.home.modes.teach')} / ${t('app.home.modes.practice')} / ${t('app.home.modes.project')}`
      : row === 'style'
        ? `${t('app.options.voice')} / ${t('app.options.shape')}`
        : t(`app.options.${row}`)

  return (
    <div
      className="tour"
      data-motion={motion ? 'on' : 'off'}
      data-glide={glide || undefined}
      onPointerDown={() => {
        if (closing) end('done')
      }}
      onMouseDown={(e) => {
        // A click on the veil keeps the focus in the card.
        if (!cardRef.current?.contains(e.target as Node)) e.preventDefault()
      }}
    >
      {place && (
        <div
          className="tour-hole"
          aria-hidden="true"
          data-empty={place.empty || undefined}
          style={{
            left: place.hole.x,
            top: place.hole.y,
            width: place.hole.w,
            height: place.hole.h
          }}
        />
      )}
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('app.tour.label')}
        tabIndex={-1}
        data-placed={placed || undefined}
        data-side={place?.card.side}
        data-closing={closing || undefined}
        style={
          place
            ? {
                left: place.card.x,
                top: place.card.y,
                width: place.card.w,
                maxHeight: place.card.h
              }
            : undefined
        }
      >
        {closing ? (
          <div key="end" className="tour-card-content">
            <h2 className="tour-title">{t('app.tour.end.title')}</h2>
            <p className="tour-body">{t('app.tour.end.body')}</p>
          </div>
        ) : (
          <div key={stop.id} className="tour-card-content">
            <p className="tour-meta">
              <span>{t('app.tour.count', { n: index + 1, total: STOPS.length })}</span>
              <span aria-hidden="true">·</span>
              <span>{t(`app.tour.${stop.id}.kicker`)}</span>
            </p>
            <h2 className="tour-title">{t(`app.tour.${stop.id}.title`)}</h2>
            <p className="tour-body">{t(`app.tour.${stop.id}.body`)}</p>
            {stop.id === 'start' && (
              <table className="tour-rows">
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row}>
                      <th scope="row">{rowName(row)}</th>
                      <td>{t(`app.tour.start.rows.${row}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {!closing && (
          <div className="tour-actions">
            <button type="button" className="btn btn-quiet tour-skip" onClick={() => end('skip')}>
              {t('app.tour.skip')}
            </button>
            {index > 0 && (
              <button type="button" className="btn btn-quiet" onClick={back}>
                {t('app.tour.back')}
              </button>
            )}
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
              {last ? (
                t('app.tour.done')
              ) : (
                <>
                  {t('app.tour.next')}
                  <span aria-hidden="true">→</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
