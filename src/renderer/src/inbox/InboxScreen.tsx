import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { InboxItem, Res, SubjectWithTopics } from '../../../shared/ipc'
import { photoUrl } from '../lesson/photos'
import { clean, fullName } from '../subjects/errors'
import './inbox.css'
import { useLocale } from '../app/language'

type Listing = Res<'inbox:list'>

/** The line under a done item, by its status. */
const DONE = {
  used: 'library.inbox.done_used',
  filed: 'library.inbox.done_filed',
  dismissed: 'library.inbox.done_dismissed'
} as const

const fileName = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
const when = (ms: number, locale: string): string =>
  new Date(ms).toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })

/** New photos and PDFs from his watched folders, and where each one should go. */
export function InboxScreen({
  onOpenAttempt,
  onAnswerCheck,
  onImportPastPaper
}: {
  /** Left out while Papers is hidden: nothing then offers an attempt or a past paper. */
  onOpenAttempt?: (paperId: string, attemptId: string) => void
  /** Opens the lesson with these photos attached to the check it is waiting on. */
  onAnswerCheck: (sessionId: string, uploads: string[]) => void
  onImportPastPaper?: (path: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const [data, setData] = useState<Listing | null>(null)
  const [subjects, setSubjects] = useState<SubjectWithTopics[]>([])
  const [error, setError] = useState<string | null>(null)
  const [toPaper, setToPaper] = useState<InboxItem | null>(null)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(() => {
    void window.lc.invoke('inbox:list', undefined).then(setData, (e: unknown) => setError(clean(e)))
  }, [])
  useEffect(() => {
    load()
    void window.lc.invoke('subjects:list', undefined).then(
      (s) => setSubjects((s ?? []).filter((x) => !x.track)),
      () => undefined
    )
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'inbox') load()
    })
  }, [load])

  const act = (p: Promise<unknown>, after?: () => void): void => {
    setError(null)
    void p.then(
      () => {
        after?.()
        load()
      },
      (e: unknown) => setError(clean(e))
    )
  }

  if (!data) return <div className="loading muted">{error ?? t('library.inbox.loading')}</div>
  const fresh = data.items.filter((i) => i.status === 'new')
  const done = data.items.filter((i) => i.status !== 'new')
  const label = (item: InboxItem): string =>
    item.kind === 'pdf'
      ? fileName(item.files[0]?.path ?? 'PDF')
      : t('library.inbox.photos', { count: item.files.length })

  const use = (item: InboxItem, then: (i: InboxItem) => void): void => {
    setError(null)
    void window.lc
      .invoke('inbox:use', { id: item.id })
      .then(then, (e: unknown) => setError(clean(e)))
  }

  return (
    <div className="inbox-screen">
      <header className="graph-head">
        <div>
          <h1>{t('library.inbox.title')}</h1>
          <p className="muted">{t('library.inbox.intro')}</p>
        </div>
      </header>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {toPaper && onOpenAttempt && (
        <ToPaperForm
          item={toPaper}
          papers={data.papers}
          onCancel={() => setToPaper(null)}
          onDone={(paperId, attemptId) => {
            setToPaper(null)
            onOpenAttempt(paperId, attemptId)
          }}
        />
      )}

      {fresh.length === 0 ? (
        <p className="muted">{t('library.inbox.empty')}</p>
      ) : (
        <ul className="inbox-list">
          {fresh.map((item) => (
            <li key={item.id} className="inbox-item">
              <div className="inbox-item-head">
                <strong>{label(item)}</strong>
                <span className="muted small">
                  {item.folder === 'telegram'
                    ? t('library.inbox.from_telegram', { when: when(item.createdAt, locale) })
                    : when(item.createdAt, locale)}
                </span>
                <label className="inbox-subject">
                  <span className="visually-hidden">{t('library.inbox.subject')}</span>
                  <select
                    aria-label={t('library.inbox.subject')}
                    value={item.subjectId ?? ''}
                    onChange={(e) =>
                      act(
                        window.lc.invoke('inbox:subject', {
                          id: item.id,
                          subjectId: e.target.value || null
                        })
                      )
                    }
                  >
                    <option value="">{t('library.inbox.no_subject')}</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {fullName(s)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {item.note && (
                <p className="inbox-note">{t('library.inbox.note', { note: item.note })}</p>
              )}
              {item.kind === 'photos' && (
                <div className="inbox-previews">
                  {item.files
                    .filter((f) => f.upload)
                    .map((f) => (
                      <img key={f.path} src={photoUrl(f.upload!)} alt={fileName(f.path)} />
                    ))}
                </div>
              )}
              <div className="inbox-actions">
                {item.kind === 'photos' && onOpenAttempt && (
                  <button className="btn" onClick={() => setToPaper(item)}>
                    {t('library.inbox.add_to_paper')}
                  </button>
                )}
                {item.kind === 'photos' &&
                  data.pending.map((p) => (
                    <button
                      key={p.sessionId}
                      className="btn"
                      onClick={() =>
                        use(item, (i) =>
                          onAnswerCheck(
                            p.sessionId,
                            i.files.map((f) => f.upload).filter((u): u is string => !!u)
                          )
                        )
                      }
                    >
                      {t('library.inbox.answer_check', { title: p.title })}
                    </button>
                  ))}
                {item.kind === 'pdf' && onImportPastPaper && (
                  <button
                    className="btn"
                    onClick={() => use(item, (i) => onImportPastPaper(i.files[0].path))}
                  >
                    {t('library.inbox.add_to_past_papers')}
                  </button>
                )}
                <button
                  className="btn btn-quiet"
                  onClick={() =>
                    act(window.lc.invoke('inbox:status', { id: item.id, status: 'filed' }))
                  }
                >
                  {t('library.inbox.filed')}
                </button>
                <button
                  className="btn btn-quiet"
                  onClick={() =>
                    act(window.lc.invoke('inbox:status', { id: item.id, status: 'dismissed' }))
                  }
                >
                  {t('library.inbox.dismiss')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <section className="inbox-done">
          <button className="link-button" onClick={() => setShowDone((x) => !x)}>
            {showDone
              ? t('library.inbox.hide_done', { count: done.length })
              : t('library.inbox.show_done', { count: done.length })}
          </button>
          {showDone && (
            <ul className="inbox-done-list">
              {done.map((item) => (
                <li key={item.id}>
                  <span>{label(item)}</span>
                  <span className="muted small">
                    {' '}
                    {t(DONE[item.status as keyof typeof DONE], {
                      when: when(item.createdAt, locale)
                    })}
                  </span>
                  <button
                    className="btn btn-quiet btn-small"
                    onClick={() =>
                      act(window.lc.invoke('inbox:status', { id: item.id, status: 'new' }))
                    }
                  >
                    {t('library.inbox.back_to_inbox')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

/** Choose a paper he sat on paper, and the question each photo shows. */
function ToPaperForm({
  item,
  papers,
  onCancel,
  onDone
}: {
  item: InboxItem
  papers: Listing['papers']
  onCancel: () => void
  onDone: (paperId: string, attemptId: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const photos = item.files.filter((f) => f.upload)
  const [paperId, setPaperId] = useState('')
  const [questions, setQuestions] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const paper = papers.find((p) => p.id === paperId)

  const choose = (id: string): void => {
    setPaperId(id)
    // Successive photos usually show successive questions.
    const qs = papers.find((p) => p.id === id)?.questions ?? []
    setQuestions(photos.map((_, i) => qs[Math.min(i, qs.length - 1)]?.id ?? ''))
  }

  return (
    <div
      className="inbox-to-paper paper-form"
      role="group"
      aria-label={t('library.inbox.to_paper_title')}
    >
      <h2>{t('library.inbox.to_paper_title')}</h2>
      {papers.length === 0 ? (
        <p className="muted">{t('library.inbox.no_papers')}</p>
      ) : (
        <label>
          <span>{t('library.inbox.paper')}</span>
          <select value={paperId} onChange={(e) => choose(e.target.value)}>
            <option value="" disabled>
              {t('library.inbox.choose_paper')}
            </option>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {paper && (
        <div className="inbox-assign">
          {photos.map((f, i) => (
            <label key={f.path} className="inbox-assign-row">
              <img src={photoUrl(f.upload!)} alt="" />
              <span className="visually-hidden">
                {t('library.inbox.question_for_photo', { n: i + 1 })}
              </span>
              <select
                aria-label={t('library.inbox.question_for_photo', { n: i + 1 })}
                value={questions[i] ?? ''}
                onChange={(e) =>
                  setQuestions((q) => q.map((x, j) => (j === i ? e.target.value : x)))
                }
              >
                {paper.questions.map((q) => (
                  <option key={q.id} value={q.id}>
                    {t('library.inbox.question', { n: q.position })}
                  </option>
                ))}
                <option value="">{t('library.inbox.leave_out')}</option>
              </select>
            </label>
          ))}
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
      <div className="inbox-actions">
        <button
          className="btn btn-primary"
          disabled={!paper}
          onClick={() =>
            void window.lc
              .invoke('inbox:to-paper', {
                id: item.id,
                paperId,
                assign: photos
                  .map((f, i) => ({ upload: f.upload!, questionId: questions[i] }))
                  .filter((a) => a.questionId)
              })
              .then(
                (r) => onDone(paperId, r.attemptId),
                (e: unknown) => setError(clean(e))
              )
          }
        >
          {t('library.inbox.add_photos')}
        </button>
        <button className="btn btn-quiet" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
