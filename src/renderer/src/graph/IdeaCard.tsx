import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { IdeaDetail } from '../../../shared/ipc'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { shortDay } from '../../../core/common/dates'
import { ideaLabel } from './viewport'
import { useLocale } from '../app/language'

/**
 * One idea in full (graph conciseness 2026-12-03): its name as the heading, the statement as a
 * description below it (both editable in place), the lessons and files it came from, and what it
 * builds on and leads to, by name. Deleting asks first and says what goes with it.
 */
export function IdeaCard({
  id,
  onChanged,
  onDeleted,
  onOpenLesson,
  onClose,
  onPractise,
  review = null,
  onReview
}: {
  id: number
  onChanged: () => void
  onDeleted: () => void
  onOpenLesson: (sessionId: string) => void
  /** Closes the card (the × in its corner). */
  onClose?: () => void
  /** Starts practice on this idea. */
  onPractise?: () => void
  /** Whether the idea is fading and its due day (final-version design §8); null when unknown. */
  review?: { fading: boolean; due: string } | null
  /** Starts a review of this one idea (offered only while it is fading). */
  onReview?: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const [detail, setDetail] = useState<IdeaDetail | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [nameDraft, setNameDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // The card is remounted (keyed by id) for each idea, so its edit state starts fresh.
    let live = true
    void window.lc.invoke('graph:idea', { id }).then((d) => live && setDetail(d))
    return () => {
      live = false
    }
  }, [id])

  if (!detail) return <div className="idea-card muted">{t('graph.idea_card.opening')}</div>
  const { idea, from, chains } = detail
  const labels = [idea.tag, detail.areaName].filter(Boolean).join(' · ')
  const named = !!idea.name?.trim()
  const buildsOn = chains.filter((c) => c.conclusion.id === idea.id)
  const leadsTo = chains.filter((c) => c.premises.some((p) => p.id === idea.id))

  async function save(): Promise<void> {
    try {
      const updated = await window.lc.invoke('graph:update', {
        id: idea.id,
        text: draft,
        name: nameDraft
      })
      setDetail((d) => (d ? { ...d, idea: updated } : d))
      setEditing(false)
      setError(null)
      onChanged()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
          : String(e)
      )
    }
  }

  return (
    <article
      className="idea-card cascade"
      aria-label={t('graph.idea_card.label')}
      data-named={named || undefined}
    >
      <div className="idea-card-head">
        {named && !editing ? (
          <h3 className="idea-name">{idea.name}</h3>
        ) : (
          <div className="tag">{t('graph.idea_card.label')}</div>
        )}
        {labels && <span className="idea-labels">{labels}</span>}
        {onClose && (
          <button
            type="button"
            className="idea-close"
            aria-label={t('graph.card.close')}
            title={t('graph.card.close_title')}
            onClick={onClose}
          >
            ×
          </button>
        )}
      </div>
      {editing && (
        <input
          className="idea-edit idea-edit-name"
          aria-label={t('graph.idea_card.name_label')}
          placeholder={t('graph.idea_card.name_placeholder')}
          autoFocus
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void save()
            }
            if (e.key === 'Escape') {
              e.stopPropagation()
              setEditing(false)
              setError(null)
            }
          }}
        />
      )}
      {editing ? (
        <textarea
          className="idea-edit"
          aria-label={t('graph.idea_card.text_label')}
          value={draft}
          rows={3}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void save()
            }
            if (e.key === 'Escape') {
              e.stopPropagation()
              setEditing(false)
              setError(null)
            }
          }}
        />
      ) : (
        <div className="idea-text">
          <MarkdownMath markdown={idea.text} />
        </div>
      )}
      {idea.example && !editing && (
        <div className="idea-example">
          <span className="field-label">{t('graph.card.for_example')}</span>
          <MarkdownMath markdown={idea.example} />
        </div>
      )}
      {review && (
        <p className="idea-status" data-status={review.fading ? 'fading' : 'solid'}>
          {review.fading
            ? t('graph.idea_card.fading_since', { day: shortDay(review.due, locale) })
            : t('graph.idea_card.solid_until', { day: shortDay(review.due, locale) })}
        </p>
      )}
      {error && <p className="error-text">{error}</p>}
      {editing && <p className="hint">{t('graph.idea_card.edit_hint')}</p>}

      {from.length > 0 && (
        <p className="idea-from">
          <span className="field-label">{t('graph.idea_card.from')} </span>
          {from.map((f, i) => (
            <span key={`${f.kind}:${f.sourceId}`}>
              {i > 0 && ', '}
              {f.kind === 'session' ? (
                <button className="link-button" onClick={() => onOpenLesson(f.sourceId)}>
                  {f.label}
                  <span aria-hidden="true"> ↗</span>
                </button>
              ) : (
                f.label
              )}
            </span>
          ))}
        </p>
      )}

      {buildsOn.map((c) => (
        <p key={c.id} className="idea-chain">
          <span className="field-label">{t('graph.card.builds_on')} </span>
          <span className="idea-chain-names">
            {c.premises.map(ideaLabel).join(` ${t('graph.idea_card.and')} `)}
          </span>
          {c.note && <span className="idea-chain-note">: {c.note}</span>}
        </p>
      ))}
      {leadsTo.map((c) => (
        <p key={c.id} className="idea-chain">
          <span className="field-label">{t('graph.idea_card.leads_to')} </span>
          <span className="idea-chain-names">{ideaLabel(c.conclusion)}</span>
          {c.note && <span className="idea-chain-note">: {c.note}</span>}
        </p>
      ))}

      {confirming ? (
        <div className="idea-confirm" role="alert">
          <p>
            {chains.length
              ? t('graph.idea_card.delete_with_chains', { count: chains.length })
              : t('graph.idea_card.delete_plain')}{' '}
            {t('graph.idea_card.not_added_again')}
          </p>
          <div className="idea-actions">
            <button
              className="btn btn-danger"
              onClick={() => void window.lc.invoke('graph:delete', { id: idea.id }).then(onDeleted)}
            >
              {t('graph.idea_card.yes_delete')}
            </button>
            <button className="btn" onClick={() => setConfirming(false)}>
              {t('graph.idea_card.keep')}
            </button>
          </div>
        </div>
      ) : (
        !editing && (
          <div className="idea-actions">
            {review?.fading && onReview && (
              <button className="btn btn-primary" onClick={onReview}>
                {t('graph.idea_card.review')}
              </button>
            )}
            {onPractise && (
              <button
                className={review?.fading && onReview ? 'btn' : 'btn btn-primary'}
                onClick={onPractise}
              >
                {t('graph.idea_card.practise')}
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                setDraft(idea.text)
                setNameDraft(idea.name ?? '')
                setEditing(true)
              }}
            >
              {t('graph.idea_card.edit')}
            </button>
            <button className="btn" onClick={() => setConfirming(true)}>
              {t('common.delete')}
            </button>
          </div>
        )
      )}
    </article>
  )
}
