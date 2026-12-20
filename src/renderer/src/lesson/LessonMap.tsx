import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { PlanNode } from '../../../core/types'
import { waitsFor } from '../../../core/lesson/plan-shape'
import { Glyph } from '../components/icons'
import { CurveArt } from './CurveArt'
import { stepStands, usePlanShape } from './useCurve'
import { layoutTree } from './curveGeometry'
import { TREE_INK, treeFrame } from './treeFrame'

/** How wide the names beside the tree are, at most. */
const NAMES = 480
/** A name's line height (px) and about how wide a letter is. */
const TEXT = { line: 23, letter: 8.7 } as const
/** The room a button under a name takes. */
const ACTION = 36
/** The most of the window the plan covers, and its largest size (the same numbers as its CSS). */
const COVER = { share: 0.86, wide: 1120, tall: 880, margin: 96 } as const

/**
 * The lesson map (fix run B, 2026-12-13): a press on the small tree opens the whole plan, large,
 * with every step named. It covers most of the window and the rest goes a little dim (his
 * correction after sitting 1: no small panel in between). A press on a point or its name picks
 * that step and offers what can be done with it: "Go here" for a step that is open, its page for
 * one he has been through, what it waits for otherwise. Esc, the close button or a press on the
 * dimmed part closes it.
 */
