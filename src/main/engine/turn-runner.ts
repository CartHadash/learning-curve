/**
 * Runs lessons one turn at a time. Every check ends the teacher's turn and everything is saved, so
 * a lesson survives quitting the app. A failed turn is rolled back completely (its half-written text,
 * its checks, any phase or plan change), so Retry re-runs exactly the same turn with nothing duplicated.
 */
import type { Sitting } from '../../core/study/sitting'
import {
  BUILT_IN_PERSONA_IDS,
  isProjectRole,
  withPersona,
  type Persona,
  type PersonaUse
} from '../../core/personas/persona'
import { lookBackLine } from '../../core/lesson/look-back'
import { builtInPersona } from './personas'
import { notesUpTo, shouldCompact } from '../../core/engine/compaction'
import type { Checkpoint, SessionsRepo, TurnInput } from '../db/sessions-repo'
import {
  BackendError,
  failureText,
  type ModelBackend,
  type ToolResult,
  type TurnImage
} from './model-backend'
import { STALL_LIMIT_MS, StallWatch } from './stall-watch'
import {
  buildSystemPrompt,
  PROGRAMMING_SECTION,
  PROJECT_SECTION,
  type ProjectSections as Sections
} from './build-system-prompt'
import { visualSkill } from './visual-skills'
import { validateToolCall, type ValidatedCall } from '../../core/engine/validate-tools'
import { replyExcerpt } from '../../core/slips/slips'
import type { NewSlip } from '../db/slips-repo'
import { nextPhase, startsTeaching } from '../../core/engine/phase'
import { endsTurn } from '../../core/engine/turn-end'
import { joinWords, WORDS_TOOLS } from '../../core/engine/partial-words'
import { lessonTools } from '../../core/engine/phase-tools'
import {
  formatAnswerTurn,
  resumedHeader,
  sourcesLine,
  turnHeader,
  visualWaiting,
  withoutGoal
} from '../../core/engine/turn-input'
import {
  ACTIVITY_LIMITS,
  activityBlock,
  activityLine,
  mergeRuns,
  readStored
} from '../../core/engine/visual-activity'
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
  Phase,
  PlanNode,
  Session,
  StyleTip,
  Verdict
} from '../../core/types'
import type { TurnUpdate } from '../../shared/ipc'
import { codeAnswerLines, type CodeSpec, type TestResult } from '../../core/code/languages'
import { displayTitle } from '../../core/lesson/lesson-name'
import { tMain } from '../language/i18n'
import extendPrompt from './prompts/extend.md?raw'
import { type LookupBudget } from './tools/budget'
import { formatIdeas, graphAnswerer, type GraphLookup } from './tools/graph'
import {
  cardAgreed,
  isProjectLanguage,
  projectSections,
  projectView,
  type DoneCard,
  type Scope
} from '../../core/project/project'
import { pathClash, samePath, type Owner, type ProjectRepo } from '../db/project-repo'
import type { ProjectRunRequest, RunResult } from '../code/code-runner'
import { projectAnswerLines, projectOutline } from '../../core/project/submit'
import { LIBRARY_TOOLS, libraryAnswerer, type LibraryLookup } from './tools/library'
import {
  questionsAnswerer,
  sectionsAnswerer,
  type QuestionLookup,
  type SectionLookup
} from './tools/papers'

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
  /**
   * Sittings, the rest (2026-12-15): after the probe the lesson pauses while he chooses the time
   * for this sitting, and the plan is made only when he presses go (`plan`). Off: the probe turn
   * plans at once, as before. A function is asked at each turn (study time can be switched off).
   */
  pauseForSitting?: boolean | (() => boolean)
  /** The clock, for the look back after more than a day away (tests pass a fake one). */
  now?: () => number
  /** One system prompt for every lesson turn (tests); by default it depends on the phase. */
  systemPrompt?: string
  /** His learner summary (first-run setup design 2026-12-04); lessons and practice end their prompt with it. */
  learner?: () => string | null
  /** Reads a stored photo for Claude (Task 9). */
  loadImage?: (path: string) => TurnImage
  /** Called when a lesson ends (the knowledge graph extracts it in the background). */
  onLessonDone?: (sessionId: string) => void
  /** Runs practice sessions (absent: practice sessions can't be started). */
  practice?: PracticeTools
  /**
   * Whether the tutor is a local model (the `local` provider): projects on one get a short
   * reminder each turn and a check that no reply hands over the answer (v0.3.0 §4).
   */
  isLocal?: () => boolean
  /** Runs the first-run setup conversation (absent: setup sessions can't be started). */
  setup?: SetupTools
  /**
   * The tutor personas (tutor personas design 2026-12-03): each turn of a lesson or practice is
   * taught in the session's persona, read fresh, or his default: a lesson's voice and shape,
   * practice's marker and pace. Absent: no persona is added.
   */
  personas?: {
    resolve(id: string | null, use?: PersonaUse): { persona: Persona; shape?: Persona }
    /** New projects' role, which a lesson takes when it becomes a project (absent: kept). */
    projectDefaultId?(): string
  }
  /** His knowledge graph: ideas from earlier lessons and files, with where each came from. */
  graph?: GraphLookup
  /**
   * Writes compact notes on a long lesson (study tools design §4); the runner then continues it
   * from the notes in a fresh conversation. Absent: lessons are never compacted.
   */
  compact?: (sessionId: string, signal: AbortSignal, onActivity?: () => void) => Promise<string>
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
  /** Sections of his notes, slides and photos for the lesson's subject (pipeline run 5). */
  sections?: SectionLookup
  /** His library index (absent until it exists). */
  library?: LibraryLookup
  /** Saves a slip the tutor reports with note_slip (the mistake log); absent: not kept. */
  noteSlip?: (slip: Omit<NewSlip, 'provider'>) => void
  /**
   * How long the AI in use may stay silent before its turn counts as stuck and is stopped
   * (stall-watch.ts), read at the start of each turn. Absent: STALL_LIMIT_MS.
   */
  stallLimitMs?: () => number
  /** Code projects' files and tests (v0.3.0); absent: project_files is refused. */
  projects?: ProjectRepo
  /** Runs a whole code project against io tests (his submission's evidence, v0.3.0). */
  runProject?: (req: ProjectRunRequest) => Promise<RunResult>
}

/** Ideas from the graph shown at the start of a lesson. */
const GRAPH_START_IDEAS = 12

/** How many of his latest answers the tutor may still re-mark (regrade). */
const REGRADE_RECENT = 3

/**
 * His latest answers that the app marked on its own (choice, and maths with one expected answer),
 * which the tutor may overrule once each. An "I don't know" or a set-aside answer has nothing to
 * overrule.
 */
