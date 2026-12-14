/**
 * The practice side of a turn: answers practice tool calls, builds the practice header, and
 * snapshots the open problem so a failed turn can be undone. The model solution leaves here
 * only through `toView`, which hides it until the problem has ended.
 */
import type { PracticeRepo } from '../db/practice-repo'
import type { ReviewsRepo } from '../db/reviews-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { ToolContext, ValidatedCall } from '../../core/engine/validate-tools'
import { owedRetests, practiceHeader, practiceStage, toView } from '../../core/practice/arc'
import type { Problem } from '../../core/practice/types'
import type { Session } from '../../core/types'
import type { TurnUpdate } from '../../shared/ipc'
import practicePrompt from './prompts/practice.md?raw'
import { withWriting } from './writing'
import { tMain } from '../language/i18n'
import { LANGUAGES, RESOURCES } from '../../shared/i18n'

/** The message he sends when he ends a session himself (also how that is remembered). */
/** What he says when he ends practice, in the language of that moment. */
export const endText = (): string => tMain('main.engine.practice.end_text')
/** Every language's wording, so an ending written before a switch still counts. */
const END_TEXTS: ReadonlySet<string> = new Set(
  LANGUAGES.map((l) => RESOURCES[l.id].translation.main.engine.practice.end_text)
)

export class PracticeTools {
  readonly systemPrompt: string

  constructor(
    private readonly deps: {
      practice: PracticeRepo
      sessions: SessionsRepo
      emit: (u: TurnUpdate) => void
      /** The texts of graph ideas, by id. */
      ideas: (ids: number[]) => Array<{ id: number; text: string }>
      systemPrompt?: string
      /** Review schedules: every verdict reschedules the ideas its problem tested. */
      reviews?: ReviewsRepo
      /** Today on his Mac, YYYY-MM-DD. */
      today?: () => string
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? withWriting(practicePrompt)
  }

  private today(): string {
    if (this.deps.today) return this.deps.today()
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  /** The problems store, for the runner's own reads and writes. */
  get repo(): PracticeRepo {
    return this.deps.practice
  }

  /** Whether his latest message ended the session. */
  heEnded(sessionId: string): boolean {
    const last = this.deps.sessions
      .listMessages(sessionId)
      .filter((m) => m.role === 'learner')
      .at(-1)
    return !!last && END_TEXTS.has(last.markdown)
  }

  header(session: Session): string {
    const problems = this.deps.practice.listProblems(session.id)
    const h = practiceHeader(session, problems, this.deps.ideas(session.targets))
    return this.heEnded(session.id)
      ? `${h}\nHe has ended the session: call practice_done now, listing any retests still owed as for next time.`
      : h
  }

  context(
    sessionId: string,
    turn: { hintAsked?: boolean; hintsThisTurn?: number } = {}
  ): NonNullable<ToolContext['practice']> {
    const problems = this.deps.practice.listProblems(sessionId)
    const session = this.deps.sessions.getSession(sessionId)
    // Counted like the header: an idea deleted from the graph mid-review drops out of it.
    const review = session?.review
      ? { targets: this.deps.ideas(session.targets).length }
      : undefined
    return {
      open: problems.find((p) => !p.endedAt) ?? null,
      owed: review ? [] : owedRetests(problems).map((p) => ({ id: p.id, seq: p.seq })),
      heEnded: this.heEnded(sessionId),
      hintAsked: turn.hintAsked ?? false,
      hintsThisTurn: turn.hintsThisTurn ?? 0,
      stage: practiceStage(problems, review),
      review: !!review,
      done: this.deps.sessions.getSession(sessionId)?.phase === 'done'
    }
  }

  /** The open problem as it is before a turn, so a failed turn can put it back. */
  snapshot(sessionId: string): Problem | null {
    return this.deps.practice.openProblem(sessionId)
  }

  rollback(sessionId: string, seq: number, before: Problem | null): void {
    this.deps.practice.rollbackTo(sessionId, seq)
    if (before) {
      this.deps.practice.restore(before)
      this.emitProblem(before.id)
    }
  }

  emitProblem(problemId: string): void {
    const p = this.deps.practice.get(problemId)
    if (p) this.deps.emit({ sessionId: p.sessionId, kind: 'problem', data: toView(p) })
  }

  /** Applies one validated practice tool call; `posed` ends what he sees of the turn. */
  handle(
    sessionId: string,
    messageSeq: number,
    call: ValidatedCall
  ): { text: string; posed?: boolean } {
    const { practice, sessions, emit } = this.deps
    switch (call.name) {
      case 'pose_problem': {
        // The model names a retest by its number; the store keeps the problem's id.
        const retestOf =
          call.args.retestOf === undefined
            ? undefined
            : practice.listProblems(sessionId).find((p) => p.seq === call.args.retestOf)?.id
        const p = practice.addProblem(sessionId, messageSeq, { ...call.args, retestOf })
        this.emitProblem(p.id)
        return { text: 'Problem shown. End your turn and wait for his answer.', posed: true }
      }
      case 'give_hint': {
        const open = practice.openProblem(sessionId)!
        practice.addHint(open.id, call.args.level, call.args.text)
        this.emitProblem(open.id)
        return { text: 'Hint shown under the problem. End your turn.', posed: true }
      }
      case 'problem_verdict': {
        const open = practice.openProblem(sessionId)!
        practice.endProblem(open.id, call.args.verdict, {
          firstBreak: call.args.firstBreak,
          whatWorked: call.args.whatWorked
        })
        // Only the session's own ideas move: Claude's tags on a typed topic, or a neighbouring
        // idea in a review, are guesses and would reschedule ideas he wasn't asked about.
        const own = sessions.getSession(sessionId)?.targets ?? []
        const ids = open.targetIds.filter((id) => own.includes(id))
        if (ids.length) this.deps.reviews?.record(ids, call.args.verdict, this.today())
        this.emitProblem(open.id)
        return {
          text: 'Verdict recorded; he can now see your model solution. Keep any teaching short, then wait: he asks for the next problem.'
        }
      }
      case 'practice_done': {
        sessions.updateSession(sessionId, { phase: 'done' })
        emit({
          sessionId,
          kind: 'message',
          data: sessions.appendMessage(sessionId, 'note', call.args.summary)
        })
        emit({ sessionId, kind: 'phase', data: sessions.getSession(sessionId) })
        return { text: 'Practice finished.' }
      }
      default:
        throw new Error(`${call.name} is not a practice tool`)
    }
  }
}
