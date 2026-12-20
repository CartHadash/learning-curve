import { useStudyScreen } from '../study/clock'
import { TagChips } from '../subjects/TagChips'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { useLearnerLabel } from '../app/language'
import { owedRetests, PRACTICE_TARGET } from '../../../core/practice/arc'
import type { Problem, ProblemView } from '../../../core/practice/types'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { Composer } from '../lesson/Composer'
import { TurnStatus } from '../lesson/TurnStatus'
import { useSession } from '../lesson/useSession'
import { useStickToBottom } from '../lesson/useStickToBottom'
import { ProblemCard } from './ProblemCard'
import './practice.css'
import { lessonLanguage } from '../../../core/code/languages'

/** The retest arithmetic only reads verdicts and hints, never the hidden solution. */
const asProblems = (ps: ProblemView[]): Problem[] => ps as Problem[]

/**
 * A practice session: problems one at a time with short teaching between them, "Next problem"
 * once a verdict is in, and at the end a summary with every miss and whether its retest held.
 */
export function PracticeView({ sessionId }: { sessionId: string }): JSX.Element {
  useStudyScreen(sessionId)
  const { t } = useTranslation()
  const learnerLabel = useLearnerLabel()
  const { view, error, retry, send, stop, queued, practice } = useSession(sessionId)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const last = view?.messages.at(-1)
  const anchorRef = useStickToBottom(
    `${view?.messages.length}:${last?.markdown.length}:${view?.problems.map((p) => `${p.id}${p.verdict ?? ''}${p.hints.length}`).join()}:${view?.turn.status}`
  )
  if (!view) return <div className="loading muted">{t('papers.practice.loading')}</div>

  const { session, messages, problems, turn } = view
  const running = turn.status === 'running'
  const done = session.phase === 'done'
  const owed = owedRetests(asProblems(problems))
  const current = problems.at(-1)
  const goalSeq = messages.find((m) => m.role === 'learner')?.seq
  const fresh = problems.filter((p) => !p.retestOf).length
  const canNext = !done && !running && turn.status !== 'error' && !!current?.endedAt

  return (
    <div className="lesson practice">
      <div className="lesson-main">
        <header className="lesson-header">
          <div className="lesson-header-row">
            <div className="phase-label">{t('papers.practice.phase')}</div>
            {!done && (
              <button
                className="btn btn-quiet"
                disabled={running}
                onClick={() => setConfirmEnd(true)}
              >
                {t('papers.practice.end')}
              </button>
            )}
          </div>
          <h1>{session.title}</h1>
          <TagChips sessionId={session.id} />
          <p className="practice-progress">
            {done
              ? t('papers.practice.problems_count', { count: problems.length })
              : t('papers.practice.progress', {
                  n: Math.max(1, problems.length),
                  total: Math.max(PRACTICE_TARGET, fresh)
                })}
            {owed.length > 0 && ` · ${t('papers.practice.to_retest', { n: owed.length })}`}
          </p>
          {confirmEnd && (
            <div className="idea-confirm" role="alert">
              <p>
                {t('papers.practice.end_confirm')}
                {owed.length ? ` ${t('papers.practice.retest_later', { count: owed.length })}` : ''}
              </p>
              <div className="idea-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setConfirmEnd(false)
                    practice.end()
                  }}
                >
                  {t('papers.practice.end')}
                </button>
                <button className="btn" onClick={() => setConfirmEnd(false)}>
                  {t('papers.practice.keep_going')}
                </button>
              </div>
            </div>
          )}
        </header>

        {messages.map((m) => {
          if (m.role === 'divider' || m.seq === goalSeq) return null
          const here = problems.filter((p) => p.messageSeq === m.seq)
          if (m.role === 'learner')
            return (
              <section key={m.id} className="lesson-block learner-message" style={learnerLabel}>
                <p>{m.markdown}</p>
              </section>
            )
          if (!m.markdown.trim() && !here.length) return null
          return (
            <section
              key={m.id}
              className={m.role === 'note' ? 'lesson-block recap' : 'lesson-block'}
            >
              {m.role === 'note' && (
                <h2 className="recap-title">{t('papers.practice.how_it_went')}</h2>
              )}
              {m.markdown.trim() && <MarkdownMath markdown={m.markdown} />}
              {here.map((p) => (
                <ProblemCard
                  key={p.id}
                  problem={p}
                  codeLanguage={lessonLanguage(session)}
                  {...(p.code?.file ? { projectId: session.id } : {})}
                  disabled={running}
                  onAnswer={(a) => practice.answer(p.id, a)}
                  onHint={practice.hint}
                  onSkip={practice.skip}
                />
              ))}
            </section>
          )
        })}

        {done && <MissTable problems={problems} />}
        {canNext && (
          <div className="practice-next">
            <button className="btn btn-primary" onClick={practice.next}>
              {t('papers.practice.next')}
            </button>
          </div>
        )}
        {error && <div className="error-text">{error}</div>}
        <TurnStatus turn={turn} onRetry={retry} firstTurn={problems.length === 0} />
        <div ref={anchorRef} />
        {!done && (
          <Composer
            running={running}
            queued={queued.length}
            onSend={send}
            onStop={stop}
            placeholder={t('papers.practice.composer_placeholder')}
          />
        )}
      </div>
    </div>
  )
}

/** Every miss, what broke, and how its retest went. */
function MissTable({ problems }: { problems: ProblemView[] }): JSX.Element | null {
  const { t } = useTranslation()
  const misses = problems.filter(
    (p) => !p.retestOf && (p.verdict === 'wrong' || p.verdict === 'partial')
  )
  if (!misses.length) return null
  const retestOf = (id: string): ProblemView | undefined => problems.find((p) => p.retestOf === id)
  return (
    <table className="chains-table miss-table">
      <thead>
        <tr>
          <th scope="col">{t('papers.practice.col_problem')}</th>
          <th scope="col">{t('papers.practice.col_broke')}</th>
          <th scope="col">{t('papers.practice.col_retested')}</th>
        </tr>
      </thead>
      <tbody>
        {misses.map((p) => {
          const r = retestOf(p.id)
          return (
            <tr key={p.id}>
              <td>
                <MarkdownMath markdown={p.prompt} inline />
              </td>
              <td>{p.firstBreak ?? ''}</td>
              <td>
                {!r
                  ? t('papers.practice.for_next_time')
                  : r.verdict === 'right'
                    ? t('papers.practice.right_this_time')
                    : r.verdict === 'skipped'
                      ? t('papers.practice.skipped')
                      : t('papers.practice.still_shaky')}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
