import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { renderMermaid } from './mermaid-render'
import { useAppearance } from '../scenes/useAppearance'

/** A Mermaid diagram from teacher text. If it can't be drawn, its source is shown instead. */
export function Diagram({ source }: { source: string }): JSX.Element {
  const { t } = useTranslation()
  const { night } = useAppearance()
  const [svg, setSvg] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    renderMermaid(source).then(
      (s) => {
        if (!live) return
        setSvg(s)
        setFailed(false)
      },
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
    // Redrawn when the look changes, so the diagram's colours follow day and night.
  }, [source, night])

  if (failed)
    return (
      <figure className="diagram diagram-failed">
        <figcaption className="muted">{t('lesson.diagram.failed')}</figcaption>
        <pre>
          <code>{source}</code>
        </pre>
      </figure>
    )
  return (
    <figure
      className="diagram"
      data-look={night ? 'night' : 'day'}
      role="img"
      aria-label={t('lesson.diagram.label')}
      aria-busy={svg === null}
      // Mermaid's output, sanitised by Mermaid itself under securityLevel 'strict'.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  )
}
