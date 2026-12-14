import { MISTAKE_PATTERNS, patternLabel, type MistakePattern } from '../../../core/marks/mistakes'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { AttemptDetail } from '../../../shared/ipc'
import { lostTopics, markingTotals, topicTotals } from '../../../core/papers/marking'
import type { PartMark } from '../../../core/papers/types'
import { MarkdownMath } from '../lesson/MarkdownMath'
import './papers.css'
import { useBusy } from '../components/useBusy'

const clean = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/**
 * Claude's marking as a draft he reviews: a table per question (marks he can change, codes, the
 * comment, and where marks were lost, highlighted). Nothing counts until he confirms; then the
 * totals per topic, the markscheme, and practice on what he lost marks on.
 */
export function MarkingReview({
  attemptId,
  onPractise
}: {
  attemptId: string
  onPractise: (sessionId: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [d, setD] = useState<AttemptDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [trackerError, setTrackerError] = useState<string | null>(null)
  const [confirming, confirm] = useBusy()
  const load = useCallback(() => {
    void window.lc.invoke('papers:attempt', { id: attemptId }).then(setD)
  }, [attemptId])
  useEffect(() => {
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'paper') load()
    })
  }, [load])
  if (!d) return <div className="loading muted">{t('papers.marking.loading')}</div>

  const { attempt, paper, questions } = d
  const marks: PartMark[] = attempt.confirmed ?? attempt.draft ?? []
  const confirmed = !!attempt.confirmed
  const totals = markingTotals(questions, marks)
  const lost = lostTopics(questions, marks)
  type PartEdit = { awarded?: number; topicId?: string | null; pattern?: MistakePattern | null }
  const editPart = (questionId: string, label: string, edit: PartEdit): void => {
    const current = marks.find((m) => m.questionId === questionId && m.label === label)
    const awarded = edit.awarded ?? current?.awarded ?? 0
    setD((x) =>
      x && x.attempt.draft
        ? {
            ...x,
            attempt: {
              ...x.attempt,
              draft: x.attempt.draft.map((m) =>
                m.questionId === questionId && m.label === label ? { ...m, ...edit, awarded } : m
              )
            }
          }
        : x
    )
    void window.lc
      .invoke('papers:edit-mark', { id: attemptId, questionId, label, ...edit, awarded })
      .catch((e: unknown) => {
        setError(clean(e))
        load()
      })
  }
  const setMark = (questionId: string, label: string, awarded: number): void =>
    editPart(questionId, label, { awarded })
  const topics = d.topics ?? []
  // Every part that lost marks needs its mistake named before confirming, or the journal misses it.
  const unnamed = questions
    .flatMap((q) => q.parts.map((p) => ({ q, p })))
    .filter(({ q, p }) => {
      const m = marks.find((x) => x.questionId === q.id && x.label === p.label)
      return m && m.awarded < p.marks && !m.pattern
    }).length
  const topicName = (id: string | null | undefined): string | null =>
    id ? (topics.find((x) => x.id === id)?.name ?? id) : null

  return (
    <div className="marking-review">
      <header className="lesson-header">
        <div className="phase-label">
          {confirmed
            ? t('papers.marking.phase_confirmed')
            : attempt.status === 'draft'
              ? t('papers.marking.phase_draft')
              : t('papers.marking.phase_marking')}
        </div>
        <h1>{paper.title}</h1>
        {marks.length > 0 && (
          <p className="practice-progress">
            {t('papers.marking.marks_of', { awarded: totals.awarded, count: totals.marks })} ·{' '}
            {t('papers.marking.minutes_of', {
              used: Math.round(attempt.secondsUsed / 60),
              count: paper.minutes
            })}
          </p>
        )}
      </header>

      {(attempt.status === 'submitted' || attempt.status === 'marking') && (
        <p className="graph-note muted">{t('papers.marking.being_marked')}</p>
      )}
      {attempt.status === 'failed' && (
        <p className="graph-failed">
          {attempt.error ?? t('papers.marking.failed')}{' '}
          <button
            className="link-button"
            onClick={() =>
              void window.lc
                .invoke('papers:mark', { id: attemptId })
                .catch((e: unknown) => setError(clean(e)))
            }
          >
            {t('papers.paper.retry')}
          </button>
        </p>
      )}

      {marks.length > 0 &&
        questions.map((q) => (
          <section key={q.id} className="check-card answered">
            <div className="check-tags">
              <span className="tag">{t('papers.paper.question', { position: q.position })}</span>
              <span className="tag">{q.topic}</span>
              {q.source && <span className="tag">{q.source}</span>}
            </div>
            <table className="chains-table marks-table">
              <thead>
                <tr>
                  <th scope="col">{t('papers.marking.col_part')}</th>
                  <th scope="col">{t('papers.marking.col_marks')}</th>
                  <th scope="col">{t('papers.marking.col_codes')}</th>
                  <th scope="col">{t('papers.marking.col_comment')}</th>
                </tr>
              </thead>
              <tbody>
                {q.parts.map((p) => {
                  const m = marks.find((x) => x.questionId === q.id && x.label === p.label)
                  const short = (m?.awarded ?? 0) < p.marks
                  return (
                    <tr key={p.label} data-lost={short || undefined}>
                      <td>{q.parts.length > 1 ? `(${p.label})` : '—'}</td>
                      <td className="marks-cell">
                        {confirmed ? (
                          (m?.awarded ?? 0)
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={p.marks}
                            aria-label={t('papers.marking.marks_for', { label: p.label })}
                            value={m?.awarded ?? 0}
                            onChange={(e) => setMark(q.id, p.label, Number(e.target.value))}
                          />
                        )}
                        <span className="muted"> / {p.marks}</span>
                      </td>
                      <td>{m?.codes.join(' ') ?? ''}</td>
                      <td>
                        {m?.comment && <MarkdownMath markdown={m.comment} inline />}
                        {m?.lost && <div className="lost-note">{m.lost}</div>}
                        {m && confirmed && (topicName(m.topicId) || m.pattern) && (
                          <div className="part-tags muted">
                            {[
                              topicName(m.topicId),
                              m.pattern && short ? patternLabel(m.pattern, t) : null
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        {m && !confirmed && attempt.status === 'draft' && (
                          <div className="part-edits">
                            {topics.length > 0 && (
                              <select
                                aria-label={t('papers.marking.topic_for', { label: p.label })}
                                value={m.topicId ?? ''}
                                onChange={(e) =>
                                  editPart(q.id, p.label, { topicId: e.target.value || null })
                                }
                              >
                                <option value="">{t('papers.marking.no_topic')}</option>
                                {topics.map((topic) => (
                                  <option key={topic.id} value={topic.id}>
                                    {topic.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            {short && (
                              <select
                                aria-label={t('papers.marking.mistake_in', { label: p.label })}
                                value={m.pattern ?? ''}
                                onChange={(e) =>
                                  editPart(q.id, p.label, {
                                    pattern: (e.target.value || null) as MistakePattern | null
                                  })
                                }
                              >
                                <option value="">{t('papers.marking.choose_mistake')}</option>
                                {MISTAKE_PATTERNS.map((x) => (
                                  <option key={x.id} value={x.id}>
                                    {patternLabel(x.id, t)}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        ))}

      {attempt.status === 'draft' && (
        <div className="paper-actions">
          <button
            className="btn btn-primary"
            disabled={unnamed > 0 || confirming}
            onClick={() =>
              confirm(() =>
                window.lc.invoke('papers:confirm', { id: attemptId }).then(
                  (r) => {
                    setTrackerError(r?.trackerError ?? null)
                    load()
                  },
                  (e: unknown) => setError(clean(e))
                )
              )
            }
          >
            {t('papers.marking.confirm')}
          </button>
          <span className="muted">
            {unnamed > 0
              ? t('papers.marking.unnamed', { n: unnamed })
              : t('papers.marking.change_first')}
          </span>
        </div>
      )}

      {confirmed && (
        <section className="check-card answered">
          <h2>{t('papers.marking.by_topic')}</h2>
          <table
            className="chains-table marks-table"
            aria-label={t('papers.marking.by_topic_label')}
          >
            <thead>
              <tr>
                <th>{t('papers.marking.col_topic')}</th>
                <th>{t('papers.marking.col_marks')}</th>
              </tr>
            </thead>
            <tbody>
              {topicTotals(questions, marks).map((row) => (
                <tr key={row.topic} data-lost={row.awarded < row.marks}>
                  <td>{row.topic}</td>
                  <td>
                    {t('papers.marking.awarded_of', { awarded: row.awarded, marks: row.marks })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {trackerError && (
        <p className="graph-failed">
          {t('papers.marking.tracker_failed', { error: trackerError })}
        </p>
      )}

      {confirmed && (
        <div className="paper-actions">
          {lost.length > 0 && (
            <button
              className="btn btn-primary"
              onClick={() =>
                void window.lc.invoke('papers:practise-lost', { id: attemptId }).then(
                  (r) => onPractise(r.sessionId),
                  (e: unknown) => setError(clean(e))
                )
              }
            >
              {t('papers.marking.practise_lost')}
            </button>
          )}
          <button
            className="btn"
            onClick={() =>
              void window.lc
                .invoke('papers:print', { id: paper.id, which: 'markscheme' })
                .catch((e: unknown) => setError(clean(e)))
            }
          >
            {t('papers.paper.markscheme')}
          </button>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
