/**
 * His question history, imported once by hand from a CSV: each row matched to a bank question
 * adds one use when a custom paper used it. Rows that fit nothing are returned for the screen.
 */
import type { LibraryRepo } from '../db/library-repo'
import type { PapersRepo } from '../db/papers-repo'
import {
  historyKey,
  matchHistory,
  parseHistoryCsv,
  type BankPaper,
  type HistoryMiss
} from '../../core/pipeline/history-csv'

export interface HistoryImportResult {
  /** Rows matched to a question (used or not). */
  matched: number
  /** Uses added by this import (0 when the same file is imported again). */
  uses: number
  unmatched: HistoryMiss[]
}

export class HistoryImport {
  constructor(
    private readonly deps: {
      papers: Pick<PapersRepo, 'listPastPapers' | 'pastQuestions' | 'addHistoryUses'>
      library: Pick<LibraryRepo, 'getFile'>
      now: () => string
    }
  ) {}

  run(text: string): HistoryImportResult {
    const rows = parseHistoryCsv(text)
    const { papers, library } = this.deps
    const bank: BankPaper[] = papers.listPastPapers().map((p) => ({
      fileName: library.getFile(p.fileId)?.name ?? '',
      questions: papers
        .pastQuestions(p.id)
        .map((q) => ({ id: q.id, sourceKey: q.sourceKey, pages: q.pages }))
    }))
    const { matched, unmatched } = matchHistory(rows, bank)
    const uses = papers.addHistoryUses(
      matched
        .filter((m) => m.row.usedIn)
        .map((m) => ({ key: historyKey(m.row), questionId: m.questionId })),
      this.deps.now()
    )
    return { matched: matched.length, uses, unmatched }
  }
}
