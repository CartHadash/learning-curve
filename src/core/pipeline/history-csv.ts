/**
 * A question history kept outside the app (a spreadsheet of pack questions and the custom papers
 * that used them), read once as his starting history. Rows are matched to bank questions by file
 * name and then by the pack's own key or the page. A row that fits nothing, or fits more than one
 * file or question, is listed for him and never guessed.
 */

export interface HistoryRow {
  /** The row as a spreadsheet numbers it (the header is row 1). */
  row: number
  /** `pack_file`: the pack's file name, with or without `.pdf`. */
  file: string
  /** `pack_page`: the page the question is on (0 when the cell is not a number). */
  page: number
  /** `pack_id`: the pack's own key for the question ("N7"), when given. */
  key: string | null
  /** `used_in_custom_paper`: the paper that used it, when one did. */
  usedIn: string | null
}

export type HistoryMiss = { row: number; reason: 'no-file' | 'no-question' }

/** A bank file in the app, with the questions it was split into. */
export interface BankPaper {
  fileName: string
  questions: Array<{ id: number; sourceKey: string | null; pages: [number, number] }>
}

/** The file lacks a column the import needs. */
export class HistoryCsvError extends Error {
  constructor(readonly missing: string[]) {
    super(`The history file has no ${missing.join(', ')} column.`)
  }
}

const REQUIRED = ['pack_file', 'pack_page'] as const

/** Splits CSV text into rows of fields (RFC 4180: quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

const cell = (v: string | undefined): string | null => {
  const t = (v ?? '').trim()
  return t ? t : null
}

export function parseHistoryCsv(text: string): HistoryRow[] {
  const [header, ...body] = parseCsv(text)
  const names = (header ?? []).map((h) => h.trim().toLowerCase())
  const missing = REQUIRED.filter((c) => !names.includes(c))
  if (missing.length) throw new HistoryCsvError([...missing])
  const at = (c: string): number => names.indexOf(c)
  const out: HistoryRow[] = []
  body.forEach((fields, i) => {
    if (fields.every((f) => !f.trim())) return
    const page = Number.parseInt(fields[at('pack_page')] ?? '', 10)
    out.push({
      row: i + 2,
      file: (fields[at('pack_file')] ?? '').trim(),
      page: Number.isFinite(page) ? page : 0,
      key: at('pack_id') >= 0 ? cell(fields[at('pack_id')]) : null,
      usedIn: at('used_in_custom_paper') >= 0 ? cell(fields[at('used_in_custom_paper')]) : null
    })
  })
  return out
}

/** A file name reduced for matching: no folders, no `.pdf`, any case. */
function fileStem(name: string): string {
  return (
    name
      .split(/[/\\]/)
      .pop()
      ?.trim()
      .replace(/\.pdf$/i, '')
      .trim()
      .toLowerCase() ?? ''
  )
}

/** The same row read from the same file again gives the same key, so it is imported once. */
export function historyKey(r: HistoryRow): string {
  return [fileStem(r.file), r.page, r.key ?? '', r.usedIn ?? ''].join('\u001f')
}

export function matchHistory(
  rows: HistoryRow[],
  papers: BankPaper[]
): { matched: Array<{ row: HistoryRow; questionId: number }>; unmatched: HistoryMiss[] } {
  const byStem = new Map<string, BankPaper[]>()
  for (const p of papers) {
    const s = fileStem(p.fileName)
    byStem.set(s, [...(byStem.get(s) ?? []), p])
  }
  const matched: Array<{ row: HistoryRow; questionId: number }> = []
  const unmatched: HistoryMiss[] = []
  for (const r of rows) {
    const files = r.file ? (byStem.get(fileStem(r.file)) ?? []) : []
    // Two files with the same name: which one is meant can't be told.
    if (files.length !== 1) {
      unmatched.push({ row: r.row, reason: 'no-file' })
      continue
    }
    const qs = files[0].questions
    const byKey = r.key ? qs.filter((q) => q.sourceKey === r.key) : []
    const onPage = qs.filter((q) => q.pages[0] <= r.page && r.page <= q.pages[1])
    const found = byKey.length === 1 ? byKey : onPage
    if (found.length === 1) matched.push({ row: r, questionId: found[0].id })
    else unmatched.push({ row: r.row, reason: 'no-question' })
  }
  return { matched, unmatched }
}
