import type { SessionView } from '../../../shared/ipc'

/**
 * A lesson as the screen needs it, with every list present. A main process older than the
 * window (in development the two can be out of step) leaves newer parts out; filling them in
 * keeps the lesson readable instead of crashing the screen.
 */
export function completeView(v: unknown): SessionView {
  const r = v as Partial<SessionView>
  return {
    ...(r as SessionView),
    messages: r.messages ?? [],
    checks: r.checks ?? [],
    sideThreads: r.sideThreads ?? [],
    demos: r.demos ?? [],
    sources: r.sources ?? [],
    pageRefs: r.pageRefs ?? [],
    graphRun: r.graphRun ?? null,
    problems: r.problems ?? [],
    project: r.project ?? null
  }
}
