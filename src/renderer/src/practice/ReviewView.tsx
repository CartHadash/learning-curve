import { useStudyScreen } from '../study/clock'
import { useState, type CSSProperties, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useLearnerLabel } from '../app/language'
import type { ProblemView } from '../../../core/practice/types'
import { reviewSummary } from '../../../core/review/schedule'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { Composer } from '../lesson/Composer'
import { TurnStatus } from '../lesson/TurnStatus'
import { useSession } from '../lesson/useSession'
import { useStickToBottom } from '../lesson/useStickToBottom'
import { ProblemCard } from './ProblemCard'
import './practice.css'
import { StepSegments } from '../lesson/StepSegments'
import { lessonLanguage } from '../../../core/code/languages'

/**
 * A review of fading ideas (final-version design §8), in the lesson's one-step-at-a-time layout:
 * a progress bar with one segment per idea, only the open question's card, earlier questions as
 * tick lines with their verdicts, "Next →" once a verdict is in, and at the end one line saying
 * how many ideas held, above the teacher's closing note.
 */
export function ReviewView({
  sessionId,
  colour = null
}: {
  sessionId: string
  colour?: string | null
}): JSX.Element {
  useStudyScreen()
  const { t } = useTranslation()
  const learnerLabel = useLearnerLabel()
  const { view, error, retry, send, stop, queued, practice } = useSession(sessionId)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const last = view?.messages.at(-1)
  const anchorRef = useStickToBottom(
    `${view?.messages.length}:${last?.markdown.length}:${view?.problems.map((p) => `${p.id}${p.verdict ?? ''}`).join()}:${view?.turn.status}`
  )
  if (!view) return <div className="loading muted">{t('graph.review.opening')}</div>

  const { session, messages, problems, turn } = view
  const running = turn.status === 'running'
  const done = session.phase === 'done'
  // A review asks one question per idea, in the order the ideas were picked.
  const total = Math.max(session.targets.length, problems.length, 1)
  const current = done ? undefined : problems.at(-1)
  const earlier = current ? problems.slice(0, -1) : problems
  const canNext = !done && !running && turn.status !== 'error' && !!current?.endedAt
  const goalSeq = messages.find((m) => m.role === 'learner')?.seq
  const segState = (i: number): 'done' | 'current' | 'todo' =>
    problems[i]?.endedAt
      ? 'done'
      : !done && i === Math.max(0, problems.length - 1)
        ? 'current'
        : 'todo'
  const caption = done
    ? t('graph.review.finished')
    : t('graph.review.progress', { n: Math.min(total, Math.max(1, problems.length)), total })

  // The open question's part of the conversation: from the message that asked it onwards.
  const shown = current
    ? messages.filter((m) => m.seq >= current.messageSeq && m.role !== 'divider')
    : done
      ? messages.filter((m) => m.role === 'note')
      : messages.filter((m) => m.role === 'teacher' && m.seq !== goalSeq)

  const card = (p: ProblemView, live: boolean): JSX.Element => (
    <ProblemCard
      key={p.id}
      problem={p}
      codeLanguage={lessonLanguage(session)}
      disabled={!live || running}
      hints={false}
      onAnswer={(a) => practice.answer(p.id, a)}
      onHint={practice.hint}
      onSkip={practice.skip}
    />
  )

  const tickLine = (p: ProblemView, i: number): JSX.Element => (
    <div key={p.id} className="past-step">
      <button
        className="past-step-line"
        aria-expanded={unfolded.has(p.id)}
        onClick={() =>
          setUnfolded((u) => {
            const next = new Set(u)
            if (next.has(p.id)) next.delete(p.id)
            else next.add(p.id)
            return next
          })
        }
      >
        <span
          className="past-tick"
          data-done={p.verdict === 'right' || undefined}
          aria-hidden="true"
        >
          {p.verdict === 'right' ? '✓' : '·'}
        </span>
        {t('graph.review.tick_line', {
          n: i + 1,
          verdict: t(`graph.review.verdict.${p.verdict ?? 'none'}`)
        })}
      </button>
      {unfolded.has(p.id) && <div className="past-step-body">{card(p, false)}</div>}
    </div>
  )

  const verdicts = problems.filter((p) => p.verdict).map((p) => p.verdict!)

  return (
    <div className="lesson lesson-steps review">
      <div className="lesson-main">
        <header className="lesson-header">
          <div
            className="lesson-top"
            style={colour ? ({ '--subject': colour } as CSSProperties) : undefined}
          >
            <h1 className="lesson-title">{t('graph.review.title')}</h1>
            <div className="lesson-progress" role="status">
              <StepSegments states={Array.from({ length: total }, (_, i) => segState(i))} />
              <span className="lesson-caption">{caption}</span>
            </div>
            <div className="lesson-tools">
              {!done && (
                <button
                  className="btn btn-quiet"
                  disabled={running}
                  onClick={() => setConfirmEnd(true)}
                >
                  {t('graph.review.end')}
                </button>
              )}
            </div>
          </div>
          {confirmEnd && (
            <div className="idea-confirm" role="alert">
              <p>{t('graph.review.end_confirm')}</p>
              <div className="idea-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setConfirmEnd(false)
                    practice.end()
                  }}
                >
                  {t('graph.review.end')}
                </button>
                <button className="btn" onClick={() => setConfirmEnd(false)}>
                  {t('graph.review.keep_going')}
                </button>
              </div>
            </div>
          )}
        </header>

        <div className="lesson-column">
          {earlier.length > 0 && <div className="past-steps">{earlier.map(tickLine)}</div>}

          {done && verdicts.length > 0 && (
            <p className="review-summary">{reviewSummary(verdicts, t)}</p>
          )}

          <div className="lesson-step">
            {shown.map((m) => {
              if (m.role === 'learner')
                return (
                  <section key={m.id} className="lesson-block learner-message" style={learnerLabel}>
                    <p>{m.markdown}</p>
                  </section>
                )
              const here = current && m.seq === current.messageSeq ? [current] : []
              if (!m.markdown.trim() && !here.length) return null
              return (
                <section
                  key={m.id}
                  className={m.role === 'note' ? 'lesson-block recap' : 'lesson-block'}
                >
                  {m.markdown.trim() && <MarkdownMath markdown={m.markdown} />}
                  {here.map((p) => card(p, true))}
                </section>
              )
            })}
          </div>

          {canNext && (
            <div className="next-step">
              <button className="btn btn-primary" onClick={practice.next}>
                {t('graph.review.next')}
              </button>
            </div>
          )}
          {error && <div className="error-text">{error}</div>}
          <TurnStatus turn={turn} onRetry={retry} firstTurn={problems.length === 0} />
          <div ref={anchorRef} />
        </div>
        {!done && (
          <Composer
            running={running}
            queued={queued.length}
            onSend={send}
            onStop={stop}
            placeholder={t('graph.review.ask')}
          />
        )}
      </div>
    </div>
  )
}
