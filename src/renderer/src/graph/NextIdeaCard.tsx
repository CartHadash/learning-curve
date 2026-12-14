import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { NextIdea } from '../../../core/graph/types'
import { MarkdownMath } from '../lesson/MarkdownMath'

/**
 * A suggested next idea (knowledge graph design 2026-12-02): something a lesson pointed towards
 * but didn't teach. One click starts a lesson on it; "Not interested" hides it for good.
 */
export function NextIdeaCard({
  idea,
  areaName,
  nameOf,
  onStartLesson,
  onDismiss,
  onClose
}: {
  idea: NextIdea
  areaName: string | null
  /** How an idea it builds on is labelled: its name, or its statement cut short. */
  nameOf: (id: number) => string | null
  onStartLesson?: (goal: string) => void
  onDismiss: () => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const name = idea.name?.trim() || null
  // Named, the name heads the card (as on a learned idea) and "Not learned yet" joins the labels.
  const labels = [name && t('graph.card.not_learned_yet'), idea.tag, areaName]
    .filter(Boolean)
    .join(' · ')
  const after = idea.after.map((id) => ({ id, name: nameOf(id) })).filter((a) => a.name)
  return (
    <article
      className="idea-card"
      aria-label={t('graph.next_card.label')}
      data-named={name ? true : undefined}
    >
      <div className="idea-card-head">
        {name ? (
          <h3 className="idea-name">{name}</h3>
        ) : (
          <div className="tag">{t('graph.card.not_learned_yet')}</div>
        )}
        <button
          type="button"
          className="idea-close"
          aria-label={t('graph.card.close')}
          title={t('graph.card.close_title')}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="idea-text">
        <MarkdownMath markdown={idea.text} />
      </div>
      {labels && <p className="idea-labels">{labels}</p>}
      {after.length > 0 && (
        <div className="idea-after">
          <span className="field-label">{t('graph.card.builds_on')}</span>
          <ul>
            {after.map((a) => (
              <li key={a.id}>{a.name}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="idea-actions">
        {onStartLesson && (
          <button className="btn btn-primary" onClick={() => onStartLesson(idea.text)}>
            {t('graph.next_card.start_lesson')}
          </button>
        )}
        <button className="btn" onClick={onDismiss}>
          {t('graph.next_card.not_interested')}
        </button>
      </div>
    </article>
  )
}
