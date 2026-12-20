import { CodeAnswer, TestList, type LastRun } from './CodeAnswer'
import { TraceCode, TraceInput, TraceResult } from './TraceTable'
import { asksForCode, type CodeRun } from '../../../core/code/languages'
import { useCallback, useEffect, useId, useRef, useState, type JSX } from 'react'
import type { Answer, Check, Verdict } from '../../../core/types'
import { MarkdownMath } from './MarkdownMath'
import { AnswerInput, ConfidenceSlider } from './AnswerInput'
import { PhotoAttach, PhotoStrip } from './PhotoAttach'
import { MAX_PHOTOS, usePhotoUploads } from './photos'
import { useKeys, useShortcut } from '../keyboard/useShortcut'
import { optionIndexForKey } from '../keyboard/shortcuts'
import { DrawnCheck } from '../components/DrawnCheck'
import { useVerdictSound } from '../sound/useSound'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'

const verdictLabel = (v: Verdict, t: TFunction): string => t(`lesson.check.verdict.${v}`)

/** True for checks that are graded and therefore ask how sure he is. */
const isGraded = (c: Check): boolean => c.kind !== 'question'

/** What the card is, shown as a small tag above the question. */
function kindTag(c: Check, t: TFunction): string {
  if (c.kind === 'question') return t('lesson.check.kind.question')
  if (c.purpose === 'predict') return t('lesson.check.kind.predict_first')
  const probe = c.nodeId === undefined
  if (c.kind === 'code')
    return probe ? t('lesson.check.kind.probe_code') : t('lesson.check.kind.check_code')
  if (c.kind === 'trace')
    return probe ? t('lesson.check.kind.probe_trace') : t('lesson.check.kind.check_trace')
  return probe ? t('lesson.check.kind.probe') : t('lesson.check.kind.check')
}

/** How it went, as a second tag once answered (none for an open card). */
function outcomeTag(
  c: Check,
  t: TFunction
): { text: string; tone: 'good' | 'bad' | 'quiet' } | null {
  const a = c.answer
  if (!a) return null
  if (a.skipped) return { text: t('lesson.check.outcome.set_aside'), tone: 'quiet' }
  if (a.dontKnow) return { text: t('lesson.check.outcome.didnt_know'), tone: 'quiet' }
  if (c.purpose === 'predict')
    return { text: t('lesson.check.outcome.your_prediction'), tone: 'quiet' }
  if (!c.verdict) return null
  return {
    text: verdictLabel(c.verdict, t),
    tone: c.verdict === 'correct' ? 'good' : c.verdict === 'incorrect' ? 'bad' : 'quiet'
  }
}

export function CheckCard({
  check,
  onSubmit,
  disabled = false,
  initialPhotos,
  onPhotosTaken,
  socratic = false,
  tapToAnswer = false,
  presetConfidence,
  codeLanguage,
  projectId
}: {
  check: Check
  /** A code project's lesson (its session id): a check with a file opens that project file. */
  projectId?: string
  /** The language the lesson teaches: code boxes open in it unless the check names its own. */
  codeLanguage?: string | null
  /** May resolve false when the answer was refused before it was saved: the card opens again. */
  onSubmit: (answer: Answer) => unknown
  disabled?: boolean
  /**
   * A question whose options send themselves when tapped, with no box of its own: the page's
   * message box takes any other answer (the setup conversation).
   */
  tapToAnswer?: boolean
  /** A Socratic lesson: offers "Just tell me" (study tools design §5). */
  socratic?: boolean
  /** Photos already chosen for this answer (from the inbox). */
  initialPhotos?: string[]
  /** Called once when this card has taken the inbox photos, so no later check gets them. */
  onPhotosTaken?: () => void
  /**
   * A confidence shown as if he had chosen it, set again whenever this changes (the tour's
   * example check). Absent on real checks, which start unset.
   */
  presetConfidence?: number | null
}): JSX.Element {
  // Answered before this card appeared (history, a reopened lesson): its mark and explanation show
  // still. Answered while it was on screen: they draw in, as an earned moment.
  const [answeredAtMount] = useState(!!check.answer)
  if (check.answer) return <AnsweredCheck check={check} still={answeredAtMount} />
  return (
    <OpenCheck
      check={check}
      onSubmit={onSubmit}
      disabled={disabled}
      initialPhotos={initialPhotos}
      onPhotosTaken={onPhotosTaken}
      socratic={socratic}
      tapToAnswer={tapToAnswer}
      presetConfidence={presetConfidence}
      codeLanguage={codeLanguage}
      projectId={projectId}
    />
  )
}

