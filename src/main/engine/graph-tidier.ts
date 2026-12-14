/**
 * The one-time tidy-up of the graph (knowledge graph design 2026-12-02): Sonnet reads the ideas
 * (80 at a time) and their links and says which become one general concept. Only a preview is
 * returned; nothing changes until he presses Apply, which calls `GraphRepo.applyTidy`.
 */
import type { GraphRepo } from '../db/graph-repo'
import type { ModelBackend } from './model-backend'
import { parseTidy, type TidyConcept, type TidyPreview } from '../../core/graph/tidy'
import type { Proposition } from '../../core/graph/types'
import tidyPrompt from './prompts/tidy.md?raw'
import { tMain } from '../language/i18n'

export const TIDY_MODEL = 'sonnet'
/** Ideas per call, so a big graph still fits and each reply stays checkable. */
const BATCH = 80

export class GraphTidier {
  constructor(
    private readonly deps: { graph: GraphRepo; backend: ModelBackend; systemPrompt?: string }
  ) {}

  async preview(): Promise<TidyPreview> {
    const { graph } = this.deps
    const ideas = graph.allIdeas()
    if (!ideas.length) throw new Error(tMain('main.engine.graph.nothing_to_tidy'))
    const links = graph.allLinks()
    const areas = graph.areas()
    const concepts: TidyConcept[] = []
    for (let i = 0; i < ideas.length; i += BATCH) {
      const batch = ideas.slice(i, i + BATCH)
      const ids = new Set(batch.map((p) => p.id))
      const inside = links.filter((l) => ids.has(l.source) && ids.has(l.target))
      const text = [
        'Ideas:',
        ...batch.map(line),
        '',
        inside.length
          ? `Links (premise → conclusion):\n${inside.map((l) => `${l.source} → ${l.target}`).join('\n')}`
          : 'Links: none.',
        '',
        `Areas in the graph: ${areas.length ? areas.map((a) => a.name).join(', ') : 'none yet'}`
      ].join('\n')
      const reply = await this.ask(text)
      const parsed = parseTidy(reply, ids, tMain)
      if (!parsed.ok) throw new Error(parsed.error)
      concepts.push(...parsed.value)
    }
    return { concepts, before: ideas.length }
  }

  private async ask(text: string): Promise<string> {
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: this.deps.systemPrompt ?? tidyPrompt,
      job: { kind: 'tidy', label: tMain('main.engine.graph.job_tidy') },
      text,
      images: [],
      resumeId: null,
      model: TIDY_MODEL,
      effort: 'medium',
      toolless: true,
      onText: (d) => (reply += d),
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return reply
  }
}

/** One idea as the tidier reads it: id, text, then what it already has. */
function line(p: Proposition): string {
  const extra = [
    p.example ? `example: ${p.example.replace(/\s+/g, ' ')}` : '',
    p.tag ? `tag: ${p.tag}` : ''
  ].filter(Boolean)
  return `${p.id}: ${p.text}${extra.length ? ` (${extra.join('; ')})` : ''}`
}
