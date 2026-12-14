/**
 * Runs lessons one turn at a time. Every check ends the teacher's turn and everything is saved, so
 * a lesson survives quitting the app. A failed turn is rolled back completely (its half-written text,
 * its checks, any phase or plan change), so Retry re-runs exactly the same turn with nothing duplicated.
 */
import type { Sitting } from '../../core/study/sitting'
import { withPersona, type Persona, type PersonaUse } from '../../core/personas/persona'
import { shouldCompact } from '../../core/engine/compaction'
import type { Checkpoint, SessionsRepo, TurnInput } from '../db/sessions-repo'
import { BackendError, failureText, type ModelBackend, type TurnImage } from './model-backend'
import { buildSystemPrompt } from './build-system-prompt'
import { visualSkill } from './visual-skills'
import { validateToolCall, type ValidatedCall } from '../../core/engine/validate-tools'
import { replyExcerpt } from '../../core/slips/slips'
import type { NewSlip } from '../db/slips-repo'
import { nextPhase, startsTeaching } from '../../core/engine/phase'
import { formatAnswerTurn, turnHeader, visualWaiting } from '../../core/engine/turn-input'
import { topicMenu } from '../../core/subjects/topic-menu'
import type { SubjectsRepo } from '../db/subjects-repo'
import { buildReplay } from '../../core/engine/replay'
import { MessageQueue, formatJumpTurn, formatMessageTurn } from '../../core/engine/message-queue'
import { openSteps } from '../../core/lesson/plan-shape'
import { formatSideNotes } from '../../core/engine/side-notes'
import { buildHistoryDigest } from '../../core/engine/history'
import { checkMathAnswer } from '../../core/math/check-answer'
import { endText, type PracticeTools } from './practice-tools'
import type { Problem } from '../../core/practice/types'
import { PRACTICE_TOOLS, SETUP_TOOLS, type MakeDemoArgs } from '../../core/engine/tool-schemas'
import type { SetupTools } from '../setup/setup-tools'
import type {
  Answer,
  Check,
  Demo,
  Message,
  PageRef,
  PlanNode,
  Session,
  Verdict
} from '../../core/types'
import type { TurnUpdate } from '../../shared/ipc'
import { codeAnswerLines } from '../../core/code/languages'
import { displayTitle } from '../../core/lesson/lesson-name'
import { tMain } from '../language/i18n'
import extendPrompt from './prompts/extend.md?raw'
import { type LookupBudget } from './tools/budget'
import { formatIdeas, graphAnswerer, type GraphLookup } from './tools/graph'
import { LIBRARY_TOOLS, libraryAnswerer, type LibraryLookup } from './tools/library'
import { questionsAnswerer, type QuestionLookup } from './tools/papers'

/** Whether a new plan asks again for a visual its step already has, so it needn't be made twice. */
const sameVisual = (d: Demo, v: MakeDemoArgs): boolean =>
  d.status !== 'error' &&
  d.title === v.title &&
  d.brief === v.brief &&
  JSON.stringify(d.facts) === JSON.stringify(v.facts)

export interface TurnRunnerDeps {
  repo: SessionsRepo
  /** The sitting he is in, for the turn header (run 3); null before he has studied. */
  sitting?: () => Pick<Sitting, 'minutes' | 'usedSeconds' | 'over'> | null
  backend: ModelBackend
  emit: (u: TurnUpdate) => void
  systemPrompt?: string
  /** His learner summary (first-run setup design 2026-12-04); lessons and practice end their prompt with it. */
  learner?: () => string | null
  /** Reads a stored photo for Claude (Task 9). */
  loadImage?: (path: string) => TurnImage
  /** Called when a lesson ends (the knowledge graph extracts it in the background). */
  onLessonDone?: (sessionId: string) => void
  /** Runs practice sessions (absent: practice sessions can't be started). */
  practice?: PracticeTools
  /** Runs the first-run setup conversation (absent: setup sessions can't be started). */
  setup?: SetupTools
  /**
   * The tutor personas (tutor personas design 2026-12-03): each turn of a lesson or practice is
   * taught in the session's persona, read fresh, or his default: a lesson's voice and shape,
   * practice's marker and pace. Absent: no persona is added.
   */
  personas?: {
    resolve(id: string | null, use?: PersonaUse): { persona: Persona; shape?: Persona }
  }
  /** His knowledge graph: ideas from earlier lessons and files, with where each came from. */
  graph?: GraphLookup
  /**
   * Writes compact notes on a long lesson (study tools design §4); the runner then continues it
   * from the notes in a fresh conversation. Absent: lessons are never compacted.
   */
  compact?: (sessionId: string, signal: AbortSignal) => Promise<string>
  /** Starts building a demo in the background (called only after its turn has succeeded). */
  startDemo?: (demoId: string) => void
  /** Queues a plan's visuals to be built one after another, in this order. */
  queueDemos?: (demoIds: string[]) => void
  /** His subjects and topics: the teacher suggests topic tags from them in set_plan. */
  subjects?: SubjectsRepo
  /** The mistakes he keeps making in exams, as text (empty when there are none). */
  mistakes?: () => string
  /** Real exam questions from his files for the lesson's subject (null: the lesson has none). */
  questions?: QuestionLookup
  /** His library index (absent until it exists). */
  library?: LibraryLookup
  /** Saves a slip the tutor reports with note_slip (the mistake log); absent: not kept. */
  noteSlip?: (slip: Omit<NewSlip, 'provider'>) => void
}

/** Ideas from the graph shown at the start of a lesson. */
const GRAPH_START_IDEAS = 12

const POSED = 'shown.'

/**
 * Grades what can be graded on the spot: choices, and typed maths answers with one expected answer
 * (in any equivalent form). Explanations, photos of working, and maths it can't decide go to Claude.
 */