function OpenCheck({
  check,
  onSubmit,
  disabled,
  initialPhotos,
  onPhotosTaken,
  socratic,
  tapToAnswer,
  presetConfidence,
  codeLanguage,
  projectId
}: {
  /** The language the lesson teaches: code boxes open in it unless the check names its own. */
  codeLanguage?: string | null
  projectId?: string
  socratic: boolean
  tapToAnswer: boolean
  check: Check
  onSubmit: (answer: Answer) => unknown
  disabled: boolean
  initialPhotos?: string[]
  onPhotosTaken?: () => void
  presetConfidence?: number | null
}): JSX.Element {
  const { t } = useTranslation()
  const ids = useId()
  const [choice, setChoice] = useState<number | null>(null)
  const [text, setText] = useState(check.kind === 'code' ? (check.code?.starter ?? '') : '')
  // Code checks: the language he writes in, and what his last Run printed.
  const [language, setLanguage] = useState(check.code?.language ?? codeLanguage ?? 'python')
  const [lastRun, setLastRun] = useState<LastRun | null>(null)
  // A code project's check opens its file as it stands in the project (v0.3.0).
  const file = check.kind === 'code' && projectId ? check.code?.file : undefined
  useEffect(() => {
    if (!file || !projectId) return
    let live = true
    void Promise.resolve(window.lc.invoke('project:files', { sessionId: projectId }))
      .then((p) => {
        const saved = p?.files.find((f) => f.path === file)
        // Only into an editor he hasn't typed in yet.
        if (live && saved)
          setText((now) => (now === (check.code?.starter ?? '') ? saved.content : now))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [file, projectId, check.code?.starter])
  const runProject = useCallback(
    async (code: string, withTests: boolean): Promise<CodeRun> => {
      const r = await window.lc.invoke('project:run', {
        sessionId: projectId!,
        language,
        tests: withTests,
        open: { path: file!, content: code }
      })
      return {
        output: r.output,
        ok: r.ok,
        timedOut: r.timedOut,
        ...(r.tests ? { tests: r.tests } : {}),
        ...(r.missing ? { missing: true } : {})
      }
    },
    [projectId, language, file]
  )
  // Explain checks can carry code too: the editor opens by itself when the question asks for
  // code (Claude sometimes wants code and a sentence in one check), or when he adds it.
  // The editor opens only when the check asks for code: tools appear because the tutor asked.
  const codeOpen = check.kind === 'explain' && asksForCode(check.prompt)
  const [extraCode, setExtraCode] = useState('')
  const [confidence, setConfidence] = useState<number | null>(presetConfidence ?? null)
  // A new preset replaces whatever is shown (React's "adjust state when a prop changes").
  const [preset, setPreset] = useState(presetConfidence)
  if (presetConfidence !== preset) {
    setPreset(presetConfidence)
    setConfidence(presetConfidence ?? null)
  }
  const [thinking, setThinking] = useState('')
  // A question's chosen chips (several unless the tutor asked for one), and whether "Other" opened
  // the reply box. A question without chips always shows the box.
  const [picked, setPicked] = useState<number[]>([])
  const chipCount = check.kind === 'question' ? (check.options?.length ?? 0) : 0
  const [otherOpen, setOtherOpen] = useState(false)
  const replyShown = chipCount === 0 || otherOpen
  function toggleChip(i: number): void {
    if (check.single) {
      setOtherOpen(false)
      setPicked((p) => (p.includes(i) ? [] : [i]))
    } else setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort()))
  }
  function toggleOther(): void {
    if (check.single && !otherOpen) setPicked([])
    setOtherOpen((o) => !o)
  }
  const uploads = usePhotoUploads(initialPhotos?.slice(0, MAX_PHOTOS))
  // The photos are now this card's; tell the app once so later checks start empty.
  const tookPhotos = useRef(false)
  useEffect(() => {
    if (tookPhotos.current || !initialPhotos?.length) return
    tookPhotos.current = true
    onPhotosTaken?.()
  }, [initialPhotos, onPhotosTaken])
  // Set the moment he submits, so the card locks before the main process has even replied.
  const [sent, setSent] = useState(false)
  const graded = isGraded(check)
  const locked = disabled || sent

  // For maths and explanations a photo of his working can be the whole answer.
  // Trace checks: his table, one empty row to start (a cell per variable, then Output).
  const [traceRows, setTraceRows] = useState<string[][]>(() => [
    [...(check.code?.trace ?? []), 'Output'].map(() => '')
  ])
  const hasAnswer =
    check.kind === 'choice'
      ? choice !== null
      : check.kind === 'trace'
        ? traceRows.some((r) => r.some((c) => c.trim()))
        : (check.kind === 'question' && picked.length > 0) ||
          (replyShown && text.trim().length > 0) ||
          (codeOpen && extraCode.trim().length > 0) ||
          (graded && uploads.photos.length > 0)
  const ready = hasAnswer && !locked && !uploads.busy

  function send(a: Answer): void {
    if (thinking.trim()) a.thinking = thinking.trim()
    setSent(true)
    // Refused before it was saved (the turn was still busy, say): he can send it again.
    void Promise.resolve(onSubmit(a)).then((ok) => {
      if (ok === false) setSent(false)
    })
  }

  function submit(): void {
    if (!ready) return
    if (check.kind === 'trace') {
      // The app records the real trace now, so Claude gets both tables to compare.
      setSent(true)
      const rows = traceRows
      const variables = check.code?.trace ?? []
      void window.lc
        .invoke('code:run', {
          language: 'python',
          code: check.code?.starter ?? '',
          trace: variables
        })
        .then(
          (r) =>
            r.trace
              ? { real: r.trace }
              : {
                  stopped: r.timedOut
                    ? t('lesson.check.trace_too_long')
                    : r.output.trim()
                      ? t('lesson.check.trace_not_recorded_because', {
                          reason: r.output.trim().split('\n').pop()
                        })
                      : t('lesson.check.trace_not_recorded')
                },
          () => ({ stopped: t('lesson.check.trace_not_recorded') })
        )
        .then((got) => {
          const a: Answer = { trace: { rows, variables, ...got } }
          if (graded && confidence !== null) a.confidence = confidence
          send(a)
        })
      return
    }
    const a: Answer = {}
    if (check.kind === 'choice') a.choiceIndex = choice!
    else if (check.kind === 'question') {
      // Every chosen chip, then his own words if he wrote any under "Other".
      const parts = picked.map((i) => check.options![i])
      if (replyShown && text.trim()) parts.push(text.trim())
      a.text = parts.join('; ')
    } else if (check.kind === 'code') {
      a.code = text
      a.language = language
      // Only a run of exactly this code counts as its output.
      a.run = lastRun && lastRun.code === text ? lastRun.result : null
    } else if (text.trim()) {
      if (check.kind === 'math') a.latex = text.trim()
      else a.text = text.trim()
    }
    if (codeOpen && extraCode.trim()) {
      a.code = extraCode
      a.language = language
      a.run = lastRun && lastRun.code === extraCode ? lastRun.result : null
    }
    if (uploads.photos.length) a.photoPaths = uploads.photos
    if (graded && confidence !== null) a.confidence = confidence
    send(a)
  }

  // 1–6 pick an option; ⌘Return submits from anywhere, including the thinking fields.
  const optionCount = check.kind === 'choice' ? (check.options?.length ?? 0) : 0
  useKeys(
    (e, typing) => {
      const i = optionIndexForKey(e, typing, optionCount)
      if (i === null) return false
      setChoice(i)
      return true
    },
    !locked && optionCount > 0
  )
  useShortcut('submit-check', submit, !locked)

  function dontKnow(): void {
    if (locked) return
    send({ dontKnow: true })
  }

  // A photo of working only makes sense where there is working: maths and explanations.
  const photosAllowed = check.kind === 'math' || check.kind === 'explain'

  if (tapToAnswer && check.kind === 'question')
    return (
      <div className="check-card" data-tap aria-busy={locked}>
        <div className="check-prompt">
          <MarkdownMath markdown={check.prompt} />
        </div>
        {!!check.options?.length && (
          <div className="suggestions">
            {check.options.map((o, i) => (
              <button
                key={i}
                className="chip"
                disabled={locked}
                onClick={() => !locked && send({ text: o })}
              >
                {o}
              </button>
            ))}
          </div>
        )}
      </div>
    )

  return (
    <div
      className="check-card"
      aria-busy={locked}
      onPaste={(e) => {
        const files = [...(e.clipboardData?.files ?? [])]
        if (!photosAllowed || locked || !files.length) return
        e.preventDefault()
        uploads.add(files)
      }}
      onDragOver={(e) => {
        if (photosAllowed && !locked) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!photosAllowed || locked) return
        e.preventDefault()
        uploads.add([...e.dataTransfer.files])
      }}
    >
      <div className="check-tags">
        <span className="tag" data-kind={check.purpose === 'predict' ? 'predict' : 'plain'}>
          {kindTag(check, t)}
        </span>
      </div>
      <div className="check-prompt">
        <MarkdownMath markdown={check.prompt} />
      </div>

      {check.kind === 'trace' && (
        <>
          {sent && (
            <p className="muted trace-running" role="status">
              {t('lesson.check.trace_running')}
            </p>
          )}
          <TraceCode code={check.code?.starter ?? ''} />
          <TraceInput
            variables={check.code?.trace ?? []}
            rows={traceRows}
            onRows={setTraceRows}
            disabled={locked}
          />
        </>
      )}

      {check.kind === 'question' && chipCount > 0 && (
        <div className="suggestions" role="group" aria-label={t('lesson.answer_input.options')}>
          {check.options!.map((o, i) => (
            <button
              key={i}
              type="button"
              className="chip"
              aria-pressed={picked.includes(i)}
              disabled={locked}
              onClick={() => toggleChip(i)}
            >
              {o}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            aria-pressed={otherOpen}
            disabled={locked}
            onClick={toggleOther}
          >
            {t('lesson.check.other')}
          </button>
        </div>
      )}

      {(check.kind !== 'question' || replyShown) && (
        <AnswerInput
          kind={check.kind}
          options={check.options}
          name={`${ids}-choice`}
          choice={choice}
          onChoice={setChoice}
          text={text}
          onText={setText}
          disabled={locked}
          hideSuggestions
        />
      )}

      {check.kind === 'code' && (
        <CodeAnswer
          code={text}
          onCode={setText}
          language={language}
          onLanguage={setLanguage}
          setup={check.code?.setup}
          tests={check.code?.tests}
          run={lastRun}
          onRun={setLastRun}
          disabled={locked}
          {...(file ? { runWith: runProject, file } : {})}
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

      {photosAllowed && (
        <PhotoAttach
          photos={uploads.photos}
          busy={uploads.busy}
          error={uploads.error}
          onAdd={uploads.add}
          onRemove={uploads.remove}
          disabled={locked}
        />
      )}

      {graded && <ConfidenceSlider value={confidence} onChange={setConfidence} disabled={locked} />}

      {/* One box and no caption (fix run A): he writes whatever he thinks, about the question
          or the reading, and the tutor reads it as it is. */}
      <details className="thinking-more">
        <summary>{t('lesson.check.thinking_title')}</summary>
        <label className="thinking-field">
          <span className="visually-hidden">{t('lesson.check.thinking_label')}</span>
          <textarea
            className="thinking"
            placeholder={t('lesson.check.thinking_placeholder')}
            value={thinking}
            disabled={locked}
            rows={2}
            onChange={(e) => setThinking(e.target.value)}
          />
        </label>
      </details>

      <div className="check-actions">
        {socratic && graded && (
          <button
            className="btn"
            disabled={locked}
            title={t('lesson.check.just_tell_title')}
            onClick={() => !locked && send({ dontKnow: true, justTell: true })}
          >
            {t('lesson.check.just_tell')}
          </button>
        )}
        {graded && (
          <button className="btn" disabled={locked} onClick={dontKnow}>
            {t('lesson.check.dont_know')}
          </button>
        )}
        <button className="btn btn-primary" disabled={!ready} onClick={submit}>
          {t('lesson.check.submit')}
        </button>
      </div>
    </div>
  )
}

function AnsweredCheck({ check, still }: { check: Check; still: boolean }): JSX.Element {
  const { t } = useTranslation()
  const a = check.answer!
  // A prediction is a guess made before the explanation: show the reveal, never a verdict.
  const predict = check.purpose === 'predict'
  const outcome = outcomeTag(check, t)
  const answerText = a.skipped
    ? t('lesson.check.answer_set_aside')
    : a.dontKnow
      ? t('lesson.check.dont_know')
      : (a.latex ?? a.text ?? (a.photoPaths?.length ? t('lesson.check.answer_photos') : ''))
  const showOptions = check.kind === 'choice' && !!check.options?.length
  // A tone when the verdict arrives while he is looking; never for a prediction or old history.
  const card = useRef<HTMLDivElement>(null)
  useVerdictSound(predict ? undefined : check.verdict, still, card)

  /** right: the correct answer. wrong: his pick when it wasn't (never on a prediction). */
  function markFor(i: number): 'right' | 'wrong' | 'picked' | undefined {
    const picked = a.choiceIndex === i
    // Re-marked by the tutor: the key it gave was wrong, so only his own pick is marked.
    if (check.regrade && !predict) {
      if (!picked) return undefined
      return check.verdict === 'correct' ? 'right' : 'wrong'
    }
    if (check.correctIndex === i) return 'right'
    if (picked) return predict || check.correctIndex === undefined ? 'picked' : 'wrong'
    return undefined
  }

  return (
    <div
      ref={card}
      className="check-card answered"
      data-verdict={predict ? 'prediction' : (check.verdict ?? 'none')}
      data-still={still || undefined}
    >
      <div className="check-tags">
        <span className="tag" data-kind={predict ? 'predict' : 'plain'}>
          {predict ? t('lesson.check.kind.prediction') : kindTag(check, t)}
        </span>
        {outcome && (
          <span className="tag" data-tone={outcome.tone}>
            {check.verdict === 'correct' && outcome.tone === 'good' && <DrawnCheck />}
            {outcome.text}
          </span>
        )}
      </div>
      <div className="check-prompt">
        <MarkdownMath markdown={check.prompt} />
      </div>

      {a.trace ? (
        <>
          {check.code?.starter && <TraceCode code={check.code.starter} />}
          <TraceResult answer={a.trace} />
        </>
      ) : showOptions ? (
        <ol className="options answered-options">
          {check.options!.map((o, i) => {
            const mark = markFor(i)
            return (
              <li key={i} className="option" data-mark={mark}>
                <span className="option-mark" aria-hidden="true">
                  {mark === 'right' ? <DrawnCheck /> : mark === 'wrong' ? '✗' : ''}
                </span>
                {/* Full-size fractions: an answer option has room, and small ones are hard to read. */}
                <MarkdownMath markdown={o.replace(/\\frac(?![a-zA-Z])/g, '\\dfrac')} inline />
                {a.choiceIndex === i && (
                  <span className="option-note">{t('lesson.check.your_answer')}</span>
                )}
                {mark === 'right' && a.choiceIndex !== i && (
                  <span className="visually-hidden"> {t('lesson.check.right_answer')}</span>
                )}
              </li>
            )
          })}
        </ol>
      ) : a.code !== undefined ? (
        <div className="answer-line answer-code-line">
          {a.text && (
            <>
              <span className="field-label">{t('lesson.check.your_answer')}</span>
              <MarkdownMath markdown={a.text} inline />
            </>
          )}
          <span className="field-label">{t('lesson.check.your_code')}</span>
          <pre className="answer-code">{a.code}</pre>
          {a.run && (
            <div className="code-output" data-ok={String(a.run.ok)}>
              <span className="field-label">
                {a.run.tests
                  ? t('lesson.code.tests')
                  : a.run.ok
                    ? t('lesson.code.output')
                    : t('lesson.code.error')}
              </span>
              {(a.run.output.trim() || !a.run.tests) && (
                <pre>{a.run.output.replace(/\n+$/, '') || t('lesson.code.nothing_printed')}</pre>
              )}
              {a.run.tests && <TestList tests={a.run.tests} />}
            </div>
          )}
        </div>
      ) : (
        (answerText || a.latex) && (
          <div className="answer-line">
            <span className="field-label">{t('lesson.check.your_answer')}</span>
            <MarkdownMath
              markdown={check.kind === 'math' && a.latex ? `$${a.latex}$` : answerText}
              inline
            />
          </div>
        )
      )}

      {a.confidence !== undefined && (
        <div className="confidence-shown">
          <span className="confidence-track" aria-hidden="true">
            <span style={{ width: `${a.confidence}%` }} />
          </span>
          <span className="confidence-value">{a.confidence}%</span>
          <span className="visually-hidden"> {t('lesson.confidence.sure')}</span>
        </div>
      )}
      {a.photoPaths?.length ? <PhotoStrip photos={a.photoPaths} /> : null}
      {a.thinking && (
        <p className="answer-thinking">
          <span className="field-label">{t('lesson.check.your_thinking')}</span> {a.thinking}
        </p>
      )}
      {check.regrade && (
        <p className="check-regrade" role="note">
          {t('lesson.check.regraded', { reason: check.regrade.reason })}
        </p>
      )}
      {/* A re-marked choice's explanation was written for the wrong key, so it no longer shows. */}
      {check.explanation &&
        check.verdict &&
        check.verdict !== 'judge' &&
        !(check.regrade && check.kind === 'choice') && (
          <div className="explanation">
            <MarkdownMath markdown={check.explanation} />
          </div>
        )}
    </div>
  )
}