export function regradable(
  checks: Check[]
): Array<{ id: string; verdict: 'correct' | 'incorrect'; regraded: boolean }> {
  return checks
    .filter((c) => c.answer && !c.answer.skipped && c.kind !== 'question')
    .slice(-REGRADE_RECENT)
    .filter(
      (c) =>
        (c.kind === 'choice' || c.kind === 'math') &&
        !c.answer!.dontKnow &&
        !c.answer!.justTell &&
        (c.verdict === 'correct' || c.verdict === 'incorrect')
    )
    .map((c) => ({
      id: c.id,
      verdict: c.verdict as 'correct' | 'incorrect',
      regraded: !!c.regrade
    }))
}

/**
 * A posed check's or question's result. Its words are on screen above it and the turn ends with
 * it (turn-end.ts); on Codex, which runs on, it also stops a second call.
 */
const POSED = 'shown with your words above it. Write nothing more: his answer comes next.'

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

/**
 * A lesson turn's text for the conversation that already had the previous turn: a request it
 * already holds in full is shortened (core/engine/turn-input.ts resumedHeader). A fresh
 * conversation, or a turn without a header (practice, setup), gets the whole text.
 */
const NO_SECTIONS: Sections = {}

/** A project taught in one of the project roles (project roles design 2026-12-21). */
const hasRole = (s: Session): boolean => s.isProject === true && isProjectRole(s.persona)

/**
 * Whether the planning turn may suggest a better voice: a lesson he started in his own words,
 * never a project in a role, which has no voice to swap.
 */
const wantsStyle = (s: Session): boolean => !!s.ownStart && !hasRole(s)

/** The set_plan result that asks the tutor to offer a project, once (v0.3.0 design §1). */
const PROJECT_OFFER =
  'This lesson teaches a programming language, which is learned best by building something. Before teaching, offer once to turn it into a small project he builds piece by piece. Call ask_question with single: true and exactly three options in his language, in this order: make it a project, keep it a lesson, don’t ask again. In its words, say in a sentence or two what the project would be like next to the plan he sees. Then end your turn: his choice reaches the app on its own, and you never decide it for him.'

const OFFER_SHAPE_ERROR =
  'The project offer needs exactly three options, in this order: make it a project, keep it a lesson, don’t ask again.'

