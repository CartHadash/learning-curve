import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'
import type { Answer } from '../../../core/types'
import type { PaperQuestion } from '../../../core/papers/types'
import { answerKey, secondsLeft, unansweredParts } from '../../../core/papers/attempt'
import type { AttemptDetail } from '../../../shared/ipc'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { AnswerInput } from '../lesson/AnswerInput'
import { PhotoAttach } from '../lesson/PhotoAttach'
import { usePhotoUploads } from '../lesson/photos'
import { MarkingReview } from './MarkingReview'
import './papers.css'

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const list = (xs: string[], t: TFunction): string =>
  xs.length <= 1
    ? (xs[0] ?? '')
    : t('papers.attempt.list_and', { rest: xs.slice(0, -1).join(', '), last: xs.at(-1) })
const SAVE_EVERY_MS = 10_000

/** Photos of his working for one question, saved with the attempt. */
function QuestionPhotos({
  question,
  initial,
  onChange,
  label
}: {
  question: PaperQuestion
  initial: string[]
  onChange: (paths: string[]) => void
  label?: string
}): JSX.Element {
  const { t } = useTranslation()
  const u = usePhotoUploads(initial)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    onChange(u.photos)
    // onChange is a fresh closure each render; the photos are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u.photos])
  return (
    <div
      className="question-photos"
      aria-label={label ?? t('papers.attempt.photos_label', { position: question.position })}
    >
      <PhotoAttach
        photos={u.photos}
        busy={u.busy}
        error={u.error}
        onAdd={u.add}
        onRemove={u.remove}
        disabled={false}
      />
    </div>
  )
}

/**
 * Sitting a paper. In the app: one question at a time, a countdown that keeps running if he
 * leaves, answers saved every few seconds and on every move. On paper: a photo slot per
 * question and the time he took. Handing in names anything left unanswered first.
 */
