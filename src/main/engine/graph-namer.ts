/**
 * Naming the ideas in the graph (graph conciseness 2026-12-03): Haiku reads the unnamed ideas and
 * next ideas, 80 at a time, and replies with names. Runs at launch after the catch-up. Each idea is
 * offered once (leftovers 2026-12-03); the first full pass also shortens notes that are too long.
 */
import type { GraphRepo } from '../db/graph-repo'
import type { ModelBackend } from './model-backend'
import { parseNames } from '../../core/graph/naming'
import namePrompt from './prompts/name.md?raw'
import { tMain } from '../language/i18n'

export const NAME_MODEL = 'haiku'
/** Items per call, so each reply stays short and checkable. */
const BATCH = 80

type Item =
  | { kind: 'idea'; id: number; text: string }
  | { kind: 'next'; id: number; text: string }
  | { kind: 'note'; id: number; text: string }

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

export class GraphNamer {
  constructor(
    private readonly deps: { graph: GraphRepo; backend: ModelBackend; systemPrompt?: string }
  ) {}

  /**
   * Names everything that needs it. Each reply is written as it comes back; a failed call or an
   * unreadable reply throws and leaves the backfill to run again at the next launch. Names the
   * reply leaves out or makes too long are skipped: those ideas keep their fallback label.
   */
  async backfill(): Promise<void> {
    const { graph } = this.deps
    const { ideas, next } = graph.unnamed()
    // Long notes only needed shortening once, from before notes had a limit.
    const notes = graph.namesDone() ? [] : graph.longNotes()
    const labelOf = new Map(graph.allIdeas().map((p) => [p.id, p.name || p.text]))
    const items: Item[] = [
      ...ideas.map((p) => ({ kind: 'idea' as const, id: p.id, text: oneLine(p.text) })),
      ...next.map((n) => ({ kind: 'next' as const, id: n.id, text: oneLine(n.text) })),
      ...notes.map((c) => ({
        kind: 'note' as const,
        id: c.id,
        text: `${c.premiseIds.map((i) => oneLine(labelOf.get(i) ?? '')).join(' + ')} → ${oneLine(
          labelOf.get(c.conclusionId) ?? ''
        )}: ${oneLine(c.note ?? '')}`
      }))
    ]
    for (let i = 0; i < items.length; i += BATCH) {
      const batch = items.slice(i, i + BATCH)
      const ids = (k: Item['kind']): Set<number> =>
        new Set(batch.filter((b) => b.kind === k).map((b) => b.id))
      const reply = await this.ask(text(batch))
      const parsed = parseNames(reply, ids('idea'), ids('next'), ids('note'))
      if (!parsed.ok) throw new Error(parsed.error)
      graph.applyNames(parsed.value)
      graph.markNameTried([...ids('idea')], [...ids('next')])
    }
    if (!graph.namesDone()) graph.markNamesDone()
  }

  private async ask(text: string): Promise<string> {
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: this.deps.systemPrompt ?? namePrompt,
      job: { kind: 'name', label: tMain('main.engine.graph.job_name') },
      text,
      images: [],
      resumeId: null,
      model: NAME_MODEL,
      effort: 'low',
      toolless: true,
      onText: (d) => (reply += d),
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return reply
  }
}

/** One batch as the namer reads it: each list by id, left out when empty. */
function text(batch: Item[]): string {
  const part = (kind: Item['kind'], title: string): string[] => {
    const lines = batch.filter((b) => b.kind === kind).map((b) => `${b.id}: ${b.text}`)
    return lines.length ? [title, ...lines, ''] : []
  }
  return [
    ...part('idea', 'Ideas to name:'),
    ...part('next', 'Next ideas to name:'),
    ...part('note', 'Link notes to shorten (premises → conclusion: note):')
  ]
    .join('\n')
    .trim()
}
