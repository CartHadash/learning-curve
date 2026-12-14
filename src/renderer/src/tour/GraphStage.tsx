import { useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { GraphMap } from '../graph/GraphMap'
import { FADING_ID, exampleGraph } from './examples'
import { useAnchorBox } from './useAnchorBox'
import { useStageMotion } from './useStageMotion'
import './tour.css'

/** The ring round the fading idea, in px (its dot is 12 px across). */
const RING = 30

const nothing = (): void => undefined
const NO_HITS = new Set<number>()

/**
 * The tour's graph stage (first-time experience design 2026-12-05, "The stages"): the real map,
 * sand and all, laid out as the Graph tab lays it out, with a fixed example graph of twelve
 * ideas. On the fading stop the one fading idea goes pale and gets a ring. Nothing on it can be
 * clicked, and it makes no call to the app.
 */
export function GraphStage({
  fadingShown,
  motion
}: {
  /** The fading stop: the fading idea is drawn pale, with a ring. */
  fadingShown: boolean
  /** Whether things may move; absent, follows the system's reduced motion setting. */
  motion?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const moving = useStageMotion(motion)
  const data = exampleGraph(t, { dim: fadingShown })
  const body = useRef<HTMLDivElement>(null)
  const dot = useAnchorBox(body, (b) => b.querySelector(`[data-idea="${FADING_ID}"] .graph-dot`))

  return (
    <div
      className="graph-page tour-stage"
      data-tour-stage="graph"
      data-motion={moving ? undefined : 'off'}
      aria-hidden="true"
      inert
    >
      <div className="graph-screen">
        <header className="graph-head">
          <h1 className="graph-title">{t('graph.screen.title')}</h1>
          <span className="graph-count">
            {t('graph.screen.count', { count: data.ideas.length })}
          </span>
          <input
            type="search"
            className="graph-search"
            placeholder={t('graph.screen.search')}
            tabIndex={-1}
            readOnly
          />
          <div className="graph-tabs" role="tablist" aria-label={t('graph.screen.tabs_label')}>
            {(['graph', 'chains'] as const).map((which) => (
              <button
                key={which}
                role="tab"
                className="graph-tab"
                aria-selected={which === 'graph'}
                tabIndex={-1}
              >
                {which === 'graph' ? t('graph.screen.tab_graph') : t('graph.chains.tab')}
              </button>
            ))}
          </div>
          <span className="tour-example-label tour-example-label-end">
            {t('app.tour.example_label')}
          </span>
        </header>

        <div className="graph-body graph-body-map tour-anchor-host" ref={body}>
          <div className="graph-map-wrap" data-tour="map">
            <GraphMap
              data={data}
              selected={null}
              highlight={NO_HITS}
              onSelect={nothing}
              keepPins={false}
            />
          </div>
          <div className="idea-detail">
            <p className="muted idea-pick">{t('graph.screen.pick')}</p>
          </div>
          <span
            className="tour-anchor tour-ring"
            data-tour="fading"
            data-ring={fadingShown || undefined}
            style={
              dot
                ? {
                    left: dot.left + dot.width / 2 - RING / 2,
                    top: dot.top + dot.height / 2 - RING / 2,
                    width: RING,
                    height: RING
                  }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  )
}
