import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { PaperDetail } from '../../../shared/ipc'
import { MarkdownMath } from '../lesson/MarkdownMath'
import './papers.css'
import { useLocale } from '../app/language'

/** One paper: what it covers, and the ways to sit it. The questions stay hidden until he starts. */
export function PaperView({
  paperId,
  onBack,
  onSit
}: {
  paperId: string
  onBack: () => void
  /** Opens an attempt at this paper (in the app, or adding answers written on paper). */
  onSit: (attemptId: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const [d, setD] = useState<PaperDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    void window.lc.invoke('papers:get', { id: paperId }).then(setD)
  }, [paperId])
  useEffect(() => {
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'paper') load()
    })
  }, [load])
  if (!d) return <div className="loading muted">{t('papers.paper.loading')}</div>
  const { paper, questions, marks } = d
  const fail = (e: unknown): void =>
    setError(
      String(e instanceof Error ? e.message : e).replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        ''
      )
    )

  return (
    <div className="paper-view">
      <header className="lesson-header">
        <div className="lesson-header-row">
          <div className="phase-label">
            {paper.subject}, {paper.paper}
          </div>
          <button className="btn btn-quiet" onClick={onBack}>
            {t('papers.paper.all_papers')}
          </button>
        </div>
        <h1>{paper.title}</h1>
        <p className="practice-progress">
          {t('papers.counts.minutes', { count: paper.minutes })} ·{' '}
          {paper.calculator
            ? t('papers.paper.calculator_allowed')
            : t('papers.paper.no_calculator')}
          {paper.status === 'ready' &&
            ` · ${t('papers.counts.questions', { count: questions.length })}, ${t('papers.counts.marks', { count: marks })}`}
        </p>
      </header>

      {paper.status === 'writing' && (
        <p className="graph-note muted">
          {questions.length
            ? t('papers.paper.writing_progress', {
                questions: t('papers.counts.questions', { count: questions.length }),
                marks: t('papers.counts.marks', { count: marks })
              })
            : t('papers.paper.writing')}
        </p>
      )}
      {paper.status === 'failed' && (
        <p className="graph-failed">
          {paper.error ?? t('papers.paper.not_finished')}{' '}
          <button
            className="link-button"
            onClick={() => void window.lc.invoke('papers:retry', { id: paper.id }).catch(fail)}
          >
            {t('papers.paper.retry')}
          </button>
        </p>
      )}
      {paper.description && <p className="muted">{paper.description}</p>}
      {questions.length > 0 && (
        <p className="muted paper-topics">
          {t('papers.paper.topics', {
            list: [...new Set(questions.map((q) => q.topic))].join(', ')
          })}
          {questions.some((q) => q.source) &&
            ` · ${t('papers.paper.includes_past', { n: questions.filter((q) => q.source).length })}`}
        </p>
      )}

      {paper.status === 'ready' && (
        /* Two ways to sit it, his choice each time. */
        <div className="paper-ways">
          <div className="paper-way">
            <div>
              <h2>{t('papers.paper.way_screen')}</h2>
              <p className="muted">{t('papers.paper.way_screen_note')}</p>
            </div>
            <button
              className="btn btn-primary"
              onClick={() =>
                void window.lc
                  .invoke('papers:start', { id: paper.id, mode: 'app' })
                  .then((a) => onSit(a.id), fail)
              }
            >
              {t('papers.paper.sit_here')}
            </button>
          </div>
          <div className="paper-way">
            <div>
              <h2>{t('papers.paper.way_paper')}</h2>
              <p className="muted">{t('papers.paper.way_paper_note')}</p>
            </div>
            <button
              className="btn"
              onClick={() =>
                void window.lc
                  .invoke('papers:start', { id: paper.id, mode: 'print' })
                  .then(async (a) => {
                    await window.lc.invoke('papers:print', { id: paper.id, which: 'paper' })
                    onSit(a.id)
                  })
                  .catch(fail)
              }
            >
              {t('papers.paper.sit_on_paper')}
            </button>
          </div>
          {d.schemeOpen && (
            <button
              className="link-button paper-way-scheme"
              onClick={() =>
                void window.lc
                  .invoke('papers:print', { id: paper.id, which: 'markscheme' })
                  .catch(fail)
              }
            >
              {t('papers.paper.markscheme')}
            </button>
          )}
        </div>
      )}
      {error && <p className="error-text">{error}</p>}

      {d.attempts.length > 0 && (
        <section className="paper-attempts" aria-label={t('papers.paper.attempts')}>
          <h2>{t('papers.paper.attempts')}</h2>
          <ul>
            {d.attempts.map((a) => {
              const got = (a.confirmed ?? a.draft)?.reduce((n, m) => n + m.awarded, 0)
              const status =
                a.status === 'sitting'
                  ? t('papers.paper.not_handed_in')
                  : a.status === 'confirmed'
                    ? t('papers.paper.confirmed', { got, count: marks })
                    : a.status === 'draft'
                      ? t('papers.paper.draft', { got, marks })
                      : a.status === 'read'
                        ? t('papers.paper.reading_to_check')
                        : a.status === 'reading'
                          ? t('papers.paper.being_read')
                          : a.status === 'failed'
                            ? t('papers.paper.marking_failed')
                            : t('papers.paper.being_marked')
              return (
                <li key={a.id}>
                  <button className="link-button" onClick={() => onSit(a.id)}>
                    {new Date(a.startedAt).toLocaleDateString(locale, {
                      day: 'numeric',
                      month: 'short'
                    })}
                    {a.mode === 'print' ? ` ${t('papers.paper.on_paper')}` : ''}
                  </button>{' '}
                  <span className="muted">{status}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {d.schemeOpen &&
        questions.map((q) => {
          // A question from his files shows its retyped text, or its page cut out.
          const past = d.past[q.id]
          return (
            <section key={q.id} className="check-card answered">
              <div className="check-tags">
                <span className="tag">{t('papers.paper.question', { position: q.position })}</span>
                {q.source && <span className="tag">{q.source}</span>}
                {past && past.crop.length > 0 && (
                  <button
                    className="link-button"
                    onClick={() =>
                      void window.lc
                        .invoke('papers:show-as', {
                          id: past.pastQuestionId,
                          showAs: past.picture ? 'text' : 'picture'
                        })
                        .then(load, fail)
                    }
                  >
                    {past.picture ? t('papers.paper.show_text') : t('papers.paper.show_picture')}
                  </button>
                )}
              </div>
              {past?.picture
                ? past.crop.map((c) => (
                    <img
                      key={c.page}
                      className="paper-question-picture"
                      src={`lc-page://file-${past.fileId}/${c.page}?size=large&top=${c.top}&bottom=${c.bottom}`}
                      alt={t('papers.paper.picture_alt', { position: q.position, page: c.page })}
                    />
                  ))
                : q.parts.map((p) => (
                    <div key={p.label} className="check-prompt">
                      <MarkdownMath
                        markdown={`${q.parts.length > 1 ? `(${p.label}) ` : ''}${p.prompt} **[${p.marks}]**`}
                      />
                    </div>
                  ))}
            </section>
          )
        })}
    </div>
  )
}
