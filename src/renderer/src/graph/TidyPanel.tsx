import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TidyPreview } from '../../../core/graph/tidy'
import { MarkdownMath } from '../lesson/MarkdownMath'

const clean = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/**
 * The tidy-up (knowledge graph design 2026-12-02): Claude proposes how the ideas fold into
 * concepts, and nothing changes until he presses Apply. The ideas each concept absorbs are listed
 * under it, so he can see what goes where.
 */
export function TidyPanel({
  textOf,
  onDone,
  onCancel
}: {
  /** The current text of an idea, to show what a concept absorbs. */
  textOf: (id: number) => string | null
  onDone: () => void
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<TidyPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    let live = true
    window.lc.invoke('graph:tidy-preview', undefined).then(
      (p) => live && setPreview(p),
      (e: unknown) => live && setError(clean(e))
    )
    return () => {
      live = false
    }
  }, [])

  const after = preview ? countAfter(preview) : 0
  return (
    <section className="tidy-panel" aria-label={t('graph.tidy.title')}>
      <h2 className="tidy-title">{t('graph.tidy.title')}</h2>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : !preview ? (
        <p className="muted">{t('graph.tidy.reading')}</p>
      ) : (
        <>
          <p className="tidy-summary">
            {t('graph.tidy.summary', { count: preview.before, after })}
          </p>
          <ol className="tidy-list">
            {preview.concepts.map((c) => (
              <li key={c.from[0]} className="tidy-concept">
                <div className="tidy-text">
                  <MarkdownMath markdown={c.text} inline />
                </div>
                {(c.tag || c.area) && (
                  <p className="idea-labels">{[c.tag, c.area].filter(Boolean).join(' · ')}</p>
                )}
                {c.example && (
                  <p className="tidy-example">
                    <span className="field-label">{t('graph.card.for_example')} </span>
                    <MarkdownMath markdown={c.example} inline />
                  </p>
                )}
                {c.from.length > 1 && (
                  <ul className="tidy-from muted">
                    {c.from.map((id) => (
                      <li key={id}>{textOf(id) ?? t('graph.tidy.idea_n', { id })}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <p className="muted tidy-note">{t('graph.tidy.carry_over')}</p>
        </>
      )}
      <div className="tidy-actions">
        {preview && !error && (
          <button
            className="btn btn-primary"
            disabled={applying}
            onClick={() => {
              setApplying(true)
              void window.lc
                .invoke('graph:tidy-apply', { concepts: preview.concepts })
                .then(onDone, (e: unknown) => {
                  setApplying(false)
                  setError(clean(e))
                })
            }}
          >
            {applying ? t('graph.tidy.applying') : t('graph.tidy.apply')}
          </button>
        )}
        <button className="btn" onClick={onCancel}>
          {error ? t('common.close') : t('common.cancel')}
        </button>
      </div>
    </section>
  )
}

/** Concepts after the tidy-up: those proposed plus the ideas it leaves alone. */
function countAfter(p: TidyPreview): number {
  const folded = p.concepts.reduce((n, c) => n + c.from.length, 0)
  return p.concepts.length + Math.max(0, p.before - folded)
}