export function AttemptView({
  attemptId,
  onDone,
  onPractise
}: {
  attemptId: string
  onDone: (attemptId: string) => void
  /** Opens a practice session started from the marking. */
  onPractise?: (sessionId: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [d, setD] = useState<AttemptDetail | null>(null)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [photos, setPhotos] = useState<Record<string, string[]>>({})
  const [index, setIndex] = useState(0)
  const [minutesTaken, setMinutesTaken] = useState('')
  const [now, setNow] = useState(() => new Date())
  const [confirming, setConfirming] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dirty = useRef(false)

  useEffect(() => {
    void window.lc.invoke('papers:attempt', { id: attemptId }).then((r) => {
      if (!r) return
      setD(r)
      setAnswers(r.attempt.answers)
      setPhotos(r.attempt.photos)
    })
  }, [attemptId])

  // The latest answers live in refs too, so one steady timer and the leave-the-screen flush
  // always save what he has typed, however fast he types.
  const latest = useRef({ answers, photos })
  useEffect(() => {
    latest.current = { answers, photos }
  }, [answers, photos])

  const save = useCallback(() => {
    if (!dirty.current) return
    dirty.current = false
    const { answers: a, photos: p } = latest.current
    void window.lc
      .invoke('papers:save-answers', { id: attemptId, answers: a, photos: p })
      .catch(() => (dirty.current = true))
  }, [attemptId])

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 1000)
    const autosave = setInterval(save, SAVE_EVERY_MS)
    window.addEventListener('beforeunload', save)
    return () => {
      clearInterval(tick)
      clearInterval(autosave)
      window.removeEventListener('beforeunload', save)
      save()
    }
  }, [save])

  if (!d) return <div className="loading muted">{t('papers.paper.loading')}</div>
  const { attempt, paper, questions } = d
  // Once handed in, this screen becomes the marking review.
  if (attempt.status !== 'sitting')
    return <MarkingReview attemptId={attemptId} onPractise={onPractise ?? (() => undefined)} />
  const app = attempt.mode === 'app'
  const left = secondsLeft(attempt.startedAt, paper.minutes, now)

  const setAnswer = (key: string, a: Answer): void => {
    dirty.current = true
    setAnswers((all) => ({ ...all, [key]: a }))
  }
  const setQuestionPhotos = (qid: string, paths: string[]): void => {
    dirty.current = true
    setPhotos((all) => ({ ...all, [qid]: paths }))
  }
  const go = (i: number): void => {
    save()
    setIndex(i)
  }
  const handIn = (): void => {
    dirty.current = false
    const secondsUsed = app
      ? Math.max(0, Math.round((now.getTime() - Date.parse(attempt.startedAt)) / 1000))
      : Math.round(Number(minutesTaken || 0) * 60)
    void window.lc.invoke('papers:submit', { id: attemptId, answers, photos, secondsUsed }).then(
      (a) => {
        setD((x) => (x && a ? { ...x, attempt: a } : x))
        onDone(a?.id ?? attemptId)
      },
      (e: unknown) =>
        setError(
          String(e instanceof Error ? e.message : e).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ''
          )
        )
    )
  }

  /** A real question shown as a picture: its band of the page, as on the paper page. */
  const pictureOf = (q: PaperQuestion): JSX.Element[] | null => {
    const past = d.past?.[q.id]
    if (!past?.picture || !past.crop.length) return null
    return past.crop.map((c) => (
      <img
        key={c.page}
        className="paper-question-picture"
        src={`lc-page://file-${past.fileId}/${c.page}?size=large&top=${c.top}&bottom=${c.bottom}`}
        alt={t('papers.paper.picture_alt', { position: q.position, page: c.page })}
      />
    ))
  }

  const partInputs = (q: PaperQuestion, pictured: boolean): JSX.Element[] =>
    q.parts.map((p) => {
      const key = answerKey(q.id, p.label)
      const a = answers[key] ?? {}
      const value = p.kind === 'math' ? (a.latex ?? '') : (a.text ?? '')
      return (
        <div key={p.label} className="attempt-part">
          <div className="attempt-prompt">
            {q.parts.length > 1 && <span className="attempt-label">({p.label})</span>}
            {!pictured && <MarkdownMath markdown={p.prompt} />}
            <span className="attempt-marks">[{p.marks}]</span>
          </div>
          {app && (
            <AnswerInput
              kind={p.kind}
              name={key}
              choice={null}
              onChoice={() => undefined}
              text={value}
              onText={(v) => setAnswer(key, p.kind === 'math' ? { latex: v } : { text: v })}
              disabled={false}
            />
          )}
        </div>
      )
    })

  const q = questions[Math.min(index, questions.length - 1)]
  const picture = pictureOf(q)

  return (
    <div className="attempt-view">
      <header className="lesson-header">
        <div className="lesson-header-row">
          <div className="phase-label">
            {paper.subject}, {paper.paper} ·{' '}
            {paper.calculator
              ? t('papers.paper.calculator_allowed')
              : t('papers.paper.no_calculator')}
          </div>
          {app && (
            <span className={left < 300 ? 'attempt-clock low' : 'attempt-clock'} role="timer">
              {left > 0
                ? t('papers.attempt.time_left', { time: clock(left) })
                : t('papers.attempt.time_up')}
            </span>
          )}
        </div>
        <h1>{paper.title}</h1>
      </header>
      {app && left === 0 && !confirming && (
        <div className="banner banner-row" role="status">
          <span>{t('papers.attempt.time_up_banner')}</span>
          <button className="btn btn-primary" onClick={handIn}>
            {t('papers.attempt.hand_in_now')}
          </button>
        </div>
      )}

      {app ? (
        <>
          <nav className="attempt-nav" aria-label={t('papers.attempt.questions_nav')}>
            {questions.map((x, i) => (
              <button
                key={x.id}
                className="attempt-dot"
                aria-current={i === index}
                onClick={() => go(i)}
              >
                {x.position}
              </button>
            ))}
          </nav>
          <section className="check-card attempt-question" key={q.id}>
            <div className="check-tags">
              <span className="tag">
                {t('papers.attempt.question_of', { position: q.position, total: questions.length })}
              </span>
              <span className="tag">
                {t('papers.counts.marks', { count: q.parts.reduce((n, p) => n + p.marks, 0) })}
              </span>
              {q.source && <span className="tag">{q.source}</span>}
            </div>
            {picture}
            {partInputs(q, picture !== null)}
            <QuestionPhotos
              question={q}
              initial={photos[q.id] ?? []}
              onChange={(ps) => setQuestionPhotos(q.id, ps)}
            />
          </section>
          <div className="attempt-actions">
            <button className="btn" disabled={index === 0} onClick={() => go(index - 1)}>
              {t('papers.attempt.previous')}
            </button>
            {index < questions.length - 1 ? (
              <button className="btn" onClick={() => go(index + 1)}>
                {t('papers.attempt.next')}
              </button>
            ) : null}
            <button
              className="btn btn-primary"
              onClick={() => setConfirming(unansweredParts(questions, answers, photos))}
            >
              {t('papers.attempt.hand_in')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">{t('papers.attempt.print_intro')}</p>
          {questions.map((x) => (
            <section key={x.id} className="check-card attempt-question">
              <div className="check-tags">
                <span className="tag">{t('papers.paper.question', { position: x.position })}</span>
                <span className="tag">
                  {t('papers.counts.marks', { count: x.parts.reduce((n, p) => n + p.marks, 0) })}
                </span>
              </div>
              <QuestionPhotos
                question={x}
                initial={photos[x.id] ?? []}
                onChange={(ps) => setQuestionPhotos(x.id, ps)}
              />
            </section>
          ))}
          <label className="minutes-taken">
            <span className="field-label">{t('papers.attempt.minutes_taken')}</span>
            <input
              type="number"
              min={1}
              max={600}
              value={minutesTaken}
              onChange={(e) => setMinutesTaken(e.target.value)}
            />
          </label>
          <div className="attempt-actions">
            <button
              className="btn btn-primary"
              onClick={() => setConfirming(unansweredParts(questions, answers, photos))}
            >
              {t('papers.attempt.hand_in')}
            </button>
          </div>
        </>
      )}

      {confirming && (
        <div className="idea-confirm" role="alert">
          <p>
            {confirming.length
              ? t('papers.attempt.confirm_unanswered', {
                  count: confirming.length,
                  list: list(confirming, t)
                })
              : t('papers.attempt.confirm_hand_in')}
          </p>
          <div className="idea-actions">
            <button className="btn btn-primary" onClick={handIn}>
              {confirming.length ? t('papers.attempt.hand_in_anyway') : t('papers.attempt.hand_in')}
            </button>
            <button className="btn" onClick={() => setConfirming(null)}>
              {t('papers.attempt.keep_going')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
