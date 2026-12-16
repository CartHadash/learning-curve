import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../components/icons'
import type { Demo } from '../../../core/types'
import type { Appearance } from '../../../shared/ipc'
import { kitLook } from '../../../shared/look'
import { APPEARANCE_CHANGED } from '../home/useAppearance'
import { readActivity } from '../../../core/engine/visual-activity'

const MIN_VISUAL_HEIGHT = 240
const MAX_VISUAL_HEIGHT = 760
/** Until a page says how tall it is; pages from before they could say stay at this. */
const START_HEIGHT = 460
/** The frame's own border, top and bottom. */
const BORDER = 2

/** The height in a page's message, within limits; null for any other message. */
function heightIn(data: unknown): number | null {
  const d = data as { type?: unknown; height?: unknown } | null
  if (typeof d !== 'object' || d?.type !== 'lc-visual-height') return null
  if (typeof d.height !== 'number' || !Number.isFinite(d.height)) return null
  return Math.min(MAX_VISUAL_HEIGHT, Math.max(MIN_VISUAL_HEIGHT, d.height)) + BORDER
}

/**
 * Passes on what he did inside the visual (its own questions answered, settings tried, replays),
 * heard only from this frame and checked before it goes, so the tutor hears of it with his next
 * turn (Build B). `onTried` says that something was passed on.
 */
function useActivity(
  frame: RefObject<HTMLIFrameElement | null>,
  id: string,
  onTried: () => void
): void {
  useEffect(() => {
    const hear = (e: MessageEvent): void => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      if (!readActivity(e.data)) return
      onTried()
      void window.lc.invoke('demo:activity', { id, message: e.data }).catch(() => undefined)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [frame, id, onTried])
}

/**
 * An interactive visual under the teacher's text. The page comes from its own lc-demo:// address
 * and runs in a sandbox that allows its scripts but gives it no access to the app, other pages or
 * the network (see DEMO_CSP). All it can tell the lesson is how tall it is, and what he did in it.
 */
export function DemoCard({
  demo,
  onResize,
  onInView
}: {
  demo: Demo
  /** After the frame has changed height, so a lesson read at the bottom can stay there. */
  onResize?: () => void
  /** Whether a fair part of the card is on screen; false too when the card goes away. */
  onInView?: (id: string, inView: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const cardRef = useRef<HTMLElement>(null)
  const [full, setFull] = useState(false)
  const [tried, setTried] = useState(demo.tried === true)
  const markTried = useCallback(() => setTried(true), [])
  const { id } = demo

  useEffect(() => {
    const card = cardRef.current
    if (!card || !onInView || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => onInView(id, entries.at(-1)?.isIntersecting ?? false),
      // The message box covers the bottom of the lesson.
      { threshold: 0.25, rootMargin: '0px 0px -110px 0px' }
    )
    io.observe(card)
    return () => {
      io.disconnect()
      onInView(id, false)
    }
  }, [id, onInView])

  return (
    <figure
      className="demo-card"
      data-status={demo.status}
      data-visual={id}
      ref={cardRef}
      tabIndex={-1}
      aria-label={demo.title}
    >
      <figcaption className="demo-title">
        <span>{demo.title}</span>
        {demo.status === 'done' && (
          <button
            type="button"
            className="map-btn demo-full-btn"
            aria-label={t('lesson.demo.full_window')}
            title={t('lesson.demo.full_window')}
            onClick={() => setFull(true)}
          >
            <Glyph name="expand" />
          </button>
        )}
        {demo.status === 'pending' && (
          <span className="demo-status muted" role="status">
            <span className="pulse" aria-hidden="true" /> {t('lesson.demo.building')}
          </span>
        )}
      </figcaption>
      {demo.status === 'done' && (
        <VisualFrame demo={demo} onResize={onResize} onTried={markTried} />
      )}
      {demo.status === 'done' && tried && (
        <p className="demo-note muted">{t('lesson.demo.tutor_sees')}</p>
      )}
      {demo.status === 'error' && (
        <div className="demo-error">
          <p>{demo.error}</p>
          <TryAgain id={id} />
        </div>
      )}
      {full && <FullVisual demo={demo} onClose={() => setFull(false)} onTried={markTried} />}
    </figure>
  )
}

/**
 * The same visual over the whole window, the rest dimmed (the plan map's veil and glass). Esc, the
 * close button or a press on the dimmed part close it, and the focus goes back where it was.
 */
function FullVisual({
  demo,
  onClose,
  onTried
}: {
  demo: Demo
  onClose: () => void
  onTried: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  useActivity(frameRef, demo.id, onTried)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const app = document.getElementById('root')
    app?.setAttribute('inert', '')
    closeRef.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      app?.removeAttribute('inert')
      previous?.focus?.({ preventScroll: true })
    }
  }, [onClose])

  return createPortal(
    <div
      className="map-veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="lesson-map visual-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="map-bar">
          <h2 className="pop-title map-title" id={titleId}>
            {demo.title}
          </h2>
          <button
            type="button"
            ref={closeRef}
            className="map-btn map-close"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <Glyph name="close" />
          </button>
        </div>
        <iframe
          ref={frameRef}
          className="demo-frame visual-full-frame"
          title={demo.title}
          // ?full tells the page it has the window, so it lays itself out wide.
          src={`lc-demo://${demo.id}/?full`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>,
    document.body
  )
}

function VisualFrame({
  demo,
  onResize,
  onTried
}: {
  demo: Demo
  onResize?: () => void
  onTried: () => void
}): JSX.Element {
  const ref = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(START_HEIGHT)
  useActivity(ref, demo.id, onTried)

  useEffect(() => {
    const hear = (e: MessageEvent): void => {
      if (e.source !== ref.current?.contentWindow) return
      const h = heightIn(e.data)
      if (h !== null) setHeight(h)
    }
    // A change in "Your look" reaches an open visual at once (the page was told the look it was
    // served with; this is for the one already on screen).
    const look = (e: Event): void => {
      const choice = (e as CustomEvent<Appearance>).detail?.look
      if (!choice) return
      ref.current?.contentWindow?.postMessage({ type: 'lc-look', look: kitLook(choice) }, '*')
    }
    window.addEventListener('message', hear)
    window.addEventListener(APPEARANCE_CHANGED, look)
    return () => {
      window.removeEventListener('message', hear)
      window.removeEventListener(APPEARANCE_CHANGED, look)
    }
  }, [])

  const last = useRef(height)
  useLayoutEffect(() => {
    if (last.current === height) return
    last.current = height
    onResize?.()
  }, [height, onResize])

  return (
    <iframe
      className="demo-frame"
      ref={ref}
      title={demo.title}
      src={`lc-demo://${demo.id}/`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={{ height }}
    />
  )
}

/** Only on a failed card, so a second failure brings a fresh button. */
function TryAgain({ id }: { id: string }): JSX.Element {
  const { t } = useTranslation()
  const [asked, setAsked] = useState(false)
  return (
    <button
      type="button"
      className="btn"
      disabled={asked}
      onClick={() => {
        setAsked(true)
        // The card hears how it goes through the lesson's updates.
        void window.lc.invoke('demo:retry', { id }).catch(() => setAsked(false))
      }}
    >
      {t('lesson.demo.try_again')}
    </button>
  )
}
