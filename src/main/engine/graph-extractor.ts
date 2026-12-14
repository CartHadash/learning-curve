/**
 * After a lesson, pulls the ideas it taught into the knowledge graph: one toolless Haiku call,
 * shown the lesson and the existing ideas most like it, whose json reply is checked and merged in
 * one transaction. Runs in the background; a failure is recorded with a plain message and never
 * touches the lesson.
 */
import type { GraphRepo } from '../db/graph-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { ModelBackend } from './model-backend'
import { failureText } from './model-backend'
import { parseExtraction } from '../../core/graph/extraction'
import { lessonText } from '../../core/graph/lesson-text'
import { fileParts } from '../../core/graph/file-text'
import type { GraphRun, NextIdea, Proposition, Source } from '../../core/graph/types'
import extractPrompt from './prompts/extract.md?raw'
import { tMain } from '../language/i18n'

export const EXTRACT_MODEL = 'haiku'
/** Ideas already in the graph shown to the extractor so it can reuse them. */
const SHOWN = 30
/** Suggested next ideas shown, so a lesson that teaches one can say so. */
const NEXT_SHOWN = 20
/** Tags shown, so the extractor reuses them. */
const TAGS_SHOWN = 30
const LEFT_MID_WAY_MINUTES = 10
/** A lesson touched this recently may still be open; catch-up leaves it alone. */
const STILL_OPEN_MINUTES = 30

export interface GraphUpdate {
  kind: 'run'
  run: GraphRun
}

export class GraphExtractor {
  private readonly running = new Map<string, Promise<GraphRun>>()
  private readonly systemPrompt: string

  constructor(
    private readonly deps: {
      graph: GraphRepo
      sessions: SessionsRepo
      backend: ModelBackend
      emit: (u: GraphUpdate) => void
      systemPrompt?: string
      /** His library index, for adding a file's ideas. */
      library?: {
        getFile(fileId: number): { name: string; status: string; pages: number | null } | null
        readPages(fileId: number, pages: number[]): Array<{ page: number; text: string }>
      }
    }
  ) {
    this.systemPrompt = deps.systemPrompt ?? extractPrompt
  }

  /** Called when a lesson ends: extracts it unless he has switched this off. */
  afterLesson(sessionId: string): Promise<GraphRun> | null {
    if (!this.deps.graph.autoExtract()) return null
    return this.extractSession(sessionId)
  }

  /**
   * Lessons he left mid-way still taught something: any that ran 10 minutes or more, with at
   * least 2 answered checks and no extraction yet, are extracted one at a time. A lesson read
   * before its last messages (read while still open, then taught more) is read again once he
   * has left it (graph conciseness 2026-12-03); a failed reading waits for Retry.
   */
  async catchUp(): Promise<void> {
    const { graph, sessions } = this.deps
    if (!graph.autoExtract()) return
    const since = Date.parse(graph.graphStart() ?? new Date().toISOString())
    for (const s of sessions.listSessions()) {
      const updated = Date.parse(s.updatedAt)
      const left = Date.now() - updated >= STILL_OPEN_MINUTES * 60_000
      const run = graph.getRun('session', s.id)
      if (run) {
        // A lesson's messages are read only when it could be re-read at all.
        if (!left || run.status !== 'done' || run.upto == null) continue
        const newest = sessions.listMessages(s.id).at(-1)?.seq ?? 0
        if (run.upto < newest) await this.extractSession(s.id)
        continue
      }
      // Older than the graph itself, or touched recently enough that he may still be in it.
      if (updated < since || !left) continue
      const minutes = (updated - Date.parse(s.createdAt)) / 60_000
      const answered = sessions
        .listChecks(s.id)
        .filter((c) => c.answer && !c.answer.skipped && c.kind !== 'question').length
      if (minutes >= LEFT_MID_WAY_MINUTES && answered >= 2) await this.extractSession(s.id)
    }
  }

