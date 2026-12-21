import { useClock, useStudyScreen } from '../study/clock'
import { SummarySheet } from './SummarySheet'
import { displayTitle } from '../../../core/lesson/lesson-name'
import { contextPercent } from '../../../core/usage/usage'
import { TagChips } from '../subjects/TagChips'
import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX
} from 'react'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { MAX_PHOTOS } from './photos'
import { useLearnerLabel } from '../app/language'
import type { Check, Demo, Message } from '../../../core/types'
import type { GraphRun, Proposition } from '../../../core/graph/types'
import { lessonSteps, type LessonStep } from '../../../core/lesson/steps'
import { TeacherText } from './TeacherText'
import { ReplyFlag } from './ReplyFlag'
import { CheckCard } from './CheckCard'
import { Composer } from './Composer'
import { SelectionAsk, type Passage } from './SelectionAsk'
import { SideThread } from './SideThread'
import { DemoCard } from './DemoCard'
import { stepsWithVisual } from './planGraph'
import { useReadyVisual } from './useReadyVisual'
import { PageCards } from './PageCards'
import { SourceStrip } from './SourceStrip'
import { PlanReady, ProbeSummaryCard } from './PhaseBlocks'
import { DoneCard } from './DoneCard'
import { ProjectPanel } from './ProjectPanel'
import { isProjectLanguage } from '../../../core/project/project'
import { SittingPause } from '../study/SittingPause'
import { LessonTopBar } from './LessonTopBar'
import { useLessonSize } from './useLessonSize'
import { AttachPopover } from '../components/AttachPopover'
import { LessonOptionsPicker } from '../components/LessonOptionsPicker'
import { usePersonas } from '../components/usePersonas'
import { parseLessonOptions } from '../../../core/lesson/lesson-options'
import { isProjectRole, lessonStyle } from '../../../core/personas/persona'
import { ContinueLesson } from './ContinueLesson'
import { TurnStatus } from './TurnStatus'
import { useSession } from './useSession'
import { ModelNote } from './ModelNote'
import { isModel } from '../../../core/lesson/lesson-options'
import { useStickToBottom } from './useStickToBottom'
import { useShortcut } from '../keyboard/useShortcut'
import { notePour } from '../home/pour'
import { lessonLanguage } from '../../../core/code/languages'

/** One list for every render before the lesson has loaded. */
const NO_DEMOS: readonly Demo[] = []
const NO_FLAGS: ReadonlySet<string> = new Set()

/**
 * A lesson, one step at a time (final-version design §6): a progress bar with the plan, finished
 * steps folded into tick lines, the current step with its checks, and the message box. When a turn
 * moves on after he answered, the step he was reading stays until he presses "Next step".
 */