export function gradeLocally(check: Check, answer: Answer): Verdict | null {
  if (answer.dontKnow) return check.kind === 'question' ? null : 'incorrect'
  if (check.kind === 'choice')
    return answer.choiceIndex === check.correctIndex ? 'correct' : 'incorrect'
  if (check.kind === 'question') return null
  // With photos of his working, the method matters too, so Claude reads them.
  if (check.kind === 'math' && check.expectedLatex && answer.latex && !answer.photoPaths?.length)
    return checkMathAnswer(answer.latex, check.expectedLatex, { sigFigs: check.sigFigs })
  return 'judge'
}

export class TurnRunner {
  private readonly running = new Set<string>()
  private readonly aborts = new Map<string, AbortController>()
  private readonly queue = new MessageQueue()
  /** Lessons whose last turn moved to a new plan step (where compaction cuts best). */
  private readonly stepped = new Set<string>()
  /** Lessons whose notes failed since their last step change. */
  private readonly compactFailed = new Set<string>()
  /**
   * Setup conversations whose last turn called setup_done, or saved a correction after the card
   * (announced once the turn is saved; a correction is marked so it is never counted as a finish).
   */
  private readonly setupFinished = new Map<string, 'done' | 'correction'>()
  private readonly systemPrompt: string

  constructor(private readonly deps: TurnRunnerDeps) {
    this.systemPrompt = deps.systemPrompt ?? buildSystemPrompt()
  }

  /** The system prompt with the session's persona after it (unchanged while the persona is). */
  private promptFor(base: string, s: Session, use: PersonaUse): string {
    const p = this.deps.personas?.resolve(s.persona ?? null, use)
    const text = p ? withPersona(base, p.persona, use, p.shape) : base
    const learner = this.deps.learner?.()?.trim()
    return learner ? `${text}\n\n---\n\n## The learner\n\n${learner}` : text
  }

  /** The recurring-mistakes brief with a blank line after it, or nothing. */
  private mistakeLines(): string {
    const m = this.deps.mistakes?.() ?? ''
    return m ? `${m}\n\n` : ''
  }

  /** Ids of his topics, which set_plan's suggested tags must come from. */
  private topicIds(): Set<string> {
    return new Set(this.deps.subjects?.allTopics().map((t) => t.id) ?? [])
  }

  /** His topics for set_plan's suggested tags ('' without subjects or topics). */
  private topicMenuText(): string {
    const subjects = this.deps.subjects
    return subjects
      ? topicMenu(subjects.subjects().map((x) => ({ ...x, topics: subjects.topics(x.id) })))
      : ''
  }

  /** The first turn: his goal goes in, and probing begins. */
  async start(sessionId: string): Promise<void> {
    const s = this.session(sessionId)
    if (this.deps.repo.listMessages(sessionId).length > 0)
      throw new Error(tMain('main.engine.turn.already_started'))
    // Setup has no goal: Claude opens the conversation.
    if (s.kind === 'setup') {
      await this.run(sessionId, { text: `${this.setupFor(s).header(s)}\n\nBegin.` })
      return
    }
    this.deps.repo.appendMessage(sessionId, 'learner', s.goal)
    if (s.kind === 'practice') {
      const practice = this.practiceFor(s)
      const mistakes = this.deps.mistakes?.() ?? ''
      const text = `${practice.header(s)}\n\n${mistakes ? `${mistakes}\n\n` : ''}What he wants to practise, in his own words:\n${s.goal}\n\nBegin with a warm-up recall problem.`
      await this.run(sessionId, { text })
      return
    }
    const { repo } = this.deps
    const history = buildHistoryDigest(
      repo.listSessions().map((session) => ({ session, checks: repo.listChecks(session.id) })),
      sessionId
    )
    const met = this.deps.graph?.search(s.goal, GRAPH_START_IDEAS) ?? []
    const ideas = met.length
      ? `Ideas he has met before that may matter here:\n${formatIdeas(met)}\n\n`
      : ''
    const menu = this.topicMenuText()
    const text = `${this.withSources(sessionId, turnHeader(s))}\n\n${history ? `${history}\n\n` : ''}${ideas}The learner's goal, in their own words:\n${s.goal}\n\n${menu ? `${menu}\n\n` : ''}${this.mistakeLines()}Begin.`
    await this.run(sessionId, { text })
  }

  /** Saves and grades his answer to the pending check, then runs the teacher's next turn. */
  async answer(sessionId: string, checkId: string, answer: Answer): Promise<void> {
    const { repo } = this.deps
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const pending = repo.pendingCheck(sessionId)
    if (!pending || pending.id !== checkId) throw new Error(tMain('main.engine.turn.check_gone'))
    if (
      !answer.dontKnow &&
      answer.confidence !== undefined &&
      (answer.confidence < 0 || answer.confidence > 100)
    )
      throw new Error(tMain('main.engine.turn.confidence_range'))

    const verdict = gradeLocally(pending, answer)
    repo.answerCheck(pending.id, answer, verdict)
    repo.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    this.emit(sessionId, 'check', repo.getCheck(pending.id))

    const { header, startTeaching } = this.headerFor(sessionId)
    const text = `${header}\n\n${formatAnswerTurn(pending, answer, verdict)}`
    await this.run(sessionId, { text, photoPaths: answer.photoPaths, startTeaching })
  }

