import { CodeAnswer, type LastRun } from '../lesson/CodeAnswer'
import { asksForCode } from '../../../core/code/languages'
import { useProjectFile } from '../lesson/useProjectFile'
import { useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Answer } from '../../../core/types'
import type { HintLevel, ProblemMode, ProblemView } from '../../../core/practice/types'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { AnswerInput, ConfidenceSlider } from '../lesson/AnswerInput'

/**
 * Labels come from the dictionaries: a mode is `papers.problem.mode.<mode>`, a hint level
 * `papers.problem.level.l<n>`, a verdict `papers.problem.verdict.<verdict>`.
 */
const modeKey = (m: ProblemMode) => `papers.problem.mode.${m}` as const
const levelKey = (l: HintLevel) => `papers.problem.level.l${l}` as const
/** Each verdict's tone; its label is `papers.problem.verdict.<verdict>`. */
const VERDICT_TONE = {
  right: 'good',
  wrong: 'bad',
  partial: 'quiet',
  skipped: 'quiet'
} as const

/**
 * One practice problem: what kind it is, the question, his answer, the hints he asked for (each
 * labelled by how much it gave away), and once it ends, the verdict and the model solution,
 * folded so he can try to see it for himself first.
 */
/** His submitted code as a Markdown code block. */
const FENCE = '```'
const codeBlock = (code: string, language?: string): string =>
  `${FENCE}${language ?? ''}\n${code}\n${FENCE}`

