import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode
} from 'react'
import { SittingClock } from '../study/SittingClock'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'
import type { Phase, PlanNode } from '../../../core/types'
import { Glyph } from '../components/icons'
import { Popover } from '../components/menu/Popover'
import { progressLine } from './planGraph'
import { CurveArt } from './CurveArt'
import { usePlanShape } from './useCurve'
import { layoutTree } from './curveGeometry'
import { TREE_INK, treeFrame } from './treeFrame'
import { LessonMap } from './LessonMap'
import { PlanUse } from './PlanUse'

/** Where he is in the lesson, in words: read out for the tree, which shows no names. */
function caption(plan: PlanNode[] | null, phase: Phase, t: TFunction): string {
  if (!plan?.length || phase === 'probing' || phase === 'planning')
    return t(`lesson.top_bar.phase.${phase}`)
  if (phase === 'done' || plan.every((p) => p.status === 'done')) return progressLine(plan, t)
  const i = plan.findIndex((p) => p.status === 'current')
  if (i === -1) return progressLine(plan, t)
  return t('lesson.top_bar.step_of', { n: i + 1, total: plan.length, title: plan[i].title })
}

/**
 * The top of the lesson (fix run B, 2026-12-13): the lesson's name in the middle, and at the
 * right Context (the files the lesson uses and how full the tutor's memory is) and the time left
 * in this sitting. The plan is a small ink tree at the left of the window, level with its middle:
 * points and strands, no names. A press on it opens the lesson map.
 */
export function LessonTopBar(props: {
  title: string
  plan: PlanNode[] | null
  /** Ids of the steps that come with a visual. */
  visuals?: ReadonlySet<string>
  phase: Phase
  /** The lesson's subject colour, for the ink. */
  colour: string | null
  /** What Context shows: the lesson's files. Absent where there is nothing to open (the tour). */
  context?: ReactNode
  /** How full Claude's memory of the lesson is, 0–100 (study tools design §3); null: unknown. */
  memory?: number | null
  /** Opens the lesson's summary sheet; with `tags`, Context's own "This lesson" section. */
  onSummary?: () => void
  /** The lesson's topic tags, shown in that section. */
  tags?: ReactNode
  /** Right answers so far in the step he is on: the dot glows a little wider with each. */
  rights?: number
  /** The tutor is answering, so a step picked on the map has to wait. */
  busy?: boolean
  /** He picked an open step on the map. Absent where the plan is only shown. */
  onJump?: (id: string) => void
  /** He asked for a step he has been through: show its page of the lesson. */
  onShowStep?: (id: string) => void
  /** A project's agreed "done" card, pinned at the top of the plan (v0.3.0). */
  doneCard?: ReactNode
  /** A code project: opens and closes its panel (12-16 design). Absent: no panel button. */
  onProject?: () => void
  projectOpen?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const plan = props.plan ?? []
  const [map, setMap] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const contextBtn = useRef<HTMLButtonElement>(null)

  // The tree is as tall as the plan needs, and never taller than most of the window.
  const [room, setRoom] = useState(() => (window.innerHeight || 800) * 0.62)
  useEffect(() => {
    const resize = (): void => setRoom((window.innerHeight || 800) * 0.62)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const shape = usePlanShape(plan)
  const frame = treeFrame('rail', shape, Math.min(room, 460))
  const layout = layoutTree(shape, frame)

  // Where he is, in words. The screen shows the tree and no line of text, so this is read out
  // (and again when the step changes), and is the tree's tip.
  const where = caption(props.plan, props.phase, t)
  const whereId = useId()

  return (
    <div
      className="lesson-top lesson-bar"
      style={props.colour ? ({ '--subject': props.colour } as CSSProperties) : undefined}
    >
      <h1 className="lesson-title" title={props.title}>
        {props.title}
      </h1>
      <p className="visually-hidden" role="status" id={whereId}>
        {where}
      </p>
      <div className="lesson-tools">
        {props.context !== undefined && (
          <>
            <button
              ref={contextBtn}
              className="lesson-top-btn"
              aria-label={t('lesson.top_bar.context')}
              title={t('lesson.top_bar.context')}
              aria-haspopup="dialog"
              aria-expanded={contextOpen}
              onClick={() => setContextOpen((o) => !o)}
            >
              <Glyph name="context" size={18} on={contextOpen} />
            </button>
            <Popover
              anchor={contextBtn}
              open={contextOpen}
              prefer="below"
              role="dialog"
              label={t('lesson.top_bar.context')}
              className="context-pop"
              onClose={() => setContextOpen(false)}
            >
              <h2 className="pop-title">{t('lesson.top_bar.files_title')}</h2>
              {props.context}
              {props.memory != null && (
                <p className="context-memory">
                  <MemoryRing percent={props.memory} />
                  {t('lesson.top_bar.memory', { percent: props.memory })}
                </p>
              )}
              {(props.onSummary || props.tags) && (
                <section className="context-lesson">
                  <h2 className="pop-title">{t('lesson.top_bar.this_lesson')}</h2>
                  {props.onSummary && (
                    <button
                      type="button"
                      className="btn lesson-menu-action"
                      onClick={() => {
                        setContextOpen(false)
                        props.onSummary?.()
                      }}
                    >
                      {t('lesson.view.summary_sheet')}
                    </button>
                  )}
                  {props.tags}
                </section>
              )}
              {contextOpen && <PlanUse />}
            </Popover>
          </>
        )}
        {props.onProject && (
          <button
            type="button"
            className="lesson-top-btn"
            aria-label={t('lesson.top_bar.project')}
            title={t('lesson.top_bar.project')}
            aria-expanded={!!props.projectOpen}
            onClick={props.onProject}
          >
            <Glyph name="project" size={18} on={props.projectOpen} />
          </button>
        )}
        <SittingClock />
      </div>

      {plan.length > 0 && (
        <button
          type="button"
          className="lesson-tree"
          aria-label={t('lesson.top_bar.plan_label')}
          aria-describedby={whereId}
          title={where}
          aria-haspopup="dialog"
          aria-expanded={map}
          style={{ width: frame.width + 28, height: frame.height + 20 }}
          onClick={() => setMap((m) => !m)}
        >
          <CurveArt
            plan={plan}
            frame={frame}
            layout={layout}
            stroke={TREE_INK.rail.stroke}
            ring={TREE_INK.rail.ring}
            rights={props.rights}
          />
        </button>
      )}

      {map && (
        <LessonMap
          plan={plan}
          visuals={props.visuals}
          rights={props.rights}
          colour={props.colour}
          canJump={props.phase === 'teaching' && !!props.onJump}
          busy={props.busy}
          pinned={props.doneCard}
          onJump={(id) => {
            setMap(false)
            props.onJump?.(id)
          }}
          onShow={(id) => {
            setMap(false)
            props.onShowStep?.(id)
          }}
          onClose={() => setMap(false)}
        />
      )}
    </div>
  )
}

/**
 * A small ring: how much of Claude's memory (its context window) this lesson fills. Long lessons
 * are compacted automatically before it gets full, so this is for curiosity, not a warning.
 */
function MemoryRing({ percent }: { percent: number }): JSX.Element {
  const r = 6
  const c = 2 * Math.PI * r
  return (
    <span className="memory-ring" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r={r} className="memory-track" />
        <circle
          cx="8"
          cy="8"
          r={r}
          className="memory-fill"
          strokeDasharray={`${(c * percent) / 100} ${c}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
    </span>
  )
}
