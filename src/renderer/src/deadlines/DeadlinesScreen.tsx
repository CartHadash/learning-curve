import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeadlineRow, SubjectWithTopics } from '../../../shared/ipc'
import { localDate } from '../../../core/common/dates'
import { whenLabel } from '../../../core/today/deadlines'
import { countdownLabel, daysUntil } from '../../../core/today/countdown'
import { clean, fullName } from '../subjects/errors'
import './deadlines.css'
import { useLocale } from '../app/language'
import { shortDay } from '../../../core/common/dates'

type Draft = { id: number | null; title: string; due: string; subjectId: string }

/**
 * The Deadlines tab (final-version design §5.5): Toddle's deadlines and the ones he adds himself,
 * soonest first, each with "Start a lesson on it". His own can be edited and deleted; a Toddle
 * item he says isn't a deadline stays hidden.
 */
export function DeadlinesScreen(props: {
  onStartLesson: (title: string) => void
  onOpenSettings: () => void
  /** Starts a review of these ideas (the exam countdown's fading ideas). */
  onReview?: (ids: number[]) => void
}): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  /** Fading ideas by subject, for the countdown under each subject deadline. */
  const [fading, setFading] = useState<Record<string, Array<{ id: number; text: string }>>>({})
  const [rows, setRows] = useState<DeadlineRow[] | null>(null)
  const [subjects, setSubjects] = useState<SubjectWithTopics[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The Toddle item he just hid, offered back with Undo. */
  const [hidden, setHidden] = useState<{ uid: string; title: string } | null>(null)
  const today = localDate()

  useEffect(() => {
    let live = true
    let day = localDate()
    const load = (): void => {
      day = localDate()
      void window.lc
        .invoke('deadlines:list', undefined)
        .then((r) => live && setRows(r ?? []))
        .catch((e: unknown) => live && setError(clean(e)))
      void window.lc
        .invoke('countdown:fading', undefined)
        .then((f) => live && setFading(f ?? {}))
        .catch(() => undefined)
    }
    load()
    window.addEventListener('focus', load)
    // Left open past midnight: "today" moves on without him coming back to the window.
    const midnight = setInterval(() => localDate() !== day && load(), 60_000)
    void window.lc
      .invoke('subjects:list', undefined)
      .then((s) => live && setSubjects(s ?? []))
      .catch(() => undefined)
    const off = window.lc.on('turn:update', (u) => {
      if (u.kind === 'today') load()
    })
    return () => {
      live = false
      off()
      window.removeEventListener('focus', load)
      clearInterval(midnight)
    }
  }, [])

  const run = (p: Promise<DeadlineRow[]>, after?: () => void): void => {
    setBusy(true)
    setError(null)
    p.then(
      (r) => {
        setRows(r)
        after?.()
      },
      (e: unknown) => setError(clean(e))
    ).finally(() => setBusy(false))
  }

  const save = (): void => {
    if (!draft || busy) return
    const fields = {
      title: draft.title,
      due: draft.due,
      subjectId: draft.subjectId || null
    }
    run(
      draft.id === null
        ? window.lc.invoke('deadlines:add', fields)
        : window.lc.invoke('deadlines:update', { id: draft.id, ...fields }),
      () => setDraft(null)
    )
  }

  const edit = (r: DeadlineRow): void => {
    setError(null)
    setDraft({ id: r.ownId, title: r.title, due: r.due, subjectId: r.subject?.id ?? '' })
  }

  return (
    <div className="deadlines">
      <header className="deadlines-head">
        <h1>{t('library.deadlines.title')}</h1>
        <button
          className="btn"
          aria-expanded={draft?.id === null}
          onClick={() => {
            setError(null)
            setDraft(draft?.id === null ? null : { id: null, title: '', due: today, subjectId: '' })
          }}
        >
          {t('library.deadlines.add_button')}
        </button>
      </header>

      <div className="deadlines-fold" data-open={draft !== null || undefined}>
        <div>
          {draft && (
            <form
              className="deadline-form"
              aria-label={
                draft.id === null
                  ? t('library.deadlines.form_add')
                  : t('library.deadlines.form_edit')
              }
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
            >
              <label className="deadline-field deadline-title">
                <span>{t('library.deadlines.whats_due')}</span>
                <input
                  value={draft.title}
                  maxLength={200}
                  autoFocus
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </label>
              <label className="deadline-field">
                <span>{t('library.deadlines.day')}</span>
                <input
                  type="date"
                  value={draft.due}
                  min={today}
                  onChange={(e) => setDraft({ ...draft, due: e.target.value })}
                />
              </label>
              <label className="deadline-field">
                <span>{t('library.deadlines.subject')}</span>
                <select
                  value={draft.subjectId}
                  onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })}
                >
                  <option value="">{t('library.deadlines.no_subject')}</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {fullName(s)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="deadline-form-actions">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {draft.id === null ? t('library.deadlines.add') : t('common.save')}
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
                  {t('common.cancel')}
                </button>
              </div>
              {error && (
                <p className="error-text" role="alert">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </div>

      {hidden && (
        <p className="deadlines-undo" role="status">
          {t('library.deadlines.hidden', { title: hidden.title })}{' '}
          <button
            className="link-button"
            disabled={busy}
            onClick={() =>
              run(window.lc.invoke('deadlines:unhide', { uid: hidden.uid }), () => setHidden(null))
            }
          >
            {t('library.deadlines.undo')}
          </button>
        </p>
      )}

      {!draft && error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {rows === null ? (
        <p className="muted">{t('library.deadlines.loading')}</p>
      ) : rows.length === 0 ? (
        <div className="deadlines-empty">
          <p>{t('library.deadlines.empty')}</p>
          <button className="btn btn-quiet" onClick={props.onOpenSettings}>
            {t('library.deadlines.open_settings')}
          </button>
        </div>
      ) : (
        <ul className="deadline-list">
          {rows.map((r) => {
            const days = daysUntil(r.due, today)
            return (
              <li key={r.key} className="deadline-row">
                <span className="deadline-when">
                  <span className="deadline-day mono">{shortDay(r.due, locale)}</span>
                  {(days === 0 || days === 1) && (
                    <span className="deadline-soon">{whenLabel(r.due, today, t, locale)}</span>
                  )}
                </span>
                <span className="deadline-what">
                  <span className="deadline-title-text">{r.title}</span>
                  {r.source === 'toddle' && <span className="deadline-source">Toddle</span>}
                  {r.subject && r.due >= today && (
                    <Countdown
                      days={days}
                      label={countdownLabel(r.due, today, t)}
                      ideas={fading[r.subject.id] ?? []}
                      onReview={props.onReview}
                    />
                  )}
                </span>
                {/* Any deadline's subject can be changed here, a Toddle one's too (2026-12-07).
                    The name shows as text; the real menu lies over it, unseen, so its width
                    follows the name and the keyboard and screen readers still get a menu. */}
                <span className="deadline-subject">
                  {r.subject && <i style={{ background: r.subject.colour }} aria-hidden="true" />}
                  <span aria-hidden="true">
                    {r.subject ? r.subject.name : t('library.deadlines.no_subject')}
                  </span>
                  <svg className="deadline-subject-chevron" viewBox="0 0 10 6" aria-hidden="true">
                    <path d="M1 1l4 4 4-4" />
                  </svg>
                  <select
                    className="deadline-subject-select"
                    aria-label={t('library.deadlines.subject_of', { title: r.title })}
                    value={r.subject?.id ?? ''}
                    disabled={busy}
                    onChange={(e) =>
                      run(
                        window.lc.invoke('deadlines:set-subject', {
                          key: r.key,
                          subjectId: e.target.value || null
                        })
                      )
                    }
                  >
                    <option value="">{t('library.deadlines.no_subject')}</option>
                    {/* A subject no longer in his list still shows by its name. */}
                    {r.subject && !subjects.some((s) => s.id === r.subject!.id) && (
                      <option value={r.subject.id}>{r.subject.name}</option>
                    )}
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {fullName(s)}
                      </option>
                    ))}
                  </select>
                </span>
                <span className="deadline-actions">
                  <button
                    className="btn btn-small"
                    aria-label={t('library.deadlines.start_lesson_on', { title: r.title })}
                    onClick={() => props.onStartLesson(r.title)}
                  >
                    {t('library.deadlines.start_lesson')}
                  </button>
                  {r.ownId !== null ? (
                    <>
                      <button
                        className="btn btn-quiet btn-small"
                        aria-label={t('library.deadlines.edit_title', { title: r.title })}
                        onClick={() => edit(r)}
                      >
                        {t('library.deadlines.edit')}
                      </button>
                      <button
                        className="btn btn-quiet btn-small"
                        aria-label={t('library.deadlines.delete_title', { title: r.title })}
                        disabled={busy}
                        onClick={() =>
                          run(window.lc.invoke('deadlines:remove', { id: r.ownId as number }))
                        }
                      >
                        {t('common.delete')}
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn btn-quiet btn-small"
                      aria-label={t('library.deadlines.not_deadline_title', { title: r.title })}
                      disabled={busy}
                      onClick={() =>
                        run(window.lc.invoke('deadlines:hide', { uid: r.uid as string }), () =>
                          setHidden({ uid: r.uid as string, title: r.title })
                        )
                      }
                    >
                      {t('library.deadlines.not_deadline')}
                    </button>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Under a subject deadline: the days left, and the subject's fading ideas to review first. */
function Countdown(props: {
  /** Days until the deadline: 0 today, 1 tomorrow. */
  days: number
  label: string
  ideas: Array<{ id: number; text: string }>
  onReview?: (ids: number[]) => void
}): JSX.Element {
  const { t } = useTranslation()
  const n = props.ideas.length
  // Today and tomorrow are already marked on the row itself.
  const days = props.days >= 2 ? props.label : null
  if (!days && !n) return <></>
  return (
    <span className="deadline-countdown">
      {days && <span className="deadline-days">{days}</span>}
      {n > 0 && (
        <>
          <span title={props.ideas.map((i) => i.text).join('\n')}>
            {days ? ' · ' : ''}
            {t('library.deadlines.fading_ideas', { count: n })}
          </span>
          {props.onReview && (
            <button
              className="link-button"
              onClick={() => props.onReview!(props.ideas.map((i) => i.id))}
            >
              {t('library.deadlines.review_them')}
            </button>
          )}
        </>
      )}
    </span>
  )
}