export function ProblemCard({
  problem: p,
  disabled,
  onAnswer,
  onHint,
  onSkip,
  hints = true,
  codeLanguage,
  projectId
}: {
  problem: ProblemView
  /** The language the session works in: code boxes open in it unless the problem names its own. */
  codeLanguage?: string | null
  /** A practice on a copy of his finished project: its problems work on the copy's files. */
  projectId?: string
  disabled: boolean
  /** May resolve false when sending failed: the card unlocks so he can send it again. */
  onAnswer: (a: Answer) => unknown
  onHint: () => void
  onSkip: () => void
  /** False in a review, which has no hint chain (final-version design §8). */
  hints?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const ids = useId()
  const [choice, setChoice] = useState<number | null>(null)
  const [text, setText] = useState(p.kind === 'code' ? (p.code?.starter ?? '') : '')
  // Code problems: the language he writes in, and what his last Run printed.
  const [language, setLanguage] = useState(p.code?.language ?? codeLanguage ?? 'python')
  const [lastRun, setLastRun] = useState<LastRun | null>(null)
  // Explain problems can carry code too (as in check cards).
  // The editor opens only when the problem asks for code: tools appear because the tutor asked.
  const codeOpen = p.kind === 'explain' && asksForCode(p.prompt)
  const file = p.kind === 'code' && projectId ? p.code?.file : undefined
  const runProject = useProjectFile({
    projectId,
    file,
    starter: p.code?.starter,
    language,
    setText
  })
  const [extraCode, setExtraCode] = useState('')
  const [confidence, setConfidence] = useState<number | null>(null)
  const [thinking, setThinking] = useState('')
  const [sent, setSent] = useState(false)
  const ended = !!p.endedAt
  const answering = !p.answer && !ended
  const locked = disabled || sent || !answering
  const ready =
    p.kind === 'choice'
      ? choice !== null
      : text.trim().length > 0 || (codeOpen && extraCode.trim().length > 0)

  function submit(): void {
    if (locked || !ready) return
    const a: Answer = {}
    if (p.kind === 'choice') a.choiceIndex = choice!
    else if (p.kind === 'code') {
      a.code = text
      a.language = language
      a.run = lastRun && lastRun.code === text ? lastRun.result : null
    } else if (p.kind === 'math') a.latex = text.trim()
    else if (text.trim()) a.text = text.trim()
    if (codeOpen && extraCode.trim()) {
      a.code = extraCode
      a.language = language
      a.run = lastRun && lastRun.code === extraCode ? lastRun.result : null
    }
    if (confidence !== null) a.confidence = confidence
    if (thinking.trim()) a.thinking = thinking.trim()
    setSent(true)
    void Promise.resolve(onAnswer(a)).then((ok) => {
      if (ok === false) setSent(false)
    })
  }

  const verdict = p.verdict
    ? { text: t(`papers.problem.verdict.${p.verdict}`), tone: VERDICT_TONE[p.verdict] }
    : null
  const yours =
    p.answer?.dontKnow === true
      ? t('papers.problem.dont_know')
      : p.answer?.choiceIndex !== undefined
        ? (p.options?.[p.answer.choiceIndex] ?? '')
        : p.answer?.code !== undefined
          ? [p.answer.text, codeBlock(p.answer.code, p.answer.language)]
              .filter(Boolean)
              .join('\n\n')
          : p.kind === 'math' && p.answer?.latex
            ? `$${p.answer.latex}$`
            : (p.answer?.text ?? '')

  return (
    <div className={ended ? 'check-card answered problem-card' : 'check-card problem-card'}>
      <div className="check-tags">
        <span className="tag">{t(modeKey(p.mode))}</span>
        {p.retestOf && (
          <span className="tag" data-kind="predict">
            {t('papers.problem.retest')}
          </span>
        )}
        {verdict && (
          <span className="tag" data-tone={verdict.tone}>
            {verdict.text}
          </span>
        )}
      </div>
      <div className="check-prompt">
        <MarkdownMath markdown={p.prompt} />
      </div>

      {answering ? (
        <>
          <AnswerInput
            kind={p.kind}
            options={p.options}
            name={`${ids}-choice`}
            choice={choice}
            onChoice={setChoice}
            text={text}
            onText={setText}
            disabled={locked}
          />
          {p.kind === 'code' && (
            <CodeAnswer
              code={text}
              onCode={setText}
              language={language}
              onLanguage={setLanguage}
              setup={p.code?.setup}
              tests={p.code?.tests}
              run={lastRun}
              onRun={setLastRun}
              disabled={locked}
              {...(file && runProject ? { runWith: runProject, file } : {})}
            />
          )}
          {codeOpen && (
            <CodeAnswer
              code={extraCode}
              onCode={setExtraCode}
              language={language}
              onLanguage={setLanguage}
              run={lastRun}
              onRun={setLastRun}
              disabled={locked}
            />
          )}
          <ConfidenceSlider value={confidence} onChange={setConfidence} disabled={locked} />
        </>
      ) : (
        yours && (
          <div className="answer-line">
            <span className="field-label">{t('papers.problem.your_answer')}</span>
            <MarkdownMath markdown={yours} inline />
            {p.answer?.confidence !== undefined && (
              <span className="muted">
                {' '}
                · {t('papers.problem.sure', { n: p.answer.confidence })}
              </span>
            )}
          </div>
        )
      )}

      {p.hints.length > 0 && (
        <ol className="hint-list" aria-label={t('papers.problem.hints')}>
          {p.hints.map((h, i) => (
            <li key={i}>
              <span className="tag">{t(levelKey(h.level))}</span>
              <MarkdownMath markdown={h.text} inline />
            </li>
          ))}
        </ol>
      )}

      {answering && (
        <details className="thinking-more">
          <summary>{t('papers.problem.your_thinking')}</summary>
          <label className="thinking-field">
            <span className="visually-hidden">{t('papers.problem.thinking_label')}</span>
            <textarea
              className="thinking"
              placeholder={t('papers.problem.thinking_placeholder')}
              value={thinking}
              disabled={locked}
              rows={2}
              onChange={(e) => setThinking(e.target.value)}
            />
          </label>
        </details>
      )}

      {p.answer && !ended && <p className="muted problem-wait">{t('papers.problem.marking')}</p>}

      {ended && (p.firstBreak || p.whatWorked) && (
        <p className="problem-note">
          <span className="field-label">
            {p.whatWorked ? t('papers.problem.what_worked') : t('papers.problem.went_off')}{' '}
          </span>
          <MarkdownMath markdown={(p.whatWorked ?? p.firstBreak)!} inline />
        </p>
      )}

      {ended && p.modelSolution && (
        <details className="thinking-more model-solution">
          <summary>{t('papers.problem.model_solution')}</summary>
          <div className="explanation">
            <MarkdownMath markdown={p.modelSolution} />
          </div>
        </details>
      )}

      {answering && (
        <div className="check-actions">
          {hints && (
            <button className="btn" disabled={locked} onClick={onHint}>
              {t('papers.problem.hint')}
            </button>
          )}
          <button className="btn" disabled={locked} onClick={onSkip}>
            {t('papers.problem.skip')}
          </button>
          <button className="btn btn-primary" disabled={locked || !ready} onClick={submit}>
            {t('papers.problem.submit')}
          </button>
        </div>
      )}
    </div>
  )
}
