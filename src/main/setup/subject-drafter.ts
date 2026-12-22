/**
 * Drafts the topic list of a new subject that no catalogue template covers (first-run setup design
 * 2026-12-04, §5): one short Haiku run per subject, one at a time. It works from Claude's own
 * knowledge or, when the person gave a syllabus file, from that file alone. A run that does not
 * end in save_topics changes nothing: the subject's page offers Try again, the next launch tries
 * once more (register-setup.ts), and he can always add topics by hand.
 */
import type { SubjectsRepo } from '../db/subjects-repo'
import type { ModelBackend, ToolResult, TurnImage } from '../engine/model-backend'
import { TOOL_SHAPES, saveTopicsShape, type ToolName } from '../../core/engine/tool-schemas'
import { formatPages, formatSearchResults, type Hit } from '../../core/library/format'
import { parsePageSpec } from '../../core/library/query'
import type { PageText } from '../../core/library/pages'
import { formatContents, type OutlineEntry, type OutlineSource } from '../../core/library/contents'
import { z } from 'zod'
import draftPrompt from '../engine/prompts/draft-topics.md?raw'
import { tMain } from '../language/i18n'

export interface DraftJob {
  subjectId: string
  fileId: number | null
}

/** The same lookups the teaching engine's library offers (TurnRunnerDeps.library). */
export interface DraftLibrary {
  search(
    query: string,
    limit: number,
    fileIds?: number[]
  ): Promise<{ hits: Hit[]; unindexed: Array<{ fileId: number; name: string }> }>
  read(
    fileId: number,
    pages: number[]
  ): Promise<{ name: string; pages: Array<PageText & { scanned?: boolean }> } | null>
  contents(
    fileId: number
  ): { name: string; outline: OutlineEntry[]; source: OutlineSource | null } | null
  view?(fileId: number, page: number): Promise<{ name: string; image: TurnImage } | null>
}

/** Pages one draft may read in all, so a long textbook cannot run up his usage. */
const MAX_PAGES = 20
const PAGES_PER_CALL = 5
const WITH_FILE: ToolName[] = ['book_contents', 'search_library', 'read_pages', 'save_topics']
const NO_FILE: ToolName[] = ['save_topics']
const saveTopicsSchema = z.object(saveTopicsShape)

export class SubjectDrafter {
  private chain: Promise<unknown> = Promise.resolve()
  /** Drafts waiting or running, by subject: asking twice for one waits for the same run. */
  private readonly going = new Map<string, Promise<'drafted' | 'failed'>>()

  constructor(
    private readonly deps: {
      backend: ModelBackend
      library?: DraftLibrary
      subjects: SubjectsRepo
      programme: () => { programme: string | null; stage: string | null }
      /** A list was saved: screens showing the subject load again. */
      onDrafted?: () => void
    }
  ) {}

  /** Adds jobs to the line; they run one after another in the background. */
  queue(jobs: DraftJob[]): void {
    for (const job of jobs) void this.request(job)
  }

  /** Adds one job to the line and says how it went, for the page's Try again. */
  request(job: DraftJob): Promise<'drafted' | 'failed'> {
    const already = this.going.get(job.subjectId)
    if (already) return already
    const run = this.chain
      .then(() => this.draft(job))
      .finally(() => this.going.delete(job.subjectId))
    this.going.set(job.subjectId, run)
    this.chain = run.catch(() => undefined)
    return run
  }

  /** Resolves when everything queued so far has finished. */
  async idle(): Promise<void> {
    await this.chain
  }

  async draft(job: DraftJob): Promise<'drafted' | 'failed'> {
    const { backend, subjects } = this.deps
    const subject = subjects.subject(job.subjectId)
    // Only subjects he created get a draft; a catalogue subject already has its own topics.
    if (!subject || !subjects.isCustom(job.subjectId)) return 'failed'
    const fileId = this.deps.library ? job.fileId : null
    const { programme, stage } = this.deps.programme()
    const text = [
      `Programme: ${programme ?? 'not known'}`,
      `Stage: ${stage ?? 'not known'}`,
      `Subject: ${subject.name}`,
      `Level: ${subject.level}`,
      fileId !== null
        ? `His own file for it is file ${fileId}; look inside it before you write the list.`
        : 'There is no file for it; draft from what you know.'
    ].join('\n')

    let saved = false
    let pagesRead = 0
    try {
      await backend.runTurn({
        systemPrompt: draftPrompt,
        job: {
          kind: 'subject-draft',
          label: tMain('main.engine.setup.job_subject_draft')
        },
        text,
        images: [],
        resumeId: null,
        model: 'haiku',
        tools: fileId !== null ? WITH_FILE : NO_FILE,
        onText: () => undefined,
        onToolCall: async (name, args): Promise<ToolResult> => {
          if (
            !(name in TOOL_SHAPES) ||
            !(fileId !== null ? WITH_FILE : NO_FILE).includes(name as ToolName)
          )
            return { text: `${name} is not available here.`, isError: true }
          const parsed = z.object(TOOL_SHAPES[name as ToolName]).safeParse(args)
          if (!parsed.success) {
            const i = parsed.error.issues[0]
            return {
              text: `Invalid ${name} arguments: ${i.path.join('.') || 'input'}: ${i.message}.`,
              isError: true
            }
          }
          if (name === 'save_topics') {
            const { areas } = saveTopicsSchema.parse(parsed.data)
            subjects.replaceDraftTopics(job.subjectId, areas)
            saved = true
            return { text: 'Saved. The list is done.', endTurn: true }
          }
          const lib = this.deps.library
          if (!lib || fileId === null) return { text: 'There is no file to look in.' }
          const a = parsed.data as { query?: string; file?: number; pages?: string }
          if (name === 'search_library') {
            const r = await lib.search(a.query as string, 8, [fileId])
            return { text: formatSearchResults(a.query as string, r.hits, r.unindexed) }
          }
          if (a.file !== fileId)
            return {
              text: `Only file ${fileId} is available for this subject; use that number.`,
              isError: true
            }
          if (name === 'book_contents') {
            const c = lib.contents(fileId)
            return c
              ? { text: formatContents(c.name, c.outline, c.source) }
              : { text: `There is no file ${fileId} in his library.` }
          }
          // read_pages
          if (pagesRead >= MAX_PAGES)
            return { text: `That is ${MAX_PAGES} pages; draft from what you have read.` }
          const want = parsePageSpec(a.pages as string, PAGES_PER_CALL)
          if (!want.length) return { text: 'Give pages as "7", "7-9" or "7, 12".' }
          const pages = want.slice(0, MAX_PAGES - pagesRead)
          const found = await lib.read(fileId, pages)
          if (!found) return { text: `There is no file ${fileId} in his library.` }
          pagesRead += pages.length
          return { text: formatPages(found.name, found.pages) }
        }
      })
    } catch {
      // Quiet by design: the subject stays as it is.
      return 'failed'
    }
    if (saved) this.deps.onDrafted?.()
    return saved ? 'drafted' : 'failed'
  }
}