function resumedText(input: TurnInput, known: string | undefined): string {
  const { header, text } = input
  if (!header || !known || !text.startsWith(header)) return text
  return `${resumedHeader(known, header)}${text.slice(header.length)}`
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
  /** The lesson's system prompt for a conversation that starts in this phase. */
  private readonly systemPrompt: (phase: Phase, sections?: Sections) => string
  /**
   * The project sections each conversation's system prompt started with (v0.3.0), kept like its
   * phase, and those it has been given in all, there or in a turn since, so neither is sent twice.
   * Unknown after a restart: the lesson's own state stands in.
   */
  private readonly promptSections = new Map<string, Sections>()
  private readonly sectionsSent = new Map<string, Sections>()
  /**
   * The phase each conversation started in, which picks its system prompt for good: Claude Code
   * keeps a conversation's first system prompt, and changing it would rewrite the whole cache.
   * Unknown after a restart, when the prompt with every section is sent (it covers any phase).
   */
  private readonly startPhase = new Map<string, Phase>()
  /** The project outline each conversation was last sent (v0.3.0), so it goes only when changed. */
  private readonly outlineSent = new Map<string, string>()
  /** The outline a lesson's next turn carries, kept for its conversation once the turn is saved. */
  /** A local model's project turn: its updates, held until the reply has been checked. */
  private readonly held = new Map<string, TurnUpdate[]>()
  private readonly pendingOutline = new Map<string, string>()

  constructor(private readonly deps: TurnRunnerDeps) {
    const fixed = deps.systemPrompt
    const built = new Map<string, string>()
    this.systemPrompt =
      fixed !== undefined
        ? () => fixed
        : (phase, sections = NO_SECTIONS) => {
            // Two variants only: probing has every section, later phases all but the probe's.
            // A project adds its own sections after them.
            const at: Phase = phase === 'probing' ? 'probing' : 'teaching'
            const key = `${at}:${sections.project ? 1 : 0}${sections.programming ? 1 : 0}`
            if (!built.has(key)) built.set(key, buildSystemPrompt(at, sections))
            return built.get(key)!
          }
  }

  /**
   * The system prompt with the session's persona after it (unchanged while the persona is). A
   * project taught in a role gets the role; one started before roles keeps its voice and shape.
   */
  private promptFor(base: string, s: Session, kind: PersonaUse): string {
    const use = kind === 'lesson' && hasRole(s) ? 'project' : kind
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
      const owner = this.projectOwner(s)
      const copy = owner
        ? `\n\n${practiceCopyBlock(projectOutline(this.deps.projects!.files(owner), s.codeLanguage!), s.codeLanguage!)}`
        : ''
      const text = `${practice.header(s)}\n\n${mistakes ? `${mistakes}\n\n` : ''}What he wants to practise, in his own words:\n${s.goal}${copy}\n\nBegin with a warm-up recall problem.`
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
    const header = this.withSources(
      sessionId,
      turnHeader(s, [], undefined, null, null, this.pausesForSitting())
    )
    // The goal follows in his own words, so the header does not repeat it.
    const text = `${withoutGoal(header, s.goal)}\n\n${history ? `${history}\n\n` : ''}${ideas}The learner's goal, in their own words:\n${s.goal}\n\n${menu ? `${menu}\n\n` : ''}${this.mistakeLines()}Begin.`
    await this.run(sessionId, { text, header })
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
    const offer = this.settleOffer(sessionId, pending, answer)

    const codeLines = await this.projectSubmission(sessionId, pending.code, answer)
    const { header, startTeaching } = this.headerFor(sessionId)
    const text = `${header}\n\n${formatAnswerTurn(pending, answer, verdict, codeLines ?? undefined)}${offer}`
    await this.run(sessionId, { text, header, photoPaths: answer.photoPaths, startTeaching })
  }

  /**
   * A free message from the message box. While Claude is answering it waits in the queue. Otherwise it
   * answers an open question, or sets a waiting graded check aside, and starts the teacher's next turn.
   */
  async message(sessionId: string, text: string, photoPaths: string[] = []): Promise<void> {
    const { repo } = this.deps
    let t = text.trim()
    if (!t && !photoPaths.length) throw new Error(tMain('main.engine.turn.write_something'))
    // Photos ride with this turn only; a queued message is words alone (fix round 3).
    if (photoPaths.length && this.running.has(sessionId))
      throw new Error(tMain('main.engine.turn.still_answering'))
    if (this.running.has(sessionId)) {
      this.queue.enqueue(sessionId, t)
      this.emit(sessionId, 'queued', this.queue.list(sessionId))
      return
    }
    // Words still waiting from a turn that failed go first, in one message with these; left in the
    // queue they would go out on their own after the reply to this one.
    const waiting = this.queue.drain(sessionId)
    if (waiting) {
      t = [waiting, t].filter(Boolean).join('\n\n')
      this.emit(sessionId, 'queued', [])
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
      header,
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
    await this.run(sessionId, {
      text: `${header}\n\n${formatJumpTurn(node, pending)}`,
      header,
      jump: true
    })
  }

  /**
   * He pressed go on the sitting screen (sittings, 2026-12-15): the probe is done, the time for
   * this sitting is set, and only now is the plan made. A lesson he started in his own words may
   * also get a suggestion of a better voice in this turn.
   */
  async plan(sessionId: string): Promise<void> {
    if (this.running.has(sessionId)) throw new Error(tMain('main.engine.turn.still_answering'))
    const s = this.session(sessionId)
    if (s.kind !== 'lesson' || s.phase !== 'planning' || s.plan)
      throw new Error(tMain('main.engine.turn.no_plan_waiting'))
    const { header } = this.headerFor(sessionId)
    const style = wantsStyle(s) ? `\n\n${this.styleInvite(s)}` : ''
    await this.run(sessionId, {
      text: `${header}\n\nHe has chosen the time for this sitting and pressed go. Plan the lesson now with set_plan.${style}`,
      header,
      planNow: true
    })
  }

  /** The lesson pauses for the sitting time after the probe (off when study time is). */
  private pausesForSitting(): boolean {
    const p = this.deps.pauseForSitting
    return typeof p === 'function' ? p() : p === true
  }

  /** The voice a lesson is taught in now. */
  private voiceOf(s: Session): string {
    return this.deps.personas?.resolve(s.persona ?? null, 'lesson').persona.id ?? 'guided'
  }

  /** The planning turn's note on suggesting a better voice, with the built-in voices to pick from. */
  private styleInvite(s: Session): string {
    const now = this.voiceOf(s)
    const voices = BUILT_IN_PERSONA_IDS.map((id) => {
      const p = builtInPersona(id)
      return `- ${id}: ${p.name}. ${p.description}`
    }).join('\n')
    return `He started this lesson in his own words, so check its voice once. He is taught in "${now}" now. If another of these voices clearly suits this lesson better (an exam soon and an exam coach, say), call suggest_style with it and one sentence why; he answers with Switch or Stay. If his voice fits, say nothing about it.\n${voices}`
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
      text: `${header}\n\n${extendPrompt.replace('{{direction}}', direction)}`,
      header
    })
  }

  /**
   * The header for his next turn. While the plan waits for him, his reply is what starts teaching,
   * so the header already says teaching (the switch itself happens inside the turn, see `attempt`).
   */
  /**
   * His answer to the programming suggestion (v0.3.0), the only way a lesson becomes a project
   * after it started: the question's three choices, in order, are make it a project, keep it a
   * lesson, and don't ask again. Anything else he writes keeps it a lesson. Returns what the
   * tutor is told about it, after his answer ('' for any other question).
   */
  private settleOffer(sessionId: string, check: Check, answer: Answer): string {
    const { repo } = this.deps
    const s = this.session(sessionId)
    if (s.kind !== 'lesson' || s.projectOfferCheck !== check.id) return ''
    const said = answer.text?.trim()
    const choice = said ? (check.options ?? []).findIndex((o) => o.trim() === said) : -1
    if (choice !== 0) {
      repo.setProjectOffer(sessionId, 'declined')
      if (choice === 2) repo.setSuggestProjectsForCode(false)
      this.emit(sessionId, 'project', projectView(this.session(sessionId)))
      return '\n\nHe keeps it a lesson. Start teaching the plan as it is, and do not offer a project again.'
    }
    // Nothing has been taught yet, so the plan is simply set aside, with the visuals it asked for.
    repo.setIsProject(sessionId, true)
    repo.setProjectOffer(sessionId, 'offered')
    // A project is taught in a role, not a lesson's voice and shape (project roles 2026-12-21).
    const role = this.deps.personas?.projectDefaultId?.()
    repo.updateSession(sessionId, {
      plan: null,
      currentNodeId: null,
      ...(role ? { persona: role } : {})
    })
    repo.deleteDemos(
      repo
        .listDemos(sessionId)
        .filter((d) => d.nodeId && d.shownSeq === null)
        .map((d) => d.id)
    )
    const now = this.session(sessionId)
    this.emit(sessionId, 'project', projectView(now))
    this.emit(sessionId, 'plan', now)
    // The project section, unless this conversation already has it.
    const sent = s.sdkSessionId ? this.sectionsSent.get(s.sdkSessionId) : undefined
    if (s.sdkSessionId) this.sectionsSent.set(s.sdkSessionId, { ...sent, project: true })
    const section = s.sdkSessionId && !sent?.project ? `\n\n${PROJECT_SECTION}` : ''
    return `\n\nHe chose to make this lesson a project. The plan is set aside, since nothing has been taught yet: choose the project with him, agree the done card, then plan its pieces with set_plan.${section}`
  }

  /**
   * His answer to a code project's check (v0.3.0 "Tests are evidence"): the file is saved as his,
   * the check's hidden tests and his own run on it, and the tutor gets that one file with the
   * results, plus the outline when it changed. Null for any other answer.
   */
  private async projectSubmission(
    sessionId: string,
    spec: CodeSpec | undefined,
    answer: Answer
  ): Promise<string[] | null> {
    const projects = this.deps.projects
    const s = this.session(sessionId)
    const file = spec?.file
    if (!projects || !file || answer.code === undefined || answer.dontKnow) return null
    const owner = this.projectOwner(s)
    if (!owner) return null
    const before = projects.file(owner, file)
    const unchanged = before?.given === true && before.content === answer.code
    try {
      if (!unchanged) projects.editFile(owner, file, answer.code)
    } catch {
      // Too big to keep: the tutor still reads what he wrote.
    }
    const files = projects.files(owner)
    const tests = [
      ...(spec?.io_tests ?? []),
      ...projects
        .tests(owner)
        .filter((t) => t.source === 'student')
        .map(({ name, input, expected, match }) => ({ name, input, expected, match }))
    ]
    let results: TestResult[] | null = null
    let testsFailed: string | null = null
    if (tests.length && this.deps.runProject) {
      // The tests are part of the turn: Stop ends them (his answer still goes to the tutor, with
      // the ones that finished), and what he types meanwhile waits in the queue. Only the window
      // is told; nothing is undone if the app closes here, so nothing is saved as running.
      const abort = new AbortController()
      this.running.add(sessionId)
      this.aborts.set(sessionId, abort)
      this.emit(sessionId, 'state', { sessionId, status: 'running', pendingCheckId: null })
      // A run that can't start (a file the disk can't hold beside another, say) still sends his
      // answer: the tutor is told the tests could not run.
      try {
        const run = await this.deps.runProject({
          language: s.codeLanguage!,
          files: files.map((f) =>
            f.path === file
              ? { path: f.path, content: answer.code! }
              : { path: f.path, content: f.content }
          ),
          tests,
          signal: abort.signal
        })
        results = run.tests ?? null
      } catch (e) {
        testsFailed = e instanceof Error ? e.message : String(e)
      } finally {
        this.running.delete(sessionId)
        this.aborts.delete(sessionId)
      }
    }
    // The outline goes again only when it differs from the one this conversation last had.
    const outline = projectOutline(files, s.codeLanguage!)
    const key = s.sdkSessionId ?? ''
    const known = key ? this.outlineSent.get(key) : undefined
    this.pendingOutline.set(sessionId, outline)
    return projectAnswerLines({
      answer,
      file,
      language: s.codeLanguage!,
      tests: results,
      testsFailed,
      outline: known === outline ? null : outline,
      unchanged
    })
  }

  /**
   * The code blocks in a tutor reply that pass the current check's hidden tests when put in
   * place of its file: a finished answer handed over (v0.3.0 §4). The current check is the
   * latest one on a project file, posed this turn or still unsolved (a message skips a waiting
   * check, and "I'm stuck" is when an answer is most likely handed over). Close misses are left
   * to the reminder. The tutor writes no solution of its own for this.
   */
  private async givenAway(
    sessionId: string,
    reply: string,
    owner: Owner,
    signal: AbortSignal
  ): Promise<string[]> {
    const last = this.deps.repo
      .listChecks(sessionId)
      .filter((c) => c.code?.file && c.code.io_tests?.length)
      .at(-1)
    const spec = last && last.verdict !== 'correct' ? last.code : undefined
    const s = this.session(sessionId)
    const projects = this.deps.projects
    if (!projects || !this.deps.runProject || !spec?.file || !spec.io_tests?.length) return []
    if (!isProjectLanguage(s.codeLanguage)) return []
    const file = spec.file
    const others = projects
      .files(owner)
      .filter((f) => f.path !== file)
      .map((f) => ({ path: f.path, content: f.content }))
    const found: string[] = []
    for (const block of codeBlocks(reply).slice(0, 3)) {
      if (signal.aborted) break
      const run = await this.deps
        .runProject({
          language: s.codeLanguage!,
          files: [...others, { path: file, content: block }],
          tests: spec.io_tests,
          signal
        })
        .catch(() => null)
      if (run?.tests?.length && run.tests.every((t) => t.ok)) found.push(block)
    }
    return found
  }

  /**
   * Whose project files a session works on: a code project lesson's own, or a practice's copy of
   * a finished project (12-16 design, "Practice"). Null when it has none.
   */
  private projectOwner(s: Session): Owner | null {
    if (!this.deps.projects || !isProjectLanguage(s.codeLanguage)) return null
    if (s.kind === 'lesson') return s.isProject ? { kind: 'lesson', id: s.id } : null
    if (s.kind !== 'practice') return null
    const owner: Owner = { kind: 'practice', id: s.id }
    return this.deps.projects.files(owner).length ? owner : null
  }

  private headerFor(sessionId: string): { header: string; startTeaching: boolean } {
    const s = this.session(sessionId)
    if (s.kind === 'practice')
      return { header: this.practiceFor(s).header(s), startTeaching: false }
    if (s.kind === 'setup') return { header: this.setupFor(s).header(s), startTeaching: false }
    const startTeaching = startsTeaching(s.phase, s.plan !== null)
    // The tutor's last word says how long he has been away.
    const last = this.deps.repo
      .listMessages(sessionId)
      .filter((m) => m.role === 'teacher')
      .at(-1)
    return {
      header: this.withSources(
        sessionId,
        turnHeader(
          startTeaching ? { ...s, phase: 'teaching' } : s,
          this.deps.repo.listChecks(sessionId),
          this.plannedVisual(sessionId, s.currentNodeId)?.title,
          this.deps.sitting?.(),
          lookBackLine(last?.createdAt, this.deps.now?.() ?? Date.now()),
          this.pausesForSitting()
        )
      ),
      startTeaching
    }
  }

  /**
   * One line for each visual of a lesson whose story has changed since the tutor was last told,
   * the ones he touched last first. Exploration only (core/engine/visual-activity.ts).
   */
  private visualNews(sessionId: string): Array<{ id: string; line: string }> {
    if (this.session(sessionId).kind !== 'lesson') return []
    return this.deps.repo
      .listDemoAnswers(sessionId)
      .map((d) => {
        const stored = readStored(d.answers)
        const line = activityLine(d.title, mergeRuns(stored.runs))
        const at = Math.max(0, ...stored.runs.map((r) => r.at))
        return { id: d.id, line, at, told: stored.told }
      })
      .filter((d): d is typeof d & { line: string } => d.line !== null && d.line !== d.told)
      .sort((a, b) => b.at - a.at)
      .slice(0, ACTIVITY_LIMITS.visuals)
      .map(({ id, line }) => ({ id, line }))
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
    const line = sourcesLine(this.deps.repo.listSources(sessionId))
    return line ? `${header}\n${line}` : header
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
    // A problem on his project copy: the file he changed and its tests, as in a project lesson.
    const codeLines = await this.projectSubmission(sessionId, p.code, answer)
    const { header } = this.headerFor(sessionId)
    await this.run(sessionId, {
      text: `${header}\n\n${formatProblemAnswer(p, answer, graded, codeLines)}`
    })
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

  /** Whether any lesson has a turn going. */
  get busy(): boolean {
    return this.running.size > 0
  }

  /** The app is quitting: every turn is stopped and undone while the database is still open. */
  async stopAll(timeoutMs = 3000): Promise<void> {
    await Promise.all(
      [...this.running].map((id) => this.stopAndWait(id, timeoutMs).catch(() => undefined))
    )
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
    const held = this.held.get(sessionId)
    // Only the reply's own updates wait; his queued messages and the turn's state go out at once.
    if (!held || !HELD_KINDS.has(kind)) return this.deps.emit({ sessionId, kind, data })
    // Only the latest text of a held message matters: each update carries all of it.
    if (kind === 'text-delta') {
      const i = held.findIndex((u) => u.kind === 'text-delta')
      if (i >= 0) held.splice(i, 1)
    }
    held.push({ sessionId, kind, data })
  }

  /** What a held turn (a project on a local model) would have shown, sent now that it is done. */
  private release(sessionId: string): void {
    const held = this.held.get(sessionId)
    this.held.delete(sessionId)
    for (const u of held ?? []) this.deps.emit(u)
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
    // What he did inside visuals since the tutor last heard goes along too, once (as above).
    if (input.visualTold === undefined) {
      const told = this.visualNews(sessionId)
      const block = activityBlock(told.map((t) => t.line))
      input = { ...input, text: block ? `${input.text}\n\n${block}` : input.text, visualTold: told }
    }
    this.running.add(sessionId)
    const abort = new AbortController()
    this.aborts.set(sessionId, abort)
    // A run that goes silent for too long is stopped like Stop, then failed like a backend error.
    const watch = new StallWatch({
      limitMs: this.deps.stallLimitMs?.() ?? STALL_LIMIT_MS,
      onStall: () => abort.abort(),
      now: this.deps.now
    })
    // The header the conversation was given last time, before this turn's input replaces it.
    const known = repo.getLastInput(sessionId)?.header
    repo.setLastInput(sessionId, input)
    repo.setTurnState({ sessionId, status: 'running', pendingCheckId: null })
    this.emit(sessionId, 'state', repo.getTurnState(sessionId))
    try {
      // Compacting a long lesson is a model call too: a silent one is stopped like a silent turn.
      watch.start()
      await this.compactIfDue(sessionId, abort.signal, () => watch.touch())
      // Stopped or stalled while compacting: nothing of the turn has run yet, so it ends here.
      if (abort.signal.aborted) throw new Error('Stopped while compacting.')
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
      // A reply that handed over the answer was undone: it runs once more, with a firmer
      // reminder, and a second one is shown with the answer folded away (v0.3.0 §4).
      const guarded = async (first: () => Promise<void>): Promise<void> => {
        try {
          await first()
        } catch (e) {
          if (!(e instanceof GaveAwayError) || abort.signal.aborted) throw e
          await this.attempt(sessionId, replay(), input, null, abort.signal, watch, 'fold')
        }
      }
      try {
        await guarded(() =>
          this.attempt(
            sessionId,
            resumeId ? resumedText(input, known) : !hasHistory ? input.text : replay(),
            input,
            resumeId,
            abort.signal,
            watch
          )
        )
      } catch (e) {
        // Claude's copy of the conversation is gone: continue from our saved transcript instead.
        if (!(e instanceof BackendError && e.code === 'resume-failed' && resumeId)) throw e
        if (abort.signal.aborted) throw e
        await guarded(() => this.attempt(sessionId, replay(), input, null, abort.signal, watch))
      }
    } catch (e) {
      if (watch.stalled) {
        // Undone like any failed turn, and Retry runs it again (queued messages wait for that).
        repo.setTurnState({
          sessionId,
          status: 'error',
          error: tMain('main.engine.turn.stalled'),
          errorCode: 'other',
          pendingCheckId: null
        })
      } else if (abort.signal.aborted) {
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
      watch.stop()
      // Kept for its conversation only by a turn that was saved (attempt).
      this.pendingOutline.delete(sessionId)
      this.running.delete(sessionId)
      this.aborts.delete(sessionId)
      this.emit(sessionId, 'state', repo.getTurnState(sessionId))
    }
    if (repo.getTurnState(sessionId).status === 'idle' && input.sideIds?.length)
      repo.markExchangesDelivered(input.sideIds)
    if (repo.getTurnState(sessionId).status === 'idle')
      for (const { id, line } of input.visualTold ?? [])
        repo.setDemoAnswers(
          id,
          JSON.stringify({ ...readStored(repo.getDemoAnswers(id)), told: line })
        )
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
    signal: AbortSignal,
    watch: StallWatch,
    /** After a reply that gave the answer away: 'fold' shows the next one with it folded. */
    guard: 'check' | 'fold' = 'check'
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
    /** The phase this turn runs in (teaching once his reply to the plan started it). */
    const phase = this.session(sessionId).phase
    /** A resumed conversation keeps the prompt it started with (see startPhase). */
    const promptPhase = resumeId ? (this.startPhase.get(resumeId) ?? 'probing') : phase
    /** The project sections this conversation's prompt has, and those it is sent in this turn. */
    const sections: Sections =
      (resumeId ? this.promptSections.get(resumeId) : undefined) ?? projectSections(snapshot)
    const sent: Sections = { ...sections, ...(resumeId ? this.sectionsSent.get(resumeId) : {}) }
    /** The programming suggestion was made in this turn: its question comes next (set_plan). */
    let offering = false
    let offerCheckId: string | null = null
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
    /** A better voice suggested in this turn (suggest_style). */
    let styleTip = null as StyleTip | null
    /** Automatic marks the tutor overruled in this turn, saved once the turn is (regrade). */
    const regrades: Array<{ checkId: string; verdict: 'correct' | 'incorrect'; reason: string }> =
      []
    /** The project's "done" card as this turn left it, saved once the turn is (set_done_card). */
    let doneCard = null as DoneCard | null
    /** A code project's scope from set_plan, saved once the turn is. */
    let scope = null as Scope | null
    /** Given files from project_files, written once the turn is (path → contents). */
    const givenFiles = new Map<string, string>()
    const cardNow = (): DoneCard | null => doneCard ?? this.session(sessionId).doneCard ?? null
    // The first move of a turn in which he picked the step himself (see `jump`).
    let jumped = false
    const budget: LookupBudget = { calls: 0 }
    // Asked once, so the probe's answer and the plan's refusal agree within the turn.
    const pause = this.pausesForSitting()
    let posedProblem = false
    let hintsThisTurn = 0
    /** Finishes setup once this turn is saved (set by setup_done; assigned inside a callback). */
    let finishSetup = null as (() => void) | null
    /** A correction was saved after the summary card (set by note_profile; see SetupTools). */
    let refreshSetup = false
    /** Whether the turn gave him anything: words, or a tool call that was accepted. */
    let replied = false
    /**
     * Whether anything of this turn came back (text, a check's words, a tool call). Until it
     * does, the provider's copy of the conversation holds at most his unanswered input, so a
     * failed turn can be retried by resuming it rather than replaying the whole lesson.
     */
    let heard = false

    const ensureTeacher = (): Message => {
      if (!teacher) {
        teacher = repo.appendMessage(sessionId, 'teacher', '')
        this.emit(sessionId, 'message', teacher)
      }
      return teacher
    }

    /** His message with a check's words after what was written before it, saying nothing twice. */
    const withWords = (words: string): string => joinWords(teacherText, words)
    /** Shows his message as `markdown`, which may hold words still streaming in. */
    const showTeacher = (markdown: string): void => {
      const t = ensureTeacher()
      repo.updateMessage(t.id, markdown)
      this.emit(sessionId, 'text-delta', { messageId: t.id, markdown })
    }
    /**
     * A check's or question's words become the tutor's message, exactly like text written outside
     * the call (token fix round 2), so everything that reads his messages sees them the same way.
     */
    const say = (words: string): void => {
      teacherText = withWords(words.trim())
      showTeacher(teacherText)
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
    const answerSections = sectionsAnswerer(this.deps.sections, sessionId, budget)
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
          say(call.args.words)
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
          say(a.words)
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
          // With study time off his sitting plays no part, so the tutor's minute guess is dropped.
          const { minutes, ...probe } = call.args
          repo.updateSession(sessionId, {
            probe: pause ? { ...probe, ...(minutes ? { minutes } : {}) } : probe,
            phase: nextPhase(s.phase, call.name)
          })
          // The probe card and "planning" divider sit here; text after it starts a new block.
          this.emit(sessionId, 'message', repo.appendMessage(sessionId, 'divider', 'planning'))
          teacher = null
          teacherText = ''
          this.emit(sessionId, 'phase', this.session(sessionId))
          if (s.isProject && !cardAgreed(cardNow()))
            return pause
              ? 'Probe recorded. Tell him in one or two sentences what you found, then end your turn: he now chooses the time for this sitting.'
              : 'Probe recorded. Now propose the done card with set_done_card and ask whether it fits; plan once he agrees.'
          return pause
            ? 'Probe recorded. Tell him in one or two sentences what you found, then end your turn without planning: he now chooses the time for this sitting, and the next turn asks you to plan.'
            : 'Probe recorded. Now plan the lesson with set_plan.'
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
            phase: nextPhase(s.phase, call.name),
            // A later plan that names no language keeps the one named before.
            ...(call.args.codeLanguage ? { codeLanguage: call.args.codeLanguage } : {})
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
          if (call.args.scope && s.isProject) scope = call.args.scope
          this.emit(sessionId, 'plan', this.session(sessionId))
          const language = call.args.codeLanguage ?? s.codeLanguage
          // A code project gets the programming section with its plan, once per conversation.
          const programming =
            s.isProject && isProjectLanguage(language) && !sent.programming
              ? `\n\n${PROGRAMMING_SECTION}`
              : ''
          if (programming) sent.programming = true
          // A lesson that teaches a programming language is offered a project once, at its first plan.
          if (
            s.kind === 'lesson' &&
            !s.isProject &&
            s.phase === 'planning' &&
            s.plan === null &&
            (s.projectOffer ?? 'none') === 'none' &&
            isProjectLanguage(language) &&
            repo.suggestProjectsForCode()
          ) {
            offering = true
            return `Plan recorded and shown to him. ${PROJECT_OFFER}`
          }
          if (s.phase === 'planning')
            return `Plan recorded and shown to him. In one or two sentences, invite him to start or to ask for changes, then end your turn. Do not teach yet.${programming}`
          return `Plan updated.${programming}`
        }
        case 'set_done_card': {
          const before = cardNow()
          const a = call.args
          const differs =
            !before ||
            before.title !== a.title ||
            before.points.length !== a.points.length ||
            before.points.some((p, i) => p !== a.points[i])
          // Saved once the turn is, so an undone turn leaves the card as it was.
          doneCard = {
            title: a.title,
            points: a.points,
            agreed: a.agreed === true || (!differs && before?.agreed === true),
            version: (before?.version ?? 0) + 1,
            seq: ensureTeacher().seq,
            ...(before && (before.changed || (differs && before.agreed)) ? { changed: true } : {})
          }
          return doneCard.agreed
            ? 'Card saved as agreed and shown to him.'
            : 'Card shown to him. Ask in a sentence whether it fits; he can change it in the chat.'
        }
        case 'project_files':
          // Answered before apply (giveFiles), since it can be refused.
          return ''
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
        case 'suggest_style':
          // Saved once the turn is, so an undone turn leaves no suggestion behind.
          styleTip = { voice: call.args.voice, reason: call.args.reason.trim() }
          return 'Shown to him with Switch and Stay. Do not mention it in your text; carry on.'
        case 'regrade':
          // Saved once the turn is, so an undone turn leaves the automatic mark as it was.
          regrades.push(call.args)
          return `Re-marked ${call.args.verdict}; he sees your reason on the check. Tell him in your reply that you changed the mark and why, and do not change it again.`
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
        case 'find_sections':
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

    const owner: Owner = { kind: 'lesson', id: sessionId }
    /** A practice's copy of a finished code project, if it works on one. */
    const practiceCopy = practice ? this.projectOwner(snapshot) : null
    /**
     * The tutor's given files (project_files): refused whole when one of them is his own (he has
     * edited it) or a limit would break; otherwise kept until the turn is saved.
     */
    const giveFiles = (files: Array<{ path: string; content: string }>): ToolResult => {
      const projects = this.deps.projects
      if (!projects) return { text: 'Project files are not available here.', isError: true }
      const his = files.filter((f) => projects.file(owner, f.path)?.given === false)
      if (his.length)
        return {
          text: `${his.map((f) => f.path).join(', ')} ${his.length === 1 ? 'is' : 'are'} his own now (he has edited ${his.length === 1 ? 'it' : 'them'}), so you can't replace ${his.length === 1 ? 'it' : 'them'}. Ask for the change in your review, or give a new file.`,
          isError: true
        }
      const all = new Map(givenFiles)
      for (const f of files) all.set(f.path, f.content)
      try {
        projects.checkWrites(
          owner,
          [...all].map(([path, content]) => ({ path, content }))
        )
      } catch (e) {
        // A file too big, or a path outside the project: the message names it.
        return { text: e instanceof Error ? e.message : String(e), isError: true }
      }
      for (const f of files) givenFiles.set(f.path, f.content)
      return {
        text: `Saved as given: ${files.map((f) => f.path).join(', ')}. He sees them in the project panel.`
      }
    }

    /** Checks one tool call and carries it out; a refused one goes back to the model to fix. */
    const handleCall = async (name: string, args: unknown): Promise<ToolResult> => {
      const s = this.session(sessionId)
      const v = validateToolCall(name, args, {
        phase: s.phase,
        holdPlan: pause && snapshot.phase === 'probing',
        ...(input.planNow && wantsStyle(snapshot) ? { styleFrom: this.voiceOf(snapshot) } : {}),
        pendingCheckId: posedCheckId,
        hasProbe: s.probe !== null,
        planIds: (s.plan ?? []).map((n) => n.id),
        openSteps: (s.plan ?? [])
          .filter((n) => n.status !== 'done' && n.id !== s.currentNodeId)
          .map((n) => n.id),
        demosThisTurn: demoIds.length,
        visuals: planned().map((d) => ({ nodeId: d.nodeId!, shown: d.shownSeq !== null })),
        topicIds: this.topicIds(),
        regradable: regradable(repo.listChecks(sessionId)).map((c) => ({
          ...c,
          regraded: c.regraded || regrades.some((r) => r.checkId === c.id)
        })),
        ...(s.isProject && s.kind === 'lesson'
          ? {
              project: {
                cardAgreed: cardAgreed(cardNow()),
                code: isProjectLanguage(s.codeLanguage),
                ...(s.codeLanguage ? { language: s.codeLanguage } : {})
              }
            }
          : {}),
        practice: practice
          ? {
              ...practice.context(sessionId, { hintAsked: input.hintAsked, hintsThisTurn }),
              ...(practiceCopy
                ? {
                    project: { cardAgreed: true, code: true, language: s.codeLanguage ?? undefined }
                  }
                : {})
            }
          : undefined,
        setup: setup?.context()
      })
      if (!v.ok) {
        // Words streamed in for a refused check leave the screen with it.
        if (teacher && WORDS_TOOLS.has(name) && !posedCheckId) showTeacher(teacherText)
        return { text: v.error, isError: true }
      }
      const posed =
        v.value.name === 'ask_check' || v.value.name === 'pose_problem' ? v.value.args.code : null
      if (posed?.file && this.deps.projects) {
        const paths = [
          ...this.deps.projects.files(practiceCopy ?? owner).map((f) => f.path),
          ...givenFiles.keys()
        ]
        // "Utils.py" is his utils.py on the Mac's disk: the check works on the file he has.
        const same = samePath(posed.file, paths)
        const clash = same === null ? pathClash(posed.file, paths) : null
        if (clash !== null)
          return {
            text: `code.file "${posed.file}" can't sit beside ${clash}: a file can't share a name with a folder. Give another name.`,
            isError: true
          }
        if (same !== null) posed.file = same
      }
      replied = true
      // After a learner-facing tool the turn is over: the backend stops without another call.
      const over = endsTurn(v.value.name) ? { endTurn: true } : {}
      if (setup && v.value.name !== 'ask_question') {
        const r = setup.handle(v.value, s)
        if (r.finish) finishSetup = r.finish
        if (r.refresh) refreshSetup = true
        return { text: r.text, ...over }
      }
      if (
        practice &&
        !LIBRARY_TOOLS.has(v.value.name) &&
        v.value.name !== 'search_graph' &&
        v.value.name !== 'find_sections'
      ) {
        if (v.value.name === 'give_hint') hintsThisTurn++
        // A planted bug: the problem's starter replaces that file in his copy (never the original).
        const planted = v.value.name === 'pose_problem' ? v.value.args.code : undefined
        if (practiceCopy && planted?.file && planted.starter !== undefined)
          try {
            this.deps.projects!.writeFile(practiceCopy, planted.file, planted.starter, true)
            this.emit(sessionId, 'project-files', null)
          } catch (e) {
            return { text: e instanceof Error ? e.message : String(e), isError: true }
          }
        const r = practice.handle(sessionId, ensureTeacher().seq, v.value)
        if (r.posed) posedProblem = true
        return { text: r.text, ...over }
      }
      if (offering && !offerCheckId && v.value.name === 'ask_question') {
        // The suggestion's question: three choices in a fixed order, one of which he picks.
        if (v.value.args.options?.length !== 3) return { text: OFFER_SHAPE_ERROR, isError: true }
        const text = apply({ ...v.value, args: { ...v.value.args, single: true } })
        offerCheckId = posedCheckId
        return { text, ...over }
      }
      if (v.value.name === 'project_files') return giveFiles(v.value.args.files)
      if (v.value.name === 'search_graph')
        return answerGraph(v.value.args.query, v.value.args.limit)
      if (v.value.name === 'find_questions') return answerQuestions(v.value.args)
      if (v.value.name === 'find_sections') return answerSections(v.value.args)
      if (LIBRARY_TOOLS.has(v.value.name)) return answerLibrary(v.value)
      return { text: apply(v.value), ...over }
    }

    // A project on a local model: a short reminder each turn, and nothing shown until checked.
    const weak =
      !practice && !setup && snapshot.isProject === true && (this.deps.isLocal?.() ?? false)
    if (weak) {
      const piece = snapshot.plan?.find((n) => n.id === snapshot.currentNodeId)?.title ?? null
      text = `${text}\n\n${weakReminder(piece, guard === 'fold')}`
      this.held.set(sessionId, [])
    }

    try {
      const images = (input.photoPaths ?? []).map((p) => {
        if (!this.deps.loadImage) throw new Error(tMain('main.engine.turn.photos_unsupported'))
        return this.deps.loadImage(p)
      })
      watch.start()
      const result = await backend.runTurn({
        systemPrompt: setup
          ? setup.systemPrompt
          : practice
            ? this.promptFor(practice.systemPrompt, snapshot, 'practice')
            : this.promptFor(this.systemPrompt(promptPhase, sections), snapshot, 'lesson'),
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
        tools: practice
          ? PRACTICE_TOOLS
          : setup
            ? SETUP_TOOLS
            : lessonTools(phase, {
                holdPlan: pause && snapshot.phase === 'probing',
                styleWanted: !!input.planNow && wantsStyle(snapshot),
                project: snapshot.isProject === true,
                // A code project, or one whose language isn't settled before its plan.
                codeProject:
                  isProjectLanguage(snapshot.codeLanguage) ||
                  (!snapshot.codeLanguage && snapshot.plan === null)
              }),
        text,
        images,
        resumeId,
        model: snapshot.model,
        effort: snapshot.effort,
        signal,
        onActivity: () => watch.touch(),
        onText: (delta) => {
          watch.touch()
          heard = true
          // Once a check is on screen the turn is over for him: anything Claude adds after it
          // ("the check is waiting…") is narration about the app, so it never reaches the screen.
          if (posedCheckId || posedProblem) return
          if (delta.trim()) replied = true
          const t = ensureTeacher()
          teacherText += delta
          repo.updateMessage(t.id, teacherText)
          this.emit(sessionId, 'text-delta', { messageId: t.id, markdown: teacherText })
        },
        onWords: (words) => {
          watch.touch()
          heard = true
          // The words of a check still being written, shown as they come, like text.
          if (posedCheckId || posedProblem) return
          showTeacher(withWords(words))
        },
        onToolCall: async (name, args) => {
          // The app's own time answering (a library lookup, say) never counts as the AI's silence.
          heard = true
          watch.begin()
          try {
            return await handleCall(name, args)
          } finally {
            watch.end()
          }
        }
      })
      watch.stop()

      // A run that ended without a word or an accepted call (a reply the backend couldn't read,
      // or only calls to tools that don't exist) is a failure, so it is undone and can be retried.
      if (!replied)
        throw new BackendError(
          'other',
          'The turn ended without a reply.',
          tMain('main.engine.turn.no_reply')
        )
      if (teacher && teacherText !== teacherText.trim())
        repo.updateMessage((teacher as Message).id, teacherText.trim())
      // The reply check: a code block that passes the waiting check's hidden tests is the answer.
      if (weak && teacher) {
        const given = await this.givenAway(sessionId, teacherText, owner, signal)
        // Stopped mid-check: the reply was never checked, so it is undone like any stopped turn.
        if (signal.aborted) throw new BackendError('stopped', 'Stopped while checking the reply.')
        if (given.length && guard === 'check') throw new GaveAwayError()
        if (given.length) {
          teacherText = foldBlocks(teacherText, given, tMain('main.engine.turn.gave_away'))
          repo.updateMessage((teacher as Message).id, teacherText)
          this.emit(sessionId, 'text-delta', {
            messageId: (teacher as Message).id,
            markdown: teacherText
          })
        }
      }
      // A turn that ends without a question leaves him the message box.
      if (!practice && !setup) {
        this.startPhase.set(result.sessionId, promptPhase)
        this.promptSections.set(result.sessionId, sections)
        this.sectionsSent.set(result.sessionId, sent)
        const outline = this.pendingOutline.get(sessionId)
        if (outline !== undefined) this.outlineSent.set(result.sessionId, outline)
      }
      if (offerCheckId) {
        repo.setProjectOffer(sessionId, 'offered', offerCheckId)
        this.emit(sessionId, 'project', projectView(this.session(sessionId)))
      }
      repo.updateSession(sessionId, {
        sdkSessionId: result.sessionId,
        // How full Claude's memory of the lesson is now: shown as a ring, and used to compact.
        ...(result.contextTokens ? { contextTokens: result.contextTokens } : {}),
        // A new conversation's instructions and tools, which compaction leaves out of its count.
        ...(resumeId ? {} : { contextBase: result.baseTokens ?? null }),
        // A window belongs to the model that reported it: a turn without one (another AI) must
        // not be measured against Claude's.
        contextWindow: result.contextWindow ?? null
      })
      repo.setCheckpoint(sessionId, null)
      for (const r of regrades) {
        repo.regradeCheck(r.checkId, r.verdict, r.reason)
        this.emit(sessionId, 'check', repo.getCheck(r.checkId))
      }
      if (styleTip) {
        repo.updateSession(sessionId, { styleTip }, { touch: false })
        this.emit(sessionId, 'plan', this.session(sessionId))
      }
      if (scope) repo.setScope(sessionId, scope)
      if (doneCard) repo.setDoneCard(sessionId, doneCard)
      if (scope || doneCard) this.emit(sessionId, 'project', projectView(this.session(sessionId)))
      if (givenFiles.size) {
        const projects = this.deps.projects
        for (const [path, content] of givenFiles) {
          // He may have edited the file while the turn ran: his edit wins over the tutor's.
          if (projects?.file(owner, path)?.given === false) continue
          try {
            projects?.writeFile(owner, path, content, true)
          } catch {
            // A clash or a limit that came up during the turn (a file he added meanwhile): this
            // file is skipped, and the turn is still saved whole.
          }
        }
        this.emit(sessionId, 'project-files', null)
      }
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
      this.release(sessionId)
    } catch (e) {
      this.held.delete(sessionId)
      repo.rollbackTo(sessionId, checkpoint)
      practice?.rollback(sessionId, checkpoint.seq, problemBefore)
      // The provider's copy may now hold the half turn we just undid, so it is no longer resumed
      // once anything of the turn came back. A turn that failed before that, for a passing
      // reason (a dropped network, a busy service, a limit, his Stop), left the copy intact:
      // Retry resumes it with only the last input. A lasting failure (the context too long, a
      // model not found) would fail the same way when resumed, and a stall means the provider
      // was already working on his input, which a resume would send twice: both replay instead.
      const code = signal.aborted ? 'stopped' : failureText(e).code
      const passing = ['network', 'busy', 'quota', 'stopped'].includes(code) && !watch.stalled
      repo.updateSession(sessionId, { sdkSessionId: heard || !passing ? null : resumeId })
      this.emit(sessionId, 'state', { rolledBack: true })
      throw e
    }
  }

  /**
   * A long lesson continues from compact notes instead of its whole conversation, to save his
   * usage (study tools design §4). Failing to write the notes never stops the turn: it just goes
   * on in the old conversation.
   */
  private async compactIfDue(
    sessionId: string,
    signal: AbortSignal,
    onActivity?: () => void
  ): Promise<void> {
    const { repo } = this.deps
    const s = this.session(sessionId)
    const stepped = this.stepped.delete(sessionId)
    if (!this.deps.compact || s.kind !== 'lesson' || !s.sdkSessionId) return
    // After a failed attempt, wait for the next step rather than paying for it every turn.
    if (stepped) this.compactFailed.delete(sessionId)
    if (this.compactFailed.has(sessionId) || !shouldCompact(s, stepped)) return
    let notes: string
    try {
      notes = (await this.deps.compact(sessionId, signal, onActivity)).trim()
    } catch {
      this.compactFailed.add(sessionId)
      return
    }
    if (!notes || signal.aborted) return
    // The last few messages stay word for word after the notes.
    const upToSeq = notesUpTo(repo.listMessages(sessionId))
    repo.updateSession(
      sessionId,
      { notes, notesSeq: upToSeq, sdkSessionId: null, contextTokens: null, contextBase: null },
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
function formatProblemAnswer(
  p: Problem,
  a: Answer,
  graded: Verdict | null,
  codeLines: string[] | null = null
): string {
  const what = a.dontKnow
    ? "I don't know"
    : a.choiceIndex !== undefined
      ? (p.options?.[a.choiceIndex] ?? '')
      : a.code !== undefined
        ? '(code, below)'
        : (a.latex ?? a.text ?? (a.photoPaths?.length ? '(photos of his working, attached)' : ''))
  const lines = [`His answer to problem ${p.seq}: ${what}`, ...(codeLines ?? codeAnswerLines(a))]
  if (a.confidence !== undefined) lines.push(`Confidence: ${a.confidence}%`)
  if (a.thinking?.trim()) lines.push(`His thinking: ${a.thinking.trim()}`)
  if (p.hints.length) lines.push(`Hints he had: levels ${p.hints.map((h) => h.level).join(', ')}`)
  if (graded === 'correct') lines.push('Graded: correct')
  else if (graded === 'incorrect') lines.push('Graded: incorrect')
  else lines.push('Graded: not automatically; judge it yourself')
  lines.push('Now call problem_verdict.')
  return lines.join('\n')
}

/**
 * What a practice on a copy of his finished project is told at its start (12-16 design,
 * "Practice"): the copy's outline, and the two kinds of problem it is for.
 */
function practiceCopyBlock(outline: string, language: string): string {
  return [
    `He practises on a copy of his own finished ${language} project; the original is never changed. Its files:`,
    outline,
    'Pose each problem as a code problem on one of these files: code.file names it, and code.io_tests say when it is done. Either plant 2 to 4 bugs: put the whole file, with the bugs in it, in code.starter, which replaces that file in his copy. Or ask for a small feature with no starter, so he works on the file as it is.'
  ].join('\n')
}

/** A reply that handed over the answer on a local model: undone, and the turn runs again. */
/** What a held turn (a project on a local model) shows of its reply, kept until it is checked. */
const HELD_KINDS = new Set<TurnUpdate['kind']>([
  'text-delta',
  'message',
  'check',
  'page',
  'demo',
  'plan',
  'phase'
])

class GaveAwayError extends Error {
  constructor() {
    super('The reply gave the answer away.')
  }
}

/**
 * The few lines a local model gets each project turn (v0.3.0 §4), kept under 100 tokens. The
 * firmer one follows a reply that handed over the answer.
 */
export function weakReminder(piece: string | null, firmer: boolean): string {
  return [
    '[Reminder for this turn]',
    ...(piece ? [`The piece he is building now: "${piece}".`] : []),
    'He writes the part that carries the idea himself. Give questions, hints and small fragments.',
    firmer
      ? 'Your last try showed a working answer and was not sent. Include no code that solves this piece, not even as an example.'
      : 'Never give him the finished code or answer for this piece.'
  ].join('\n')
}

const FENCED = /```[^\n]*\n([\s\S]*?)```/g

/** The contents of a reply's fenced code blocks. */
export function codeBlocks(markdown: string): string[] {
  return [...markdown.matchAll(FENCED)].map((m) => m[1]).filter((b) => b.trim())
}

/** The reply with the given blocks replaced by a note that the answer was folded away. */
export function foldBlocks(markdown: string, blocks: string[], note: string): string {
  return markdown.replace(FENCED, (whole, body: string) =>
    blocks.includes(body) ? `> ${note}` : whole
  )
}