export function LessonView({
  sessionId,
  colour = null,
  onOpenGraph,
  checkPhotos,
  onCheckPhotosTaken,
  onOpenAiSettings
}: {
  sessionId: string
  /** The lesson's subject colour, for its progress bar. */
  colour?: string | null
  /** Photos from the inbox to attach to the check this lesson is waiting on. */
  checkPhotos?: string[]
  onCheckPhotosTaken?: () => void
  /** Opens his graph showing this lesson's ideas. */
  onOpenGraph?: (sessionId: string) => void
  /** Opens Settings › AI model, offered when the AI's usage limit has run out. */
  onOpenAiSettings?: () => void
}): JSX.Element {
  useStudyScreen(sessionId)
  // His sitting time is up: the tutor stops at the end of a step and suggests a break. Nothing
  // new waits behind "Next step" then, so the button asks the tutor to go on (fix round 3).
  const { sitting } = useClock()
  // Study time switched off: no sitting screen, no time up (Settings › General).
  const { time } = useContext(FirstRunContext)
  const { t } = useTranslation()
  const learnerLabel = useLearnerLabel()
  const {
    view,
    error,
    answer,
    retry,
    send,
    jump,
    plan,
    answerTip,
    stop,
    queued,
    askSide,
    attachFiles,
    attachPaths,
    detachFile,
    setOptions
  } = useSession(sessionId)
  const { list: personas } = usePersonas()
  const [size] = useLessonSize()
  // A side question being written (not sent yet), and side threads he has closed for now.
  const [draft, setDraft] = useState<Passage | null>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [sheetOpen, setSheetOpen] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const clipRef = useRef<HTMLButtonElement>(null)
  // Inbox photos picked from the paperclip, for the open check.
  const [pickedPhotos, setPickedPhotos] = useState<string[] | null>(null)
  // Photos picked with no question open: they go with his next message (fix round 3).
  const [messagePhotos, setMessagePhotos] = useState<string[]>([])
  // Earlier steps he has unfolded.
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set())
  const closeAttach = useCallback(() => setAttaching(false), [])
  // The language this lesson teaches (its plan's, else its goal's words): every code box opens
  // in it, and its tools start installing now if they are missing and can be (2026-12-15).
  const codeLanguage = view ? lessonLanguage(view.session) : null
  // A code project (its plan names a runnable language) has a panel, closed until he opens it.
  const codeProject = !!view?.project?.isProject && isProjectLanguage(view.session.codeLanguage)
  const [panelOpen, setPanelOpen] = useState(false)
  useEffect(() => {
    if (!codeLanguage) return
    void Promise.resolve(window.lc.invoke('code:prepare', { language: codeLanguage })).catch(
      () => undefined
    )
  }, [codeLanguage])

  // Steps given to replies without a check: kept, so a reply being written never moves when the
  // plan changes under it.
  const [pinned, setPinned] = useState<ReadonlyMap<number, string>>(new Map())
  const grouped = view
    ? lessonSteps({
        messages: view.messages,
        checks: view.checks,
        plan: view.session.plan,
        phase: view.session.phase,
        pinned
      })
    : { steps: [] as LessonStep[], latest: null }
  const { steps, latest } = grouped
  if (view) {
    const checked = new Set(view.checks.map((c) => c.messageSeq))
    const fresh: Array<[number, string]> = []
    for (const st of steps)
      for (const seq of st.seqs)
        if (!checked.has(seq) && !pinned.has(seq) && st.key !== 'end') {
          const m = view.messages.find((x) => x.seq === seq)
          if (m?.role === 'teacher' && m.markdown.trim()) fresh.push([seq, st.key])
        }
    if (fresh.length) setPinned(new Map([...pinned, ...fresh]))
  }

  // The step on screen. It follows the newest step, except that a step whose check he answered
  // waits for "Next step" when the lesson moves on, so nothing jumps in under him.
  const [shown, setShown] = useState<string | null>(latest)
  const [seenLatest, setSeenLatest] = useState<string | null>(latest)
  if (latest !== seenLatest) {
    setSeenLatest(latest)
    const old = steps.find((s) => s.key === shown)
    const answered =
      !!old && !!view?.checks.some((c) => old.seqs.includes(c.messageSeq) && c.answer)
    const hold =
      shown !== null && shown !== 'start' && latest !== 'end' && answered && shown !== latest
    if (!hold) setShown(latest)
  }

  // Visuals fit their content, so they change height once they have loaded.
  const [visualSizes, setVisualSizes] = useState(0)
  const { ready, onInView, settle } = useReadyVisual(view?.demos ?? NO_DEMOS)

  const last = view?.messages.at(-1)
  const anchorRef = useStickToBottom(
    `${view?.messages.length}:${last?.markdown.length}:${view?.checks.length}:${view?.turn.status}:${visualSizes}`
  )
  // The lesson finished while it was open: the start screen pours it into today's pile.
  const phase = view?.session.phase
  const phaseWas = useRef<{ id: string; phase: typeof phase } | null>(null)
  useEffect(() => {
    const was = phaseWas.current
    if (phase === 'done' && was?.id === sessionId && was.phase && was.phase !== 'done') notePour()
    phaseWas.current = { id: sessionId, phase }
  }, [phase, sessionId])
  // The replies he has marked as wrong (mistake log 2026-12-14).
  const [marks, setMarks] = useState<{ sessionId: string; ids: ReadonlySet<string> } | null>(null)
  const flagged: ReadonlySet<string> = marks?.sessionId === sessionId ? marks.ids : NO_FLAGS
  useEffect(() => {
    let live = true
    void window.lc.invoke('slips:flagged', { sessionId }).then(
      (ids) => live && Array.isArray(ids) && setMarks({ sessionId, ids: new Set(ids) }),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [sessionId])
  // "Next step" brings the top of the new step into view, not its end.
  const stepRef = useRef<HTMLDivElement>(null)
  const [revealed, setRevealed] = useState(0)
  useEffect(() => {
    if (revealed) stepRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [revealed])
  const moveOn = (): void => {
    setShown(latest)
    setRevealed((n) => n + 1)
  }

  /** Opens the step a finished visual is in, then goes to its card. */
  const showVisual = (d: Demo): void => {
    const step = steps.find((s) => d.shownSeq !== null && s.seqs.includes(d.shownSeq))
    flushSync(() => {
      settle(d.id)
      if (!step || step.key === shown) return
      if (step.key === latest) setShown(latest)
      else setUnfolded((u) => new Set(u).add(step.key))
    })
    const card = document.querySelector<HTMLElement>(`[data-visual="${d.id}"]`)
    card?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    card?.focus({ preventScroll: true })
  }

  useShortcut('focus-message', () =>
    document.querySelector<HTMLTextAreaElement>('.composer-input')?.focus()
  )

  const openFile = (fileId: number): void =>
    void window.lc.invoke('library:open-file', { fileId }).catch(() => undefined)

  if (!view) return <div className="loading muted">{t('lesson.view.opening')}</div>
  const { session, messages, checks, turn } = view
  // Right answers in the step he is on: each drops more sand into the learning curve.
  const nowId = session.plan?.find((p) => p.status === 'current')?.id
  const rights = nowId
    ? checks.filter((c) => c.nodeId === nowId && c.verdict === 'correct').length
    : 0
  const running = turn.status === 'running'
  const goalSeq = messages.find((m) => m.role === 'learner')?.seq
  const bySeq = new Map(messages.map((m) => [m.seq, m]))
  const checksBySeq = new Map<number, Check[]>()
  for (const c of checks)
    checksBySeq.set(c.messageSeq, [...(checksBySeq.get(c.messageSeq) ?? []), c])
  const openCheck = [...checks].reverse().find((c) => !c.answer) ?? null

  // Once Claude's new reply has started to appear, the reply itself shows progress, so the
  // "Thinking…" line steps aside instead of sitting below moving text. The same test says which
  // message is being written now (its words fade in from the first): a message that already holds
  // a check is finished, though the turn may still be thinking about his answer.
  const replyStreaming =
    running &&
    last?.role === 'teacher' &&
    last.markdown.trim() !== '' &&
    !(checksBySeq.get(last.seq)?.length ?? 0)

  // The lesson's own persona was deleted or broken: it is taught in his default, and says so.
  const lostPersona = ((): string | null => {
    // Only a lesson has a voice; practice's marker and pace are built in and never lost.
    const voice = lessonStyle(session.persona).voice
    if (!voice || !personas) return null
    const usable = personas.entries.filter((e) => !e.problem)
    if (usable.some((e) => e.id === voice)) return null
    const name = personas.entries.find((e) => e.id === voice)?.name ?? voice.replace(/^file:/, '')
    const fallbackId = lessonStyle(personas.defaultId).voice
    const fallback = usable.find((e) => e.id === fallbackId)?.name ?? t('personas.guided.name')
    return t('lesson.view.persona_lost', { name, fallback })
  })()

  const shownIndex = Math.max(
    0,
    steps.findIndex((s) => s.key === shown)
  )
  const shownStep: LessonStep | undefined = steps[shownIndex]
  const earlier = steps.slice(0, shownIndex)
  const waiting = shown !== latest && latest !== null
  // Steps after the one on screen (after going back to an earlier step), except the new one
  // waiting behind "Next step".
  const later = steps.slice(shownIndex + 1).filter((st) => !(waiting && st.key === latest))

  const flagReply = (id: string, on: boolean): void => {
    const next = new Set(flagged)
    if (on) next.add(id)
    else next.delete(id)
    setMarks({ sessionId, ids: next })
  }

  const renderMessage = (m: Message): JSX.Element | null => {
    if (m.role === 'learner') {
      // His goal is the title and his answers live on the check cards; free messages show here.
      if (m.seq === goalSeq) return null
      return (
        <section key={m.id} className="lesson-block learner-message" style={learnerLabel}>
          <p>{m.markdown}</p>
        </section>
      )
    }
    const blockChecks = checksBySeq.get(m.seq) ?? []
    const visuals = view.demos.filter((d) => d.shownSeq === m.seq)
    // A project's "done" card sits under the message it was proposed in (v0.3.0).
    const card = view.project?.doneCard?.seq === m.seq ? view.project.doneCard : null
    // Nothing to show yet. A visual asked for before any words waits for them, unless none come.
    const wordless = !m.markdown.trim() && blockChecks.length === 0 && !card
    if (wordless && (visuals.length === 0 || (running && m.seq === last?.seq))) return null
    return (
      <section
        key={m.id}
        className={m.role === 'note' ? 'lesson-block recap' : 'lesson-block'}
        data-role={m.role}
        data-seq={m.seq}
      >
        {m.role === 'note' && <h2 className="recap-title">{t('lesson.view.recap_title')}</h2>}
        {m.markdown.trim() && (
          <TeacherText markdown={m.markdown} live={replyStreaming && m.seq === last?.seq} />
        )}
        {m.role === 'teacher' && m.markdown.trim() && !(running && m.seq === last?.seq) && (
          <ReplyFlag
            messageId={m.id}
            flagged={flagged.has(m.id)}
            onChange={(on) => flagReply(m.id, on)}
          />
        )}
        <PageCards
          refs={view.pageRefs.filter((r) => r.messageSeq === m.seq)}
          onOpenFile={openFile}
        />
        {visuals.map((d) => (
          <DemoCard
            key={d.id}
            demo={d}
            onResize={() => setVisualSizes((n) => n + 1)}
            onInView={onInView}
          />
        ))}
        {card && <DoneCard card={card} />}
        {view.sideThreads
          .filter((th) => th.anchorSeq === m.seq && !closed.has(th.id))
          .map((th) => (
            <SideThread
              key={th.id}
              quote={th.quote}
              thread={th}
              onAsk={(question) =>
                askSide({ threadId: th.id, anchorSeq: th.anchorSeq, quote: th.quote, question })
              }
              onClose={() => setClosed((c) => new Set(c).add(th.id))}
            />
          ))}
        {draft?.anchorSeq === m.seq && (
          <SideThread
            quote={draft.quote}
            onAsk={(question) => {
              askSide({ ...draft, question })
              setDraft(null)
            }}
            onClose={() => setDraft(null)}
          />
        )}
        {blockChecks.map((c) => (
          <CheckCard
            key={c.id}
            check={c}
            initialPhotos={c.id === openCheck?.id ? (pickedPhotos ?? checkPhotos) : checkPhotos}
            onPhotosTaken={() => {
              setPickedPhotos(null)
              onCheckPhotosTaken?.()
            }}
            disabled={running}
            socratic={session.persona === 'socratic'}
            codeLanguage={codeLanguage}
            projectId={codeProject ? sessionId : undefined}
            onSubmit={(a) => answer(c.id, a)}
          />
        ))}
      </section>
    )
  }

  const stepBody = (step: LessonStep): JSX.Element[] => {
    const out = step.seqs
      .map((seq) => bySeq.get(seq))
      .filter((m): m is Message => !!m)
      .map(renderMessage)
      .filter((e): e is JSX.Element => e !== null)
    if (step.key === 'start' && session.probe && session.phase !== 'probing')
      out.push(<ProbeSummaryCard key="probe" probe={session.probe} />)
    return out
  }

  const stepLine = (st: LessonStep): JSX.Element => (
    <div key={st.key} className="past-step">
      <button
        className="past-step-line"
        aria-expanded={unfolded.has(st.key)}
        onClick={() =>
          setUnfolded((u) => {
            const next = new Set(u)
            if (next.has(st.key)) next.delete(st.key)
            else next.add(st.key)
            return next
          })
        }
      >
        <span
          className="past-tick"
          data-done={st.status === 'done' || undefined}
          aria-hidden="true"
        >
          {st.status === 'done' ? '✓' : '·'}
        </span>
        {tickLabel(st)}
      </button>
      {unfolded.has(st.key) && <div className="past-step-body">{stepBody(st)}</div>}
    </div>
  )

  const tickLabel = (s: LessonStep): string =>
    s.key === 'start'
      ? t('lesson.view.finding_out')
      : s.index !== null
        ? `${s.index}. ${s.title}`
        : s.title

  return (
    <div
      className="lesson lesson-steps lesson-focus"
      data-size={size}
      // The subject colour for everything in the lesson: the progress bar and plots (design §9).
      style={colour ? ({ '--subject': colour } as CSSProperties) : undefined}
    >
      <div className="lesson-main">
        <header className="lesson-header">
          <LessonTopBar
            title={displayTitle(session)}
            plan={session.plan}
            visuals={stepsWithVisual(view.demos)}
            phase={session.phase}
            colour={colour}
            rights={rights}
            busy={running}
            onJump={jump}
            onShowStep={(id) => {
              // The step he is on is the newest page; an earlier one opens as it was.
              if (steps.some((st) => st.key === id)) setShown(id)
              else if (latest) setShown(latest)
            }}
            doneCard={
              view.project?.doneCard ? <DoneCard card={view.project.doneCard} pinned /> : undefined
            }
            {...(codeProject
              ? { onProject: () => setPanelOpen((o) => !o), projectOpen: panelOpen }
              : {})}
            memory={contextPercent(session.contextTokens, session.contextWindow)}
            onSummary={() => setSheetOpen(true)}
            tags={<TagChips sessionId={session.id} />}
            context={
              <SourceStrip
                sources={view.sources}
                onAdd={attachFiles}
                onRemove={detachFile}
                onOpen={openFile}
                onAddToGraph={async (fileId) => {
                  const { run, skippedPages, already } = await window.lc.invoke('graph:add-file', {
                    fileId
                  })
                  if (already) return t('lesson.view.already_in_graph')
                  if (run.status === 'failed') return run.error ?? t('lesson.view.adding_failed')
                  const added = t('lesson.view.ideas_added', { count: run.added })
                  return skippedPages
                    ? `${added} ${t('lesson.view.pages_no_text', { count: skippedPages })}`
                    : added
                }}
              />
            }
          />
          {sheetOpen && <SummarySheet sessionId={session.id} onClose={() => setSheetOpen(false)} />}
          {codeProject && panelOpen && codeLanguage && (
            <ProjectPanel
              sessionId={sessionId}
              language={codeLanguage}
              onClose={() => setPanelOpen(false)}
            />
          )}
        </header>

        <div className="lesson-column">
          {earlier.length > 0 && <div className="past-steps">{earlier.map(stepLine)}</div>}

          {shownStep && (
            <div className="lesson-step" key={shownStep.key} ref={stepRef}>
              {shownStep.key !== 'start' && shownStep.key !== 'end' && (
                <h2 className="step-title">{shownStep.title}</h2>
              )}
              {stepBody(shownStep)}
            </div>
          )}

          {waiting && (
            <div className="next-step">
              <button className="btn btn-primary" onClick={moveOn}>
                {t('lesson.view.next_step')}
              </button>
            </div>
          )}
          {!waiting &&
            time &&
            sitting?.over &&
            session.kind === 'lesson' &&
            session.phase === 'teaching' &&
            !running &&
            !openCheck &&
            turn.status === 'idle' && (
              <div className="next-step">
                <button
                  className="btn btn-primary"
                  onClick={() => send(t('lesson.view.go_on_message'))}
                >
                  {t('lesson.view.next_step')}
                </button>
              </div>
            )}
          {later.length > 0 && <div className="past-steps">{later.map(stepLine)}</div>}

          {session.kind === 'lesson' &&
            session.phase === 'planning' &&
            !session.plan &&
            turn.status === 'idle' &&
            (time ? (
              <SittingPause need={session.probe?.minutes} disabled={running} onGo={plan} />
            ) : (
              <PlanNow sessionId={sessionId} disabled={running} onGo={plan} />
            ))}
          {session.phase === 'planning' && session.plan && turn.status === 'idle' && (
            <PlanReady
              disabled={running}
              tip={
                session.styleTip
                  ? {
                      name:
                        personas?.entries.find((p) => p.id === session.styleTip!.voice)?.name ??
                        session.styleTip.voice,
                      reason: session.styleTip.reason
                    }
                  : null
              }
              onTip={(choice) => answerTip(choice, t('lesson.view.start_message'))}
              onStart={() => send(t('lesson.view.start_message'))}
              onOpenPlan={() => document.querySelector<HTMLButtonElement>('.lesson-tree')?.click()}
            />
          )}
          {session.phase === 'done' && view.graphRun && (
            <GraphNote
              run={view.graphRun}
              sessionId={sessionId}
              onOpen={() => onOpenGraph?.(sessionId)}
            />
          )}
          {error && <div className="error-text">{error}</div>}
          {lostPersona && <p className="muted small persona-lost">{lostPersona}</p>}
          {!replyStreaming && !waiting && (
            <TurnStatus
              turn={turn}
              onRetry={retry}
              onSwitchAi={onOpenAiSettings}
              firstTurn={!checks.some((c) => c.answer)}
            />
          )}
          <div ref={anchorRef} />
        </div>
        <SelectionAsk onAsk={setDraft} />
        {/* Once its ideas are in the graph (or the graph is off), a lesson can go on: the choices
            take the message box's place at the bottom of the window. */}
        {session.phase === 'done' &&
          session.kind === 'lesson' &&
          view.graphRun?.status !== 'running' &&
          !running && <ContinueLesson sessionId={sessionId} />}
        {/* A project asks more of the tutor: a quiet note when the model in use is a weak fit. */}
        {session.phase !== 'done' && view.project?.isProject && (
          <ModelNote
            sessionId={sessionId}
            model={isModel(session.model) ? session.model : 'sonnet'}
          />
        )}
        {session.phase !== 'done' && (
          <Composer
            running={running}
            queued={queued.length}
            photos={messagePhotos.length}
            onClearPhotos={() => setMessagePhotos([])}
            onSend={(text) => {
              if (waiting) setShown(latest)
              // While the tutor answers, words are queued and the photos wait for the next send.
              if (running || !messagePhotos.length) return send(text)
              send(text, messagePhotos)
              setMessagePhotos([])
            }}
            onStop={stop}
            placeholder={t('lesson.view.ask_placeholder')}
            notice={
              ready && (
                <button type="button" className="btn" onClick={() => showVisual(ready)}>
                  {t('lesson.demo.ready')}
                </button>
              )
            }
            attach={
              <div className="composer-attach">
                <button
                  ref={clipRef}
                  className="icon-button"
                  aria-label={t('lesson.view.attach')}
                  aria-haspopup="menu"
                  aria-expanded={attaching}
                  onClick={() => setAttaching((a) => !a)}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                    <path
                      d="M12.5 7.5 8 12a2.1 2.1 0 0 1-3-3l5.2-5.2a3.2 3.2 0 0 1 4.5 4.5L9.5 13.5a4.4 4.4 0 0 1-6.2-6.2L8 2.6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <AttachPopover
                  anchor={clipRef}
                  open={attaching}
                  prefer="above"
                  onClose={closeAttach}
                  onPickFiles={attachPaths}
                  photos={{
                    // A question asking for working takes them; otherwise his next message does.
                    onPick: (uploads) => {
                      if (
                        openCheck &&
                        (openCheck.kind === 'math' || openCheck.kind === 'explain')
                      ) {
                        setPickedPhotos(uploads)
                        setShown(latest)
                      } else setMessagePhotos((was) => [...was, ...uploads].slice(0, MAX_PHOTOS))
                    }
                  }}
                />
              </div>
            }
            more={
              <>
                <LessonOptionsPicker
                  value={parseLessonOptions({
                    model: session.model,
                    effort: session.effort,
                    persona: session.persona ?? undefined
                  })}
                  onChange={setOptions}
                  personas={personas}
                  mode={
                    session.kind === 'practice'
                      ? 'practice'
                      : session.isProject && isProjectRole(session.persona)
                        ? 'project'
                        : 'lesson'
                  }
                  placement="above"
                />
              </>
            }
          />
        )}
      </div>
    </div>
  )
}

/**
 * What a finished lesson added to his graph, named idea by idea, or that it is being added. One
 * note for the whole lesson: the graph keeps no record of which finished part an idea came from.
 */
/** Lessons already sent on to their plan by `PlanNow`, so each is asked once. */
const planAsked = new Set<string>()

/**
 * With study time off there is no sitting screen: a lesson that stopped after the probe (just now,
 * or before the switch was turned off) goes straight on to its plan. The button stays in case
 * that ask did not get through.
 */
function PlanNow(props: { sessionId: string; disabled: boolean; onGo: () => void }): JSX.Element {
  const { t } = useTranslation()
  const { sessionId, disabled, onGo } = props
  useEffect(() => {
    if (disabled || planAsked.has(sessionId)) return
    planAsked.add(sessionId)
    onGo()
  }, [sessionId, disabled, onGo])
  return (
    <div className="next-step">
      <button className="btn btn-primary" disabled={disabled} onClick={onGo}>
        {t('lesson.sitting_pause.go')}
      </button>
    </div>
  )
}

function GraphNote({
  run,
  sessionId,
  onOpen
}: {
  run: GraphRun
  sessionId: string
  onOpen: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const ideas = useLessonIdeas(sessionId, run)
  if (run.status === 'running')
    return <p className="graph-note muted">{t('lesson.graph_note.adding')}</p>
  if (run.status === 'failed')
    return (
      <p className="graph-note">
        {run.error ?? t('lesson.graph_note.failed')}{' '}
        <button
          className="link-button"
          onClick={() =>
            void window.lc
              .invoke('graph:retry', { kind: 'session', sourceId: run.sourceId })
              .catch(() => undefined)
          }
        >
          {t('lesson.turn.retry')}
        </button>
      </p>
    )
  const n = run.added + run.reused
  if (!n) return <p className="graph-note muted">{t('lesson.graph_note.none')}</p>
  return (
    <section className="graph-note lesson-ideas">
      <p className="lesson-ideas-line">
        <span>
          {run.reused
            ? t('lesson.graph_note.added_linked', {
                count: run.added,
                linked: t('lesson.graph_note.linked', { count: run.reused })
              })
            : t('lesson.graph_note.added', { count: run.added })}
        </span>{' '}
        <button className="link-button" onClick={onOpen}>
          {t('lesson.graph_note.see_them')}
        </button>
      </p>
      {ideas.length > 0 && (
        <ul className="lesson-ideas-list" aria-label={t('lesson.graph_note.ideas')}>
          {ideas.map((i) => (
            <li key={i.id}>
              <button type="button" className="lesson-idea" onClick={onOpen}>
                {i.name || i.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Every idea a lesson put in (or linked to) his graph, in the order they were added. */
function useLessonIdeas(sessionId: string, run: GraphRun): Proposition[] {
  const [ideas, setIdeas] = useState<Proposition[]>([])
  const ready = run.status === 'done'
  useEffect(() => {
    if (!ready) return
    let live = true
    void (async () => {
      const all: Proposition[] = []
      for (;;) {
        const page = await window.lc.invoke('graph:list', {
          offset: all.length,
          sourceId: sessionId
        })
        if (!page?.items.length) break
        all.push(...page.items)
        if (all.length >= page.total) break
      }
      if (live) setIdeas(all)
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [sessionId, ready, run.ranAt])
  return ideas
}