  /**
   * A free message from the message box. While Claude is answering it waits in the queue. Otherwise it
   * answers an open question, or sets a waiting graded check aside, and starts the teacher's next turn.
   */
  async message(sessionId: string, text: string, photoPaths: string[] = []): Promise<void> {
    const { repo } = this.deps
    const t = text.trim()
    if (!t && !photoPaths.length) throw new Error(tMain('main.engine.turn.write_something'))
    // Photos ride with this turn only; a queued message is words alone (fix round 3).
    if (photoPaths.length && this.running.has(sessionId))
      throw new Error(tMain('main.engine.turn.still_answering'))
    if (this.running.has(sessionId)) {
      this.queue.enqueue(sessionId, t)
      this.emit(sessionId, 'queued', this.queue.list(sessionId))
      return
    }
    const pending = repo.pendingCheck(sessionId)
    const photos = photoPaths.length ? photoPaths : undefined
    if (pending?.kind === 'question') {
      await this.answer(sessionId, pending.id, { text: t, photoPaths: photos })
      return
    }
    if (pending) {
      repo.answerCheck(pending.id, { skipped: true }, null)
      this.emit(sessionId, 'check', repo.getCheck(pending.id))
    }
    // His line in the lesson notes the photos he sent with it.
    const note = photos ? tMain('main.engine.turn.photos_sent', { count: photos.length }) : ''
    const line = [t, note].filter(Boolean).join('\n\n')
    this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'learner', line))
    repo.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    const { header, startTeaching } = this.headerFor(sessionId)
    const seen = startTeaching ? 'He has seen the plan. His reply to it:\n\n' : ''
    await this.run(sessionId, {
      text: `${header}\n\n${seen}${formatMessageTurn(t, pending, photos?.length ?? 0)}`,
      photoPaths: photos,
      startTeaching
    })
  }

  /**
   * He picked a step on the lesson map (run 2 of the new build). Only a step that is open: still
   * to do, with everything it builds on done. A question that waits is set aside, the choice is
   * kept in the lesson as his own line, and the teacher's next turn starts on that step.
   */
  async jump(sessionId: string, nodeId: string): Promise<void> {
    const { repo } = this.deps
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const s = this.session(sessionId)
    const node = s.plan?.find((n) => n.id === nodeId)
    if (s.kind !== 'lesson' || s.phase !== 'teaching' || !node || !openSteps(s.plan!).has(nodeId))
      throw new Error(tMain('main.engine.turn.step_closed'))
    const pending = repo.pendingCheck(sessionId)
    if (pending) {
      repo.answerCheck(pending.id, { skipped: true }, null)
      this.emit(sessionId, 'check', repo.getCheck(pending.id))
    }
    const line = tMain('main.engine.turn.jump_line', { title: node.title })
    this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'learner', line))
    repo.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, { text: `${header}\n\n${formatJumpTurn(node, pending)}`, jump: true })
  }

  /**
   * Continues a finished lesson in the direction he chose (fix round 2026-12-13): teaching opens
   * again and the tutor appends steps to the same plan. When it finishes again, lesson_done runs
   * as usual and the graph reads the lesson again, adding only what is new.
   */
  async extend(sessionId: string, direction: string): Promise<void> {
    const { repo } = this.deps
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const s = this.session(sessionId)
    if (s.kind !== 'lesson' || s.phase !== 'done')
      throw new Error(tMain('main.engine.turn.not_finished'))
    repo.setNextDirections(sessionId, [])
    repo.updateSession(sessionId, { phase: 'teaching' })
    this.emit(sessionId, 'phase', this.session(sessionId))
    const line = tMain('main.engine.turn.extend_line', { direction })
    this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'learner', line))
    repo.setTurnState({ sessionId, status: 'idle', pendingCheckId: null })
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, {
      text: `${header}\n\n${extendPrompt.replace('{{direction}}', direction)}`
    })
  }

  /**
   * The header for his next turn. While the plan waits for him, his reply is what starts teaching,
   * so the header already says teaching (the switch itself happens inside the turn, see `attempt`).
   */
  private headerFor(sessionId: string): { header: string; startTeaching: boolean } {
    const s = this.session(sessionId)
    if (s.kind === 'practice')
      return { header: this.practiceFor(s).header(s), startTeaching: false }
    if (s.kind === 'setup') return { header: this.setupFor(s).header(s), startTeaching: false }
    const startTeaching = startsTeaching(s.phase, s.plan !== null)
    return {
      header: this.withSources(
        sessionId,
        turnHeader(
          startTeaching ? { ...s, phase: 'teaching' } : s,
          this.deps.repo.listChecks(sessionId),
          this.plannedVisual(sessionId, s.currentNodeId)?.title,
          this.deps.sitting?.()
        )
      ),
      startTeaching
    }
  }

  /** The visual made for a plan step, while it waits to be shown; null if it couldn't be made. */
  private plannedVisual(sessionId: string, nodeId: string | null): Demo | null {
    const d = this.deps.repo
      .listDemos(sessionId)
      .find((d) => d.nodeId && d.nodeId === nodeId && d.shownSeq === null)
    return d && d.status !== 'error' ? d : null
  }

  /** Names the files he attached to this lesson, so the teacher treats them as the main material. */
  private withSources(sessionId: string, header: string): string {
    const files = this.deps.repo.listSources(sessionId)
    if (!files.length) return header
    const list = files.map((f) => `file ${f.fileId}, ${f.name}`).join('; ')
    return `${header}\nFiles he attached to this lesson (his main material; search_library looks in them first): ${list}.`
  }

  private practiceFor(s: Session): PracticeTools {
    if (s.kind !== 'practice' || !this.deps.practice)
      throw new Error(tMain('main.engine.turn.not_practice'))
    return this.deps.practice
  }

  private setupFor(s: Session): SetupTools {
    if (s.kind !== 'setup' || !this.deps.setup)
      throw new Error(tMain('main.engine.setup.not_setup'))
    return this.deps.setup
  }

  /** The open problem, which must be the one he is answering or asking about. */
  private openProblem(sessionId: string, problemId?: string): Problem {
    const p = this.practiceFor(this.session(sessionId)).context(sessionId).open
    if (!p || (problemId && p.id !== problemId))
      throw new Error(tMain('main.engine.turn.problem_gone'))
    return p
  }

  /**
   * His answer to the open problem: marked on the spot where it can be (multiple choice, maths),
   * then Claude gives the verdict. A turn that ends without one is nudged once, then fails.
   */
  async answerProblem(sessionId: string, problemId: string, answer: Answer): Promise<void> {
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const p = this.openProblem(sessionId, problemId)
    if (p.answer) throw new Error(tMain('main.engine.turn.problem_answered'))
    if (answer.confidence !== undefined && (answer.confidence < 0 || answer.confidence > 100))
      throw new Error(tMain('main.engine.turn.confidence_range'))
    const practice = this.practiceFor(this.session(sessionId))
    const graded = gradeProblem(p, answer)
    this.deps.practice!.repo.answer(p.id, answer)
    practice.emitProblem(p.id)
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, { text: `${header}\n\n${formatProblemAnswer(p, answer, graded)}` })
    await this.nudgeForVerdict(sessionId, p.id)
  }

  private async nudgeForVerdict(sessionId: string, problemId: string): Promise<void> {
    const waiting = (): boolean =>
      this.deps.repo.getTurnState(sessionId).status === 'idle' &&
      !this.deps.practice!.repo.get(problemId)?.endedAt
    if (!waiting()) return
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, {
      text: `${header}\n\nHe has answered the open problem, but it has no verdict yet. Call problem_verdict now.`
    })
    if (!waiting()) return
    this.deps.repo.setTurnState({
      sessionId,
      status: 'error',
      error: tMain('main.engine.turn.not_marked'),
      pendingCheckId: null
    })
    this.emit(sessionId, 'state', this.deps.repo.getTurnState(sessionId))
  }

  /** He asks for a hint on the open problem. */
  async askHint(sessionId: string): Promise<void> {
    const p = this.openProblem(sessionId)
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, {
      text: `${header}\n\nHe asks for a hint on problem ${p.seq}. Give the lowest level that will unblock him.`,
      hintAsked: true
    })
  }

  /** He skips the open problem: it ends without a verdict and is not retested. */
  async skipProblem(sessionId: string): Promise<void> {
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const p = this.openProblem(sessionId)
    this.deps.practice!.repo.endProblem(p.id, 'skipped')
    this.practiceFor(this.session(sessionId)).emitProblem(p.id)
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, {
      text: `${header}\n\nHe skipped problem ${p.seq}; he can now see your model solution. Pose the next problem, or call practice_done if the header says the session is at its finish stage.`
    })
  }

  /** He is ready for the next problem. */
  async nextProblem(sessionId: string): Promise<void> {
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, { text: `${header}\n\nHe is ready for the next problem.` })
  }

  /** He ends the session himself; Claude wraps up, listing retests still owed as for next time. */
  async endPractice(sessionId: string): Promise<void> {
    const s = this.session(sessionId)
    this.practiceFor(s)
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const open = this.deps.practice!.repo.openProblem(sessionId)
    if (open && !open.answer) this.deps.practice!.repo.endProblem(open.id, 'skipped')
    const end = endText()
    this.emit(sessionId, 'message', this.deps.repo.appendMessage(sessionId, 'learner', end))
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, { text: `${header}\n\n${end}` })
  }

  /** Cancels the running turn, if any. It is undone like a failed turn. */
  stop(sessionId: string): void {
    this.aborts.get(sessionId)?.abort()
  }

  isRunning(sessionId: string): boolean {
    return this.running.has(sessionId)
  }

  /**
   * Before a chat is deleted (small fixes 2026-12-03): drops its queued messages, cancels the
   * running turn and waits until that turn has finished undoing itself, so nothing writes to the
   * chat once it is gone. Gives up after `timeoutMs`.
   */
  async stopAndWait(sessionId: string, timeoutMs = 10_000): Promise<void> {
    this.queue.drain(sessionId)
    this.stop(sessionId)
    const until = Date.now() + timeoutMs
    while (this.running.has(sessionId)) {
      if (Date.now() > until) throw new Error(tMain('main.engine.turn.still_stopping'))
      await new Promise((r) => setTimeout(r, 25))
    }
  }

  /** Re-runs the last turn after an error, with exactly the same input. */
  async retry(sessionId: string): Promise<void> {
    const { repo } = this.deps
    if (repo.getTurnState(sessionId).status !== 'error')
      throw new Error(tMain('main.engine.turn.nothing_to_retry'))
    const input = repo.getLastInput(sessionId)
    if (!input) throw new Error(tMain('main.engine.turn.nothing_to_retry'))
    await this.run(sessionId, input)
    // A retried answer turn must still end with a verdict, as the first try would have.
    if (this.session(sessionId).kind === 'practice') {
      const open = this.deps.practice?.repo.openProblem(sessionId)
      if (open?.answer) await this.nudgeForVerdict(sessionId, open.id)
    }
  }

  private session(id: string): Session {
    const s = this.deps.repo.getSession(id)
    if (!s) throw new Error(tMain('main.engine.turn.lesson_not_found'))
    return s
  }

  private emit(sessionId: string, kind: TurnUpdate['kind'], data: unknown): void {
    this.deps.emit({ sessionId, kind, data })
  }

  private async run(sessionId: string, input: TurnInput): Promise<void> {
    const { repo } = this.deps
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    // Side questions asked since the last turn go along with this one (once: Retry re-sends the
    // saved input, which already contains them).
    if (input.sideIds === undefined) {
      const side = repo.undeliveredExchanges(sessionId)
      input = {
        ...input,
        text: side.length ? `${input.text}\n\n${formatSideNotes(side)}` : input.text,
        sideIds: side.map((e) => e.id)
      }
    }
    this.running.add(sessionId)
    const abort = new AbortController()
    this.aborts.set(sessionId, abort)
    repo.setLastInput(sessionId, input)
    repo.setTurnState({ sessionId, status: 'running', pendingCheckId: null })
    this.emit(sessionId, 'state', repo.getTurnState(sessionId))
    try {
      await this.compactIfDue(sessionId, abort.signal)
      const resumeId = this.session(sessionId).sdkSessionId
      // Without a trustworthy Claude session, a lesson already under way continues from our transcript.
      const hasHistory = repo.listMessages(sessionId).some((m) => m.role === 'teacher')
      const replay = (): string => {
        const now = this.session(sessionId)
        const text = buildReplay(
          repo.listMessages(sessionId),
          repo.listChecks(sessionId),
          input.text,
          this.deps.practice?.repo.listProblems(sessionId) ?? [],
          now.notes ? { text: now.notes, upToSeq: now.notesSeq ?? 0, plan: now.plan } : null
        )
        // Before the plan, the teacher still has to suggest topics: the list goes in again.
        const s = this.session(sessionId)
        const menu = s.kind === 'lesson' && !s.plan ? this.topicMenuText() : ''
        return menu ? `${text}\n\n${menu}` : text
      }
      try {
        await this.attempt(
          sessionId,
          resumeId || !hasHistory ? input.text : replay(),
          input,
          resumeId,
          abort.signal
        )
      } catch (e) {
        // Claude's copy of the conversation is gone: continue from our saved transcript instead.
        if (!(e instanceof BackendError && e.code === 'resume-failed' && resumeId)) throw e
        if (abort.signal.aborted) throw e
        await this.attempt(sessionId, replay(), input, null, abort.signal)
      }
    } catch (e) {
      if (abort.signal.aborted) {
        // Queued messages are what he wants instead, so they go out at once (below).
        const queued = this.queue.list(sessionId).length > 0
        repo.setTurnState(
          queued
            ? { sessionId, status: 'idle', pendingCheckId: null }
            : {
                sessionId,
                status: 'error',
                error: tMain('main.engine.turn.stopped'),
                pendingCheckId: null
              }
        )
      } else {
        const { code, text } = failureText(e)
        repo.setTurnState({
          sessionId,
          status: 'error',
          error: text,
          errorCode: code,
          pendingCheckId: null
        })
      }
    } finally {
      this.running.delete(sessionId)
      this.aborts.delete(sessionId)
      this.emit(sessionId, 'state', repo.getTurnState(sessionId))
    }
    if (repo.getTurnState(sessionId).status === 'idle' && input.sideIds?.length)
      repo.markExchangesDelivered(input.sideIds)
    const setupEnd = this.setupFinished.get(sessionId)
    if (setupEnd) {
      this.setupFinished.delete(sessionId)
      this.emit(sessionId, 'setup-done', setupEnd === 'correction' ? { correction: true } : null)
    }
    await this.sendQueued(sessionId)
  }

  /** After a turn that ended normally (or was stopped for them), sends what he typed meanwhile. */
  private async sendQueued(sessionId: string): Promise<void> {
    if (this.deps.repo.getTurnState(sessionId).status !== 'idle') return
    const next = this.queue.drain(sessionId)
    if (!next) return
    this.emit(sessionId, 'queued', [])
    await this.message(sessionId, next)
  }

  /** One call to Claude. On failure everything it wrote is undone, then the error is rethrown. */
  private async attempt(
    sessionId: string,
    text: string,
    input: TurnInput,
    resumeId: string | null,
    signal: AbortSignal
  ): Promise<void> {
    const { repo, backend } = this.deps
    const snapshot = this.session(sessionId)
    const practice = snapshot.kind === 'practice' ? (this.deps.practice ?? null) : null
    const problemBefore = practice?.snapshot(sessionId) ?? null
    const setup = snapshot.kind === 'setup' ? this.setupFor(snapshot) : null
    // Saved to the database so a turn cut off by quitting can be undone on the next launch.
    const checkpoint: Checkpoint = {
      seq: repo.lastSeq(sessionId),
      phase: snapshot.phase,
      probe: snapshot.probe,
      plan: snapshot.plan,
      currentNodeId: snapshot.currentNodeId,
      problem: problemBefore
    }
    repo.setCheckpoint(sessionId, checkpoint)
    if (input.startTeaching && startsTeaching(snapshot.phase, snapshot.plan !== null)) {
      repo.updateSession(sessionId, { phase: 'teaching' })
      // He has seen the plan and its suggested topics and carried on: they stand.
      this.deps.subjects?.confirmTags(sessionId)
      this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'divider', 'teaching'))
      this.emit(sessionId, 'phase', this.session(sessionId))
    }
    let teacher: Message | null = null
    let teacherText = ''
    let posedCheckId: string | null = null
    /** Visuals asked for or shown in this turn: worth building before any that still wait. */
    const demoIds: string[] = []
    /** Planned visuals this turn made pointless; thrown away only once the turn is saved. */
    const dropped = new Set<string>()
    const planned = (): Demo[] =>
      repo.listDemos(sessionId).filter((d) => d.nodeId && !dropped.has(d.id))
    const waiting = (): Demo[] => planned().filter((d) => d.shownSeq === null)
    let lessonEnded = false
    // The first move of a turn in which he picked the step himself (see `jump`).
    let jumped = false
    const budget: LookupBudget = { calls: 0 }
    let posedProblem = false
    let hintsThisTurn = 0
    /** Finishes setup once this turn is saved (set by setup_done; assigned inside a callback). */
    let finishSetup = null as (() => void) | null
    /** A correction was saved after the summary card (set by note_profile; see SetupTools). */
    let refreshSetup = false

    const ensureTeacher = (): Message => {
      if (!teacher) {
        teacher = repo.appendMessage(sessionId, 'teacher', '')
        this.emit(sessionId, 'message', teacher)
      }
      return teacher
    }

    const pose = (c: Omit<Check, 'id' | 'createdAt' | 'sessionId' | 'messageSeq'>): Check => {
      const check = repo.addCheck({ ...c, sessionId, messageSeq: ensureTeacher().seq })
      posedCheckId = check.id
      this.emit(sessionId, 'check', check)
      return check
    }

    /** A card for him under this message, so he sees what the teacher is drawing on. */
    const showPage = (fileId: number, page: number, kind: PageRef['kind']): void => {
      const ref = repo.addPageRef({
        sessionId,
        messageSeq: ensureTeacher().seq,
        fileId,
        page,
        kind
      })
      if (ref) this.emit(sessionId, 'page', ref)
    }
    // The tool families answered from his notes and files (engine/tools/), sharing one budget.
    const answerGraph = graphAnswerer(this.deps.graph, budget)
    const answerQuestions = questionsAnswerer(this.deps.questions, sessionId, budget)
    const answerLibrary = libraryAnswerer({
      library: this.deps.library,
      repo,
      sessionId,
      budget,
      showPage
    })

    const apply = (call: ValidatedCall): string => {
      const s = this.session(sessionId)
      switch (call.name) {
        case 'ask_question':
          pose({
            kind: 'question',
            prompt: call.args.question,
            options: call.args.options,
            ...(call.args.single ? { single: true } : {})
          })
          return `Question ${POSED}`
        case 'ask_check': {
          const a = call.args
          // While teaching, every check belongs to a plan node: the one named, or the one being taught.
          const nodeId =
            s.phase === 'teaching' ? (a.nodeId ?? s.currentNodeId ?? undefined) : undefined
          pose({
            kind: a.kind,
            purpose: a.purpose,
            nodeId,
            prompt: a.prompt,
            options: a.options,
            correctIndex: a.correctIndex,
            expectedLatex: a.expectedLatex,
            sigFigs: a.sigFigs,
            explanation: a.explanation,
            code: a.code
          })
          return `Check ${POSED}`
        }
        case 'probe_done': {
          repo.updateSession(sessionId, { probe: call.args, phase: nextPhase(s.phase, call.name) })
          // The probe card and "planning" divider sit here; text after it starts a new block.
          this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'divider', 'planning'))
          teacher = null
          teacherText = ''
          this.emit(sessionId, 'phase', this.session(sessionId))
          return 'Probe recorded. Now plan the lesson with set_plan.'
        }
        case 'set_plan': {
          const prior = new Map((s.plan ?? []).map((n) => [n.id, n.status]))
          const plan: PlanNode[] = call.args.nodes.map((n) => ({
            id: n.id,
            title: n.title,
            dependsOn: n.dependsOn,
            status: prior.get(n.id) ?? 'todo'
          }))
          const currentNodeId = plan.some((n) => n.id === s.currentNodeId) ? s.currentNodeId : null
          repo.updateSession(sessionId, {
            plan,
            currentNodeId,
            phase: nextPhase(s.phase, call.name)
          })
          // Each step keeps the visual it has, unless it gets a new one or leaves the plan.
          for (const d of waiting()) {
            const step = call.args.nodes.find((n) => n.id === d.nodeId)
            if (!step || (step.visual && !sameVisual(d, step.visual))) dropped.add(d.id)
          }
          for (const n of call.args.nodes) {
            // One still waiting was kept above; one he has seen is only made again if it changed.
            const has = (d: Demo): boolean =>
              d.nodeId === n.id && (d.shownSeq === null || sameVisual(d, n.visual!))
            if (!n.visual || planned().some(has)) continue
            const demo = repo.addDemo({
              sessionId,
              messageSeq: checkpoint.seq + 1, // so undoing this turn takes it away
              nodeId: n.id,
              title: n.visual.title,
              brief: n.visual.brief,
              skill: visualSkill(n.visual.skill).id,
              facts: n.visual.facts
            })
            this.emit(sessionId, 'demo', demo)
          }
          if (call.args.topics?.length) this.deps.subjects?.suggestTags(sessionId, call.args.topics)
          this.emit(sessionId, 'plan', this.session(sessionId))
          if (s.phase === 'planning')
            return 'Plan recorded and shown to him. In one or two sentences, invite him to start or to ask for changes, then end your turn. Do not teach yet.'
          return 'Plan updated.'
        }
        case 'note_slip': {
          // A side note for the app makers: saving it must never stop the lesson.
          try {
            this.deps.noteSlip?.({
              source: 'tutor',
              kind: call.args.kind,
              what: call.args.what,
              fix: call.args.fix ?? null,
              sessionId,
              stepId: s.currentNodeId ?? null,
              model: snapshot.model,
              replyExcerpt: teacherText.trim() ? replyExcerpt(teacherText, 'end') : null,
              messageId: teacher?.id ?? null
            })
          } catch (e) {
            console.error('[slips] could not save', e instanceof Error ? e.message : e)
          }
          return 'Noted. Carry on without mentioning it.'
        }
        case 'name_lesson':
          // The lesson list picks the name up when the turn ends.
          repo.updateSession(sessionId, { shortTitle: call.args.title.trim() }, { touch: false })
          return 'Named. Carry on.'
        case 'set_current_node': {
          // The teacher moves on when a step has landed, so the step left behind is done. When
          // he picked the step himself, the one he left is unfinished and waits its turn again.
          const left = input.jump && !jumped ? 'todo' : 'done'
          jumped = true
          const plan = (s.plan ?? []).map((n): PlanNode => {
            if (n.id === call.args.id) return { ...n, status: 'current' }
            return n.status === 'current' ? { ...n, status: left } : n
          })
          repo.updateSession(sessionId, { plan, currentNodeId: call.args.id })
          // A step boundary: the next turn is a good moment to compact a long lesson.
          this.stepped.add(sessionId)
          // What he reads before the move (the sentence about his answer) belongs to the step he
          // was on; the new step starts a message of its own.
          if (teacherText.trim()) {
            teacher = null
            teacherText = ''
          }
          this.emit(sessionId, 'plan', this.session(sessionId))
          const visual = waiting().find((d) => d.nodeId === call.args.id && d.status !== 'error')
          return visual ? `Current node set. ${visualWaiting(visual.title)}` : 'Current node set.'
        }
        case 'search_library':
        case 'read_pages':
        case 'book_contents':
        case 'view_page':
        case 'search_graph':
        case 'find_questions':
          throw new Error('library tools are answered by answerLibrary')
        case 'pose_problem':
        case 'give_hint':
        case 'problem_verdict':
        case 'practice_done':
          throw new Error('practice tools are answered by the practice handler')
        case 'note_profile':
        case 'setup_done':
          throw new Error('setup tools are answered by the setup conversation')
        case 'save_topics':
          throw new Error('save_topics is answered by the subject drafter')
        case 'make_demo': {
          const demo = repo.addDemo({
            sessionId,
            messageSeq: ensureTeacher().seq,
            title: call.args.title,
            brief: call.args.brief,
            skill: visualSkill(call.args.skill).id,
            facts: call.args.facts
          })
          demoIds.push(demo.id)
          this.emit(sessionId, 'demo', demo)
          return "The visual will be built in the background and shown under your text. Carry on teaching and end with your check as usual; don't describe the visual before it appears."
        }
        case 'show_visual': {
          const demo = waiting().find((d) => d.nodeId === call.args.id)!
          if (demo.status === 'error')
            return "This visual couldn't be made. Carry on without it, and don't mention it."
          repo.showDemo(demo.id, ensureTeacher().seq)
          demoIds.push(demo.id)
          this.emit(sessionId, 'demo', repo.getDemo(demo.id))
          return demo.status === 'done'
            ? `"${demo.title}" is under your text. Invite him to try it in one sentence, don't describe what it looks like, and end with your check as usual.`
            : `"${demo.title}" is still being built and will appear under your text. Carry on teaching, don't describe it, and end with your check as usual.`
        }
        case 'lesson_done': {
          // The rest of the plan's visuals will never be shown, so none is built after this.
          for (const d of waiting()) dropped.add(d.id)
          const plan = (s.plan ?? []).map((n): PlanNode =>
            n.status === 'current' ? { ...n, status: 'done' } : n
          )
          repo.updateSession(sessionId, { plan, phase: 'done' })
          repo.setNextDirections(sessionId, call.args.next ?? [])
          repo.appendMessage(sessionId, 'note', call.args.summary)
          this.emit(sessionId, 'phase', this.session(sessionId))
          lessonEnded = true
          return 'Lesson finished.'
        }
      }
    }

    try {
      const images = (input.photoPaths ?? []).map((p) => {
        if (!this.deps.loadImage) throw new Error(tMain('main.engine.turn.photos_unsupported'))
        return this.deps.loadImage(p)
      })
      const result = await backend.runTurn({
        systemPrompt: setup
          ? setup.systemPrompt
          : practice
            ? this.promptFor(practice.systemPrompt, snapshot, 'practice')
            : this.promptFor(this.systemPrompt, snapshot, 'lesson'),
        job: setup
          ? { kind: 'setup', label: tMain('main.engine.setup.job_setup'), sessionId }
          : {
              kind: 'lesson',
              label: tMain(
                practice ? 'main.engine.turn.job_practice' : 'main.engine.turn.job_lesson',
                // The short lesson name, never the whole first message (fix round 3).
                { title: displayTitle(snapshot) }
              ),
              sessionId
            },
        ...(practice ? { tools: PRACTICE_TOOLS } : setup ? { tools: SETUP_TOOLS } : {}),
        text,
        images,
        resumeId,
        model: snapshot.model,
        effort: snapshot.effort,
        signal,
        onText: (delta) => {
          // Once a check is on screen the turn is over for him: anything Claude adds after it
          // ("the check is waiting…") is narration about the app, so it never reaches the screen.
          if (posedCheckId || posedProblem) return
          const t = ensureTeacher()
          teacherText += delta
          repo.updateMessage(t.id, teacherText)
          this.emit(sessionId, 'text-delta', { messageId: t.id, markdown: teacherText })
        },
        onToolCall: async (name, args) => {
          const s = this.session(sessionId)
          const v = validateToolCall(name, args, {
            phase: s.phase,
            pendingCheckId: posedCheckId,
            hasProbe: s.probe !== null,
            planIds: (s.plan ?? []).map((n) => n.id),
            demosThisTurn: demoIds.length,
            visuals: planned().map((d) => ({ nodeId: d.nodeId!, shown: d.shownSeq !== null })),
            topicIds: this.topicIds(),
            practice: practice?.context(sessionId, { hintAsked: input.hintAsked, hintsThisTurn }),
            setup: setup?.context()
          })
          if (!v.ok) return { text: v.error, isError: true }
          if (setup && v.value.name !== 'ask_question') {
            const r = setup.handle(v.value, s)
            if (r.finish) finishSetup = r.finish
            if (r.refresh) refreshSetup = true
            return { text: r.text }
          }
          if (practice && !LIBRARY_TOOLS.has(v.value.name) && v.value.name !== 'search_graph') {
            if (v.value.name === 'give_hint') hintsThisTurn++
            const r = practice.handle(sessionId, ensureTeacher().seq, v.value)
            if (r.posed) posedProblem = true
            return { text: r.text }
          }
          if (v.value.name === 'search_graph')
            return answerGraph(v.value.args.query, v.value.args.limit)
          if (v.value.name === 'find_questions') return answerQuestions(v.value.args)
          if (LIBRARY_TOOLS.has(v.value.name)) return answerLibrary(v.value)
          return { text: apply(v.value) }
        }
      })

      if (teacher && teacherText !== teacherText.trim())
        repo.updateMessage((teacher as Message).id, teacherText.trim())
      // A turn that ends without a question leaves him the message box.
      repo.updateSession(sessionId, {
        sdkSessionId: result.sessionId,
        // How full Claude's memory of the lesson is now: shown as a ring, and used to compact.
        ...(result.contextTokens ? { contextTokens: result.contextTokens } : {}),
        // A window belongs to the model that reported it: a turn without one (another AI) must
        // not be measured against Claude's.
        contextWindow: result.contextWindow ?? null
      })
      repo.setCheckpoint(sessionId, null)
      repo.setTurnState({ sessionId, status: 'idle', pendingCheckId: posedCheckId })
      // Only now, with the turn safely saved, is it worth spending usage on its demo.
      repo.deleteDemos([...dropped])
      for (const id of demoIds)
        if (repo.getDemo(id)?.status === 'pending') this.deps.startDemo?.(id)
      // Every turn, not only the one that made the plan: closing the app empties the queue.
      const steps = (this.session(sessionId).plan ?? []).map((n) => n.id)
      const next = waiting()
        .filter((d) => d.status === 'pending')
        .sort((a, b) => steps.indexOf(a.nodeId!) - steps.indexOf(b.nodeId!))
      if (next.length) this.deps.queueDemos?.(next.map((d) => d.id))
      if (finishSetup) {
        finishSetup()
        this.setupFinished.set(sessionId, 'done')
      } else if (refreshSetup) this.setupFinished.set(sessionId, 'correction')
      if (lessonEnded) this.deps.onLessonDone?.(sessionId)
    } catch (e) {
      repo.rollbackTo(sessionId, checkpoint)
      practice?.rollback(sessionId, checkpoint.seq, problemBefore)
      // Claude's own copy may now hold the half turn we just undid, so stop resuming it.
      repo.updateSession(sessionId, { sdkSessionId: null })
      this.emit(sessionId, 'state', { rolledBack: true })
      throw e
    }
  }

  /**
   * A long lesson continues from compact notes instead of its whole conversation, to save his
   * usage (study tools design §4). Failing to write the notes never stops the turn: it just goes
   * on in the old conversation.
   */
  private async compactIfDue(sessionId: string, signal: AbortSignal): Promise<void> {
    const { repo } = this.deps
    const s = this.session(sessionId)
    const stepped = this.stepped.delete(sessionId)
    if (!this.deps.compact || s.kind !== 'lesson' || !s.sdkSessionId) return
    // After a failed attempt, wait for the next step rather than paying for it every turn.
    if (stepped) this.compactFailed.delete(sessionId)
    if (this.compactFailed.has(sessionId) || !shouldCompact(s, stepped)) return
    let notes: string
    try {
      notes = (await this.deps.compact(sessionId, signal)).trim()
    } catch {
      this.compactFailed.add(sessionId)
      return
    }
    if (!notes || signal.aborted) return
    const upToSeq = Math.max(0, ...repo.listMessages(sessionId).map((m) => m.seq))
    repo.updateSession(
      sessionId,
      { notes, notesSeq: upToSeq, sdkSessionId: null, contextTokens: null },
      { touch: false }
    )
    this.emit(
      sessionId,
      'message',
      // A note he reads, in the language of the moment it is written.
      repo.appendMessage(sessionId, 'note', tMain('main.engine.turn.compacted'))
    )
  }

  /**
   * Call once at launch. A turn still marked as running was cut off when the app closed: undo it
   * from its checkpoint and offer Retry. His saved answer is kept, so Retry re-runs the same turn.
   */
  recoverInterrupted(): void {
    const { repo } = this.deps
    for (const sessionId of repo.runningSessionIds()) {
      const cp = repo.getCheckpoint(sessionId)
      if (cp) repo.rollbackTo(sessionId, cp)
      if (cp) this.deps.practice?.rollback(sessionId, cp.seq, cp.problem ?? null)
      repo.setCheckpoint(sessionId, null)
      repo.updateSession(sessionId, { sdkSessionId: null })
      repo.setTurnState({
        sessionId,
        status: 'error',
        error: tMain('main.engine.turn.interrupted'),
        pendingCheckId: null
      })
    }
  }
}

