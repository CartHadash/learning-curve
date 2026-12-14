/**
 * A one-page summary sheet of a lesson, made only when he asks (study tools design §6). One toolless
 * call on the lesson's own model over its notes and transcript; making it again replaces it.
 */
import type { SessionsRepo } from '../db/sessions-repo'
import type { ModelBackend } from './model-backend'
import type { LessonSheet } from '../../core/types'
import { buildReplay } from '../../core/engine/replay'
import { displayTitle } from '../../core/lesson/lesson-name'
import sheetPrompt from './prompts/sheet.md?raw'
import { tMain } from '../language/i18n'

export class SheetMaker {
  constructor(
    private readonly deps: { repo: SessionsRepo; backend: ModelBackend; systemPrompt?: string }
  ) {}

  async make(sessionId: string): Promise<LessonSheet> {
    const { repo, backend } = this.deps
    const s = repo.getSession(sessionId)
    if (!s) throw new Error(tMain('main.engine.sheet.no_lesson'))
    const plan = (s.plan ?? []).map((n) => `- ${n.title}`).join('\n')
    const transcript = buildReplay(
      repo.listMessages(sessionId),
      repo.listChecks(sessionId),
      '(the lesson so far: write the sheet now)',
      [],
      s.notes ? { text: s.notes, upToSeq: s.notesSeq ?? 0 } : null
    )
    let reply = ''
    await backend.runTurn({
      systemPrompt: this.deps.systemPrompt ?? sheetPrompt,
      job: {
        kind: 'sheet',
        label: tMain('main.engine.sheet.job', { title: displayTitle(s) }),
        sessionId
      },
      text: [`Lesson goal: ${s.goal}`, '', 'Plan:', plan || '(no plan)', '', transcript].join('\n'),
      images: [],
      resumeId: null,
      model: s.model,
      toolless: true,
      onText: (d) => (reply += d),
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    const markdown = reply.trim()
    if (markdown.length < 10) throw new Error(tMain('main.engine.sheet.empty'))
    return repo.saveSheet(sessionId, markdown)
  }
}
