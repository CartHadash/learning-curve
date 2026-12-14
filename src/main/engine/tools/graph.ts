/** The graph tool family: search_graph looks up ideas from his earlier lessons and files. */
import type { ToolResult } from '../model-backend'
import { ENOUGH_LOOKUPS, MAX_LIBRARY_CALLS, type LookupBudget } from './budget'

/** His knowledge graph: ideas from earlier lessons and files, with where each came from. */
export interface GraphLookup {
  search(query: string, limit: number): Array<{ id: number; text: string; from: string[] }>
}

/** Ideas from his graph, one per line, with the lessons or files they came from. */
export function formatIdeas(ideas: Array<{ text: string; from: string[] }>): string {
  return ideas
    .map((i) => `- ${i.text}${i.from.length ? ` (from: ${i.from.join('; ')})` : ''}`)
    .join('\n')
}

/** Answers search_graph for one turn. */
export function graphAnswerer(
  graph: GraphLookup | undefined,
  budget: LookupBudget
): (query: string, limit?: number) => ToolResult {
  return (query, limit = 8) => {
    if (!graph) return { text: 'He has no notes yet. Carry on without them.' }
    if (++budget.calls > MAX_LIBRARY_CALLS) return { text: ENOUGH_LOOKUPS }
    const found = graph.search(query, limit)
    return { text: found.length ? formatIdeas(found) : 'No ideas in his notes match that.' }
  }
}
