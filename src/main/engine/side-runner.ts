/**
 * Answers side questions: a separate, short, toolless call on the cheaper model, so asking about a
 * passage never changes the lesson itself. The teacher hears about the exchange on its next turn.
 */
import type { SessionsRepo } from '../db/sessions-repo'
import type { ModelBackend } from './model-backend'
import { BackendError, failureText } from './model-backend'
import { buildSideContext } from '../../core/engine/side-notes'
import type { ErrorCode } from '../../core/engine/errors'
import type { TurnUpdate } from '../../shared/ipc'
import sidePrompt from './prompts/side.md?raw'
import { withWriting } from './writing'
import { withPersona, type Persona } from '../../core/personas/persona'
import { tMain } from '../language/i18n'

export const SIDE_MODEL = 'haiku'

/** Side questions have no Retry button: asking again is the fix. */
function sideErrorMessage(code: ErrorCode): string {
  switch (code) {
    case 'signed-out':
      return tMain('main.engine.side.signed_out')
    case 'quota':
      return tMain('main.engine.side.quota')
    case 'busy':
      return tMain('main.engine.side.busy')
    case 'network':
      return tMain('main.engine.side.network')
    case 'stopped':
      return tMain('main.engine.side.stopped')
    default:
      return tMain('main.engine.side.other')
  }
}

export interface AskSide {
  sessionId: string
  /** Continue this thread; a new thread is started when absent. */
  threadId?: string
  anchorSeq: number
  quote: string
  question: string
}

export class SideRunner {
  private readonly busy = new Set<string>()
  private readonly systemPrompt: string

  constructor(
    private readonly deps: {
      repo: SessionsRepo
      backend: ModelBackend
      emit: (u: TurnUpdate) => void
      systemPrompt?: string
      /** Side questions answer in the lesson's persona (tutor personas design 2026-12-03). */
      personas?: { resolve(id: string | null): { persona: Persona } }
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? withWriting(sidePrompt)
  }

  async ask(a: AskSide): Promise<void> {
    const { repo, backend } = this.deps
    const session = repo.getSession(a.sessionId)
    if (!session) throw new Error(tMain('main.engine.side.lesson_not_found'))
    let thread = a.threadId ? repo.getSideThread(a.threadId) : null
    if (a.threadId && (!thread || thread.sessionId !== a.sessionId))
      throw new Error(tMain('main.engine.side.gone'))
    if (!thread) thread = repo.createSideThread(a.sessionId, a.anchorSeq, a.quote)
    if (this.busy.has(thread.id)) throw new Error(tMain('main.engine.side.wait'))

    const history = thread.exchanges
      .filter((e) => e.status === 'done')
      .map(({ question, answer }) => ({ question, answer }))
    const exchange = repo.addExchange(thread.id, a.question)
    const emitThread = (): void =>
      this.deps.emit({ sessionId: a.sessionId, kind: 'side', data: repo.getSideThread(thread.id) })
    emitThread()

    const lessonText = repo
      .listMessages(a.sessionId)
      .filter((m) => m.role === 'teacher')
      .map((m) => m.markdown)
      .join('\n\n')
    const text = buildSideContext({
      goal: session.goal,
      planTitles: (session.plan ?? []).map((n) => n.title),
      lessonText,
      openCheck: repo.pendingCheck(a.sessionId)?.prompt ?? null,
      quote: thread.quote,
      history,
      question: a.question
    })

    const persona = this.deps.personas?.resolve(session.persona ?? null).persona
    this.busy.add(thread.id)
    let answer = ''
    try {
      await backend.runTurn({
        systemPrompt: persona ? withPersona(this.systemPrompt, persona, 'side') : this.systemPrompt,
        job: { kind: 'side', label: tMain('main.engine.side.job') },
        text,
        images: [],
        resumeId: null,
        model: SIDE_MODEL,
        toolless: true,
        onText: (delta) => {
          answer += delta
          repo.updateExchange(exchange.id, { answer })
          this.deps.emit({
            sessionId: a.sessionId,
            kind: 'side-delta',
            data: { threadId: thread.id, exchangeId: exchange.id, answer }
          })
        },
        onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
      })
      repo.updateExchange(exchange.id, { answer: answer.trim(), status: 'done' })
    } catch (e) {
      // Another provider's own sentence when it has one; else the side panel's short fix.
      const shown = e instanceof BackendError ? e.shown : undefined
      repo.updateExchange(exchange.id, {
        answer: shown || sideErrorMessage(failureText(e).code),
        status: 'error'
      })
    } finally {
      this.busy.delete(thread.id)
      emitThread()
    }
  }
}