export function LessonMap(props: {
  plan: PlanNode[]
  /** Ids of the steps that come with a visual. */
  visuals?: ReadonlySet<string>
  rights?: number
  colour: string | null
  /** Whether he may start a step himself now (the lesson is being taught). */
  canJump: boolean
  /** The tutor is answering: "Go here" waits. */
  busy?: boolean
  onJump: (id: string) => void
  onShow: (id: string) => void
  onClose: () => void
  /** Shown above the tree: a project's "done" card, always one look away (v0.3.0). */
  pinned?: ReactNode
}): JSX.Element {
  const { t } = useTranslation()
  const { plan } = props
  const titleId = useId()
  const [win, setWin] = useState(() => ({
    w: window.innerWidth || 1200,
    h: window.innerHeight || 800
  }))
  const [picked, setPicked] = useState<string | null>(
    () => plan.find((p) => p.status === 'current')?.id ?? null
  )
  const [lit, setLit] = useState<string | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const shape = usePlanShape(plan)
  const wide = Math.min(COVER.wide, win.w * COVER.share)
  const tall = Math.min(COVER.tall, win.h * COVER.share, win.h - COVER.margin)
  const frame = treeFrame('full', shape, tall - 104)
  const layout = layoutTree(shape, frame)
  const ink = TREE_INK.full
  const stands = stepStands(plan)

  // Opened: the step he is on takes the focus and the app behind stops answering; closed, the
  // focus goes back to where it was.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const app = document.getElementById('root')
    app?.setAttribute('inert', '')
    const here = panel.current?.querySelector<HTMLElement>('[aria-current="step"]')
    const target = here ?? panel.current?.querySelector<HTMLElement>('.map-close')
    target?.focus({ preventScroll: true })
    const resize = (): void =>
      setWin({ w: window.innerWidth || 1200, h: window.innerHeight || 800 })
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      app?.removeAttribute('inert')
      previous?.focus?.()
    }
  }, [])

  // Esc closes it, before anything under it hears the key.
  const { onClose } = props
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  // The names stand in one column right of the tree, each level with its point, and move down
  // only as far as they must to stay clear of the name above.
  const namesWide = Math.min(NAMES, Math.max(220, wide - frame.width - 120))
  const line = TEXT.line
  const perLine = Math.max(10, Math.floor((namesWide - 30) / TEXT.letter))
  const linesOf = (text: string): number => Math.min(4, Math.ceil(text.length / perLine))
  const waitsText = (p: PlanNode): string =>
    t('lesson.map.waits_for', {
      steps: waitsFor(plan, p.id)
        .map((w) => w.title)
        .join(', ')
    })
  const rows = plan
    .map((p) => {
      const stand = stands.get(p.id)!
      const more =
        p.id !== picked
          ? 0
          : stand === 'later'
            ? linesOf(waitsText(p)) * 17 + 6
            : stand === 'open' && !props.canJump
              ? 0
              : ACTION
      return { p, stand, point: layout.points.get(p.id)!, tall: linesOf(p.title) * line + more }
    })
    .filter((r) => r.point)
    .sort((a, b) => a.point.y - b.point.y)
  const tops = new Map<string, number>()
  let floor = -Infinity
  for (const r of rows) {
    const top = Math.max(r.point.y - line / 2 - 1, floor)
    tops.set(r.p.id, top)
    floor = top + r.tall + 7
  }
  const nameX = frame.width + 4
  const artTall = Math.max(frame.height, Number.isFinite(floor) ? floor : 0)

  return createPortal(
    // A press on the dimmed part closes it; one that starts inside the plan does not.
    <div
      className="map-veil"
      style={props.colour ? ({ '--subject': props.colour } as CSSProperties) : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="lesson-map"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panel}
      >
        <div className="map-bar">
          <h2 className="pop-title map-title" id={titleId}>
            {t('lesson.top_bar.plan_label')}
          </h2>
          <button
            type="button"
            className="map-btn map-close"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <Glyph name="close" />
          </button>
        </div>
        <div className="map-scroll">
          {props.pinned}
          <div
            className="map-art"
            style={
              {
                width: frame.width + namesWide + 4,
                height: artTall,
                '--map-line': `${line}px`
              } as CSSProperties
            }
          >
            <CurveArt
              plan={plan}
              frame={frame}
              layout={layout}
              stroke={ink.stroke}
              ring={ink.ring}
              rights={props.rights}
              lit={lit}
              draw
            />
            <svg
              className="map-leads"
              width={frame.width + namesWide + 4}
              height={artTall}
              aria-hidden="true"
            >
              {rows.map((r) => {
                const x1 = r.point.x + ink.ring + 6
                const x2 = nameX - 6
                const y2 = tops.get(r.p.id)! + line / 2 + 1
                const mid = (x1 + x2) / 2
                return (
                  <path
                    key={r.p.id}
                    data-on={r.p.id === picked || r.p.id === lit || undefined}
                    d={`M${x1.toFixed(1)} ${r.point.y.toFixed(1)}C${mid.toFixed(1)} ${r.point.y.toFixed(1)} ${mid.toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                  />
                )
              })}
            </svg>
            <ol className="map-steps">
              {plan.map((p, i) => {
                const point = layout.points.get(p.id)
                if (!point) return null
                const stand = stands.get(p.id)!
                const top = tops.get(p.id)
                const on = picked === p.id
                const name = t('lesson.top_bar.step_name', {
                  n: i + 1,
                  title: p.title,
                  state: t(`lesson.top_bar.state.${stand}`)
                })
                return (
                  <li key={p.id} className="map-step" data-state={stand} data-on={on || undefined}>
                    <button
                      type="button"
                      className="map-point"
                      style={{ left: point.x, top: point.y }}
                      aria-current={stand === 'current' ? 'step' : undefined}
                      aria-pressed={on}
                      aria-label={name}
                      onPointerEnter={() => setLit(p.id)}
                      onPointerLeave={() => setLit((l) => (l === p.id ? null : l))}
                      // A focus from the keyboard points at the step, as the pointer does.
                      onFocus={(e) => {
                        if (e.currentTarget.matches(':focus-visible')) setLit(p.id)
                      }}
                      onBlur={() => setLit((l) => (l === p.id ? null : l))}
                      onClick={() => setPicked(p.id)}
                    />
                    {top !== undefined && (
                      <div
                        className="map-name"
                        style={{ left: nameX, top, width: namesWide }}
                        onPointerEnter={() => setLit(p.id)}
                        onPointerLeave={() => setLit((l) => (l === p.id ? null : l))}
                        onClick={() => setPicked(p.id)}
                      >
                        <span className="map-name-n">{i + 1}</span>
                        <span className="map-name-title">
                          {p.title}
                          {props.visuals?.has(p.id) && (
                            <span
                              className="map-step-visual"
                              title={t('lesson.top_bar.with_visual')}
                            >
                              <Glyph name="visual" size={13} />
                              <span className="visually-hidden">
                                {t('lesson.top_bar.with_visual')}
                              </span>
                            </span>
                          )}
                        </span>
                        {on && stand === 'later' && (
                          <span className="map-waits">{waitsText(p)}</span>
                        )}
                        {on && stand === 'open' && props.canJump && (
                          <button
                            type="button"
                            className="map-go"
                            disabled={props.busy}
                            title={props.busy ? t('lesson.map.wait') : undefined}
                            onClick={() => props.onJump(p.id)}
                          >
                            {t('lesson.map.go')}
                          </button>
                        )}
                        {on && (stand === 'done' || stand === 'current') && (
                          <button
                            type="button"
                            className="map-go"
                            onClick={() => props.onShow(p.id)}
                          >
                            {t('lesson.map.show')}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