  /** Lessons not yet in the graph (any age), which he can add on request. */
  private lessonsNotInGraph(): string[] {
    const { graph, sessions } = this.deps
    return sessions
      .listSessions()
      .filter(
        (s) =>
          s.kind === 'lesson' &&
          graph.getRun('session', s.id)?.status !== 'done' &&
          sessions.listMessages(s.id).some((m) => m.role === 'teacher' && m.markdown.trim())
      )
      .map((s) => s.id)
  }

  /** How many earlier lessons could still be added to the graph. */
  earlierLessons(): number {
    return this.lessonsNotInGraph().length
  }

  /** Adds every lesson not yet in the graph, one at a time (one Haiku call each). */
  async addEarlierLessons(): Promise<void> {
    for (const id of this.lessonsNotInGraph()) await this.extractSession(id)
  }

  /** Extracts one lesson; a lesson already extracted is left alone. */
  extractSession(sessionId: string): Promise<GraphRun> {
    const { graph, sessions } = this.deps
    const session = sessions.getSession(sessionId)
    if (!session) return Promise.reject(new Error(tMain('main.engine.graph.lesson_gone')))
    const messages = sessions.listMessages(sessionId)
    const lastSeq = messages.at(-1)?.seq ?? 0
    // Done, and nothing taught since: leave it. A lesson extracted while still open goes again.
    const done = graph.getRun('session', sessionId)
    if (done?.status === 'done' && (done.upto ?? Infinity) >= lastSeq) return Promise.resolve(done)
    // What the lesson was about: its goal, plan and closing summary, then its latest teaching.
    const taught = messages
      .filter((m) => m.role === 'note' || m.role === 'teacher')
      .slice(-6)
      .map((m) => m.markdown)
    const query = [session.goal, ...(session.plan ?? []).map((n) => n.title), ...taught].join(' ')
    const text = lessonText({
      session,
      messages,
      checks: sessions.listChecks(sessionId)
    })
    return this.run({ kind: 'session', sourceId: sessionId }, [text], query, lastSeq)
  }

  /**
   * Adds a library file's ideas: its text in parts of 24,000 characters, at most 6, one call
   * each, merged as each part comes back. Says how many pages had no text to read.
   */
  async addFile(
    fileId: number
  ): Promise<{ run: GraphRun; skippedPages: number; already: boolean }> {
    const done = this.deps.graph.getRun('file', String(fileId))
    if (done?.status === 'done') return { run: done, skippedPages: 0, already: true }
    const file = this.deps.library?.getFile(fileId)
    if (!file) throw new Error(tMain('main.engine.files.gone'))
    if (file.status !== 'indexed' || !file.pages)
      throw new Error(tMain('main.engine.files.not_read', { name: file.name }))
    const pages = this.deps.library!.readPages(
      fileId,
      Array.from({ length: file.pages }, (_, i) => i + 1)
    )
    const { parts } = fileParts(pages)
    // Pages the library found no text on are not stored at all, so count them from the total.
    const skipped = file.pages - pages.filter((p) => p.text.trim()).length
    const texts = parts.map((t) => `Document: ${file.name}\n\n${t}`)
    const run = await this.run({ kind: 'file', sourceId: String(fileId) }, texts, file.name)
    return { run, skippedPages: skipped, already: false }
  }

  private run(
    source: Source,
    texts: string[],
    query: string,
    upto: number | null = null
  ): Promise<GraphRun> {
    const key = `${source.kind}:${source.sourceId}`
    const busy = this.running.get(key)
    if (busy) return busy
    const p = this.extract(source, texts, query, upto).finally(() => this.running.delete(key))
    this.running.set(key, p)
    return p
  }

