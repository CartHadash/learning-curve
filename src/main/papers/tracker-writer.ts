/**
 * Writes the past papers tracker into the folder he chose, replacing it in one step (a temporary
 * file renamed over the old one), so a half-written tracker is never left behind.
 */
import { existsSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { trackerMarkdown } from '../../core/papers/tracker'
import type { PastPaper, PastQuestion } from '../../core/papers/types'
import { tMain } from '../language/i18n'

export const TRACKER_NAME = 'Past papers tracker.md'

export class TrackerWriter {
  constructor(
    private readonly deps: {
      papers: { listPastPapers(): PastPaper[]; allPastQuestions(): PastQuestion[] }
      /** The folder he chose, or null before he has chosen one. */
      folder: () => string | null
    }
  ) {}

  /** Why the last write failed, or null once one works (shown on the papers screen). */
  lastError: string | null = null

  refresh(): { ok: true; path: string } | { ok: false; error: string } {
    const r = this.write()
    this.lastError = r.ok ? null : r.error
    return r
  }

  private write(): { ok: true; path: string } | { ok: false; error: string } {
    const folder = this.deps.folder()
    if (!folder) return { ok: false, error: tMain('main.app.tracker.choose_folder') }
    if (!existsSync(folder) || !statSync(folder).isDirectory())
      return {
        ok: false,
        error: tMain('main.app.tracker.folder_missing', { folder })
      }
    const path = join(folder, TRACKER_NAME)
    const temp = join(folder, `.${TRACKER_NAME}.writing`)
    try {
      const md = trackerMarkdown(
        this.deps.papers.listPastPapers(),
        this.deps.papers.allPastQuestions(),
        new Date()
      )
      writeFileSync(temp, md, 'utf8')
      renameSync(temp, path)
      return { ok: true, path }
    } catch {
      rmSync(temp, { force: true })
      return {
        ok: false,
        error: tMain('main.app.tracker.cant_write', { folder })
      }
    }
  }
}
