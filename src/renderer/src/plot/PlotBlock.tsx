import { lazy, Suspense, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { parsePlotSpec } from '../../../core/plot/spec'

// Compute Engine is large: it loads with the first plot, not with the app.
const PlotChecked = lazy(() => import('./PlotChecked'))

/** What the plot card shows instead when the block can't be drawn (or is still being written). */
export function PlotNote({ source }: { source: string }): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="plot-note">
      <p>{t('lesson.plot.couldnt_draw')}</p>
      <pre>{source}</pre>
    </div>
  )
}

/** A fenced ```plot block in Claude's text (final-version design §9). */
export function PlotBlock({ source }: { source: string }): JSX.Element {
  const { t } = useTranslation()
  const r = parsePlotSpec(source)
  // While Claude is still writing the block its JSON is cut short: hold the space quietly
  // rather than flash "couldn't be drawn" on every plot.
  if (!r.ok && !source.trimEnd().endsWith('}'))
    return (
      <div
        className="plot-card plot-loading"
        aria-busy="true"
        aria-label={t('lesson.plot.drawing')}
      />
    )
  if (!r.ok) return <PlotNote source={source} />
  return (
    <Suspense fallback={<div className="plot-card plot-loading" aria-busy="true" />}>
      <PlotChecked spec={r.spec} source={source} />
    </Suspense>
  )
}
