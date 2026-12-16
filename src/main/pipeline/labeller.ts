/**
 * The labeller slot: gives questions their syllabus topic. Apple's on-device model fills it first
 * when it is on (apple-labeller.ts), the paid model through the learner's chosen backend
 * otherwise; a local model on Windows can fill the same slot later.
 */
import type { ModelBackend } from '../engine/model-backend'
import {
  batchItems,
  parseLabels,
  SNIPPET_MAX,
  type LabelItem,
  type TopicRef
} from '../../core/pipeline/labels'
import type { LabellerName } from '../../core/pipeline/types'
import labelPrompt from '../engine/prompts/label-topics.md?raw'
import { tMain } from '../language/i18n'

export type { LabellerName }

/** The topics given (item id → topic code, for the items it could label) and who gave them. */
export interface Labelled {
  by: LabellerName
  labels: Map<string, string>
}

export interface Labeller {
  readonly name: LabellerName
  /** True when labelling now costs nothing, so there is no need to ask him first. */
  free?(): Promise<boolean>
  /**
   * With `paidAllowed` false, a labeller that would have to fall back on the paid model throws
   * `PaidNotAllowed` instead, so the job can wait for his yes.
   */
  label(
    items: LabelItem[],
    topics: TopicRef[],
    signal?: AbortSignal,
    paidAllowed?: boolean
  ): Promise<Labelled>
}

/** The free model could not label, and the paid one may not be used without asking him. */
export class PaidNotAllowed extends Error {
  constructor() {
    super('The paid model needs his yes first.')
    this.name = 'PaidNotAllowed'
  }
}

export const LABEL_MODEL = 'haiku'

/** Labels through the paid model: one toolless request per batch, snippets cut to 600 chars. */
export class PaidLabeller implements Labeller {
  readonly name = 'paid' as const

  constructor(private readonly deps: { backend: ModelBackend; model?: string }) {}

  async label(items: LabelItem[], topics: TopicRef[], signal?: AbortSignal): Promise<Labelled> {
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
    return { by: 'paid', labels: out }
  }
}