  private async extract(
    source: Source,
    texts: string[],
    query: string,
    upto: number | null
  ): Promise<GraphRun> {
    const { graph } = this.deps
    graph.startRun(source.kind, source.sourceId)
    this.emitRun(source)
    const total = { added: 0, reused: 0 }
    try {
      for (const text of texts) {
        // Each part sees the graph as the earlier parts left it, so it can reuse their ideas.
        // A lesson read before shows every idea it already added, so a later reading adds to
        // that count instead of starting from zero (2026-12-06: a lesson worth ~5 reached 8).
        const own = source.kind === 'session' ? graph.fromSource('session', source.sourceId) : []
        const ownIds = new Set(own.map((p) => p.id))
        const shown = graph
          .search(`${query} ${text.slice(0, 2000)}`, SHOWN)
          .filter((p) => !ownIds.has(p.id))
        const pending = graph.nextIdeas(NEXT_SHOWN)
        const reply = await this.ask(
          [text, ownBlock(own), shownBlock(shown), contextBlock(graph, pending)]
            .filter(Boolean)
            .join('\n\n')
        )
        const parsed = parseExtraction(
          reply,
          new Set([...ownIds, ...shown.map((p) => p.id)]),
          new Set(pending.map((n) => n.id))
        )
        if (!parsed.ok) throw new Error(parsed.error)
        if (this.gone(source)) return this.forget(source)
        const counts = graph.merge(parsed.value, source)
        total.added += counts.added
        total.reused += counts.reused
      }
      graph.finishRun(source.kind, source.sourceId, total, upto)
    } catch (e) {
      if (this.gone(source)) return this.forget(source)
      graph.failRun(source.kind, source.sourceId, failureText(e).text)
    }
    return this.emitRun(source)
  }

  /** A chat deleted while its ideas were being read (small fixes 2026-12-03). */
  private gone(source: Source): boolean {
    return source.kind === 'session' && !this.deps.sessions.getSession(source.sourceId)
  }

  /** Drops what was read from a deleted chat and its run, so nothing links back to it. */
  private forget(source: Source): never {
    this.deps.graph.deleteRun(source.kind, source.sourceId)
    throw new Error(tMain('main.engine.graph.lesson_gone'))
  }

  /** One toolless extraction call; returns the reply text. */
  private async ask(text: string): Promise<string> {
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: this.systemPrompt,
      job: { kind: 'graph', label: tMain('main.engine.graph.job_extract') },
      text,
      images: [],
      resumeId: null,
      model: EXTRACT_MODEL,
      effort: 'low',
      toolless: true,
      onText: (delta) => {
        reply += delta
      },
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return reply
  }

  private emitRun(source: Source): GraphRun {
    const run = this.deps.graph.getRun(source.kind, source.sourceId)!
    this.deps.emit({ kind: 'run', run })
    return run
  }
}

// A name in brackets tells Claude the idea is named already, so it needn't name it again.
const ideaLine = (p: Proposition): string =>
  p.name ? `${p.id}: [${p.name}] ${p.text}` : `${p.id}: ${p.text}`

function shownBlock(shown: Proposition[]): string {
  if (!shown.length) return 'Ideas already in the graph that may be the same: none yet.'
  return `Ideas already in the graph that may be the same:\n${shown.map(ideaLine).join('\n')}`
}

/** What an earlier reading of this lesson added; empty (no block) on a first reading. */
function ownBlock(own: Proposition[]): string {
  if (!own.length) return ''
  const n = own.length === 1 ? '1 idea' : `${own.length} ideas`
  return `This lesson already added ${n} in an earlier reading:\n${own.map(ideaLine).join('\n')}`
}

/** The areas and tags already used, and the suggested next ideas not yet learned. */
function contextBlock(graph: GraphRepo, pending: NextIdea[]): string {
  const areas = graph.areas()
  const tags = graph.topTags(TAGS_SHOWN)
  return [
    `Areas in the graph: ${areas.length ? areas.map((a) => `${a.name} (${a.count})`).join(', ') : 'none yet'}`,
    `Tags in use: ${tags.length ? tags.join(', ') : 'none yet'}`,
    pending.length
      ? `Suggested next ideas not yet learned:\n${pending.map((n) => `${n.id}: ${n.text}`).join('\n')}`
      : 'Suggested next ideas not yet learned: none.'
  ].join('\n\n')
}