/** Marks a practice answer where that can be done without Claude. */
function gradeProblem(p: Problem, a: Answer): Verdict | null {
  if (a.dontKnow) return 'incorrect'
  if (p.kind === 'choice' && a.choiceIndex !== undefined && p.correctIndex !== undefined)
    return a.choiceIndex === p.correctIndex ? 'correct' : 'incorrect'
  if (p.kind === 'math' && a.latex && p.expectedLatex && !a.photoPaths?.length)
    return checkMathAnswer(a.latex, p.expectedLatex, { sigFigs: p.sigFigs })
  return null
}

/** His answer to a practice problem, as the next turn's text. */
function formatProblemAnswer(p: Problem, a: Answer, graded: Verdict | null): string {
  const what = a.dontKnow
    ? "I don't know"
    : a.choiceIndex !== undefined
      ? (p.options?.[a.choiceIndex] ?? '')
      : a.code !== undefined
        ? '(code, below)'
        : (a.latex ?? a.text ?? (a.photoPaths?.length ? '(photos of his working, attached)' : ''))
  const lines = [`His answer to problem ${p.seq}: ${what}`, ...codeAnswerLines(a)]
  if (a.confidence !== undefined) lines.push(`Confidence: ${a.confidence}%`)
  if (a.thinking?.trim()) lines.push(`His thinking: ${a.thinking.trim()}`)
  if (p.hints.length) lines.push(`Hints he had: levels ${p.hints.map((h) => h.level).join(', ')}`)
  if (graded === 'correct') lines.push('Graded: correct')
  else if (graded === 'incorrect') lines.push('Graded: incorrect')
  else lines.push('Graded: not automatically; judge it yourself')
  lines.push('Now call problem_verdict.')
  return lines.join('\n')
}
