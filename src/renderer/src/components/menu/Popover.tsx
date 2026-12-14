import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { placeMenu, type Side } from './placement'

const CLOSE_MS = 150 // matches --dur-pop-out

const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

interface Props {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  prefer: Side
  onClose: () => void
  /** Called once each time the card has been measured and shown in its place (safe to focus in). */
  onPlaced?: () => void
  role?: 'listbox' | 'menu' | 'dialog'
  label: string
  id?: string
  className?: string
  children: ReactNode
}

/** A card pinned to the window, placed beside the pill that opened it. It owns only placement,
 *  dismissal and the open and close motion; keyboard handling inside is the children's business. */
export function Popover({
  anchor,
  open,
  prefer,
  onClose,
  onPlaced,
  role,
  label,
  id,
  className,
  children
}: Props): React.ReactElement | null {
  const el = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  const [pos, setPos] = useState<{ x: number; y: number; side: Side; originX: number } | null>(null)

  // Adjusted while rendering (not in an effect): closing starts the moment `open` turns false.
  if (open !== wasOpen) {
    setWasOpen(open)
    setClosing(!open && !reducedMotion())
    if (open) setPos(null)
  }
  const mounted = open || closing

  useEffect(() => {
    if (!closing) return
    const t = setTimeout(() => setClosing(false), CLOSE_MS)
    return () => clearTimeout(t)
  }, [closing])

  // Placed on open, and again whenever the card's size changes (a list that loads after opening).
  useLayoutEffect(() => {
    const m = el.current
    if (!open || !mounted || !m) return
    const place = (): void => {
      const a = anchor.current
      if (!a) return
      const r = a.getBoundingClientRect()
      const next = placeMenu(
        { left: r.left, top: r.top, width: r.width, height: r.height },
        { w: m.offsetWidth, h: m.offsetHeight },
        { w: window.innerWidth, h: window.innerHeight },
        prefer
      )
      setPos((p) =>
        p && p.x === next.x && p.y === next.y && p.side === next.side && p.originX === next.originX
          ? p
          : next
      )
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(place)
    ro.observe(m)
    return () => ro.disconnect()
  }, [open, mounted, prefer, anchor])

  useEffect(() => {
    if (open && pos) onPlaced?.()
    // Only a fresh placement counts; a new callback identity must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos !== null])

  useEffect(() => {
    if (!open) return
    // A card opened from inside this one (a picker in the More card) is the top one: Esc and
    // presses belong to it first.
    const onTop = (): boolean => {
      const open = document.querySelectorAll('.popover:not([data-closing])')
      return open[open.length - 1] === el.current
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !onTop()) return
      e.stopPropagation()
      onClose()
      anchor.current?.focus()
    }
    const onDown = (e: MouseEvent): void => {
      const t = e.target as Node
      if (el.current?.contains(t) || anchor.current?.contains(t)) return
      if (!onTop() && t instanceof Element && t.closest('.popover')) return
      onClose()
    }
    // The card is fixed, so it would stay put while the page under it moves: scrolling elsewhere closes it.
    const onScroll = (e: Event): void => {
      if (e.target instanceof Element && e.target.closest('.popover')) return
      onClose()
    }
    const dismiss = (): void => onClose()
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [open, onClose, anchor])

  if (!mounted) return null
  return createPortal(
    <div
      ref={el}
      id={id}
      role={role}
      aria-label={role ? label : undefined}
      aria-hidden={closing ? true : undefined}
      inert={closing}
      className={className ? `popover ${className}` : 'popover'}
      data-side={pos?.side ?? prefer}
      data-closing={closing ? '' : undefined}
      style={{
        position: 'fixed',
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        visibility: pos ? undefined : 'hidden',
        transformOrigin: pos
          ? `${pos.originX}px ${pos.side === 'below' ? 'top' : 'bottom'}`
          : undefined
      }}
    >
      {children}
    </div>,
    document.body
  )
}
