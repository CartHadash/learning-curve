/**
 * Writes compact notes on a long lesson (study tools design §4), so it can continue in a fresh
 * conversation that costs far less of his usage per turn. One toolless Haiku call over the
 * earlier notes, the plan and the transcript since.
 */
import type { SessionsRepo } from '../db/sessions-repo'
import type { ModelBackend } from './model-backend'
import { buildReplay } from '../../core/engine/replay'
import { displayTitle } from '../../core/lesson/lesson-name'
import compactPrompt from './prompts/compact.md?raw'
import { tMain } from '../language/i18n'

export const COMPACT_MODEL = 'haiku'
const MAX_NOTES = 12_000

export class LessonCompactor {
  constructor(
    private readonly deps: { repo: SessionsRepo; backend: ModelBackend; systemPrompt?: string }
  ) {}

  /** `onActivity` hears every sign of life from the model, for the stall watch. */
  async notes(sessionId: string, signal: AbortSignal, onActivity?: () => void): Promise<string> {
    const { repo, backend } = this.deps
    const s = repo.getSession(sessionId)
    if (!s) throw new Error('No such lesson.')
    const plan = (s.plan ?? [])
      .map(
        (n) =>
          `- ${n.title}${n.status === 'current' ? ' (current)' : n.status === 'done' ? ' (done)' : ''}`
      )
      .join('\n')
    const transcript = buildReplay(
      repo.listMessages(sessionId),
      repo.listChecks(sessionId),
      '(nothing yet: write the notes now)',
      [],
      s.notes ? { text: s.notes, upToSeq: s.notesSeq ?? 0 } : null
    )
    let reply = ''
    await backend.runTurn({
      systemPrompt: this.deps.systemPrompt ?? compactPrompt,
      job: {
        kind: 'compact',
        label: tMain('main.engine.compact.job', { title: displayTitle(s) }),
        sessionId
      },
      text: [`Lesson goal: ${s.goal}`, '', 'Plan:', plan || '(no plan yet)', '', transcript].join(
        '\n'
      ),
      images: [],
      resumeId: null,
      model: COMPACT_MODEL,
      toolless: true,
      signal,
      onActivity,
      onText: (d) => {
        onActivity?.()
        reply += d
      },
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    const notes = reply.trim()
    if (notes.length < 40) throw new Error('The notes came back empty.')
    return notes.slice(0, MAX_NOTES)
  }
}
