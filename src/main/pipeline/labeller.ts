/**
 * The labeller slot: gives questions their syllabus topic. One implementation now (the paid
 * model through the learner's chosen backend); Apple's on-device model and a local model on
 * Windows can fill the same slot later.
 */
import type { ModelBackend } from '../engine/model-backend'
import {
  batchItems,
  parseLabels,
  SNIPPET_MAX,
  type LabelItem,
  type TopicRef
} from '../../core/pipeline/labels'
import labelPrompt from '../engine/prompts/label-topics.md?raw'
import { tMain } from '../language/i18n'

export interface Labeller {
  readonly name: 'paid' | 'apple' | 'local'
  /** Item id → topic code, for the items it could label. */
  label(items: LabelItem[], topics: TopicRef[], signal?: AbortSignal): Promise<Map<string, string>>
}

export const LABEL_MODEL = 'haiku'

/** Labels through the paid model: one toolless request per batch, snippets cut to 600 chars. */
export class PaidLabeller implements Labeller {
  readonly name = 'paid' as const

  constructor(private readonly deps: { backend: ModelBackend; model?: string }) {}

  async label(
    items: LabelItem[],
    topics: TopicRef[],
    signal?: AbortSignal
  ): Promise<Map<string, string>> {
    const codes = topics.map((t) => t.code)
    const syllabus = topics.map((t) => `${t.code}: ${t.name}`).join('\n')
    const out = new Map<string, string>()
    for (const batch of batchItems(items)) {
      signal?.throwIfAborted()
      const questions = batch
        .map((i) => `${i.id}: ${i.snippet.replace(/\s+/g, ' ').trim().slice(0, SNIPPET_MAX)}`)
        .join('\n')
      let reply = ''
      await this.deps.backend.runTurn({
        systemPrompt: labelPrompt,
        job: { kind: 'file-label', label: tMain('main.engine.papers.job_label') },
        text: `Syllabus topics:\n${syllabus}\n\nQuestions:\n${questions}`,
        images: [],
        resumeId: null,
        model: this.deps.model ?? LABEL_MODEL,
        effort: 'low',
        toolless: true,
        signal,
        onText: (d) => {
          reply += d
        },
        onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
      })
      const found = parseLabels(
        reply,
        batch.map((i) => i.id),
        codes
      )
      for (const [id, code] of found) out.set(id, code)
    }
    signal?.throwIfAborted()
    return out
  }
}
