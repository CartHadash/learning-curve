/**
 * Trace tables (study tools design §10): he writes the value of each followed variable, and what
 * is printed, row by row; the app runs the code to get the real table and compares the two. As on
 * paper, a blank cell means "unchanged" (or "nothing printed" in the Output column).
 */

/** The real trace: one row each time a followed variable changes or something is printed. */
export interface TraceTable {
  variables: string[]
  rows: Array<{ values: string[]; output: string }>
  /** The error the code stopped with, if it did. */
  error?: string
  /** The trace was cut at its row limit. */
  truncated?: boolean
}

/** What he submits: his rows (one cell per variable, then Output) and the real trace. */
export interface TraceAnswer {
  rows: string[][]
  real?: TraceTable
  /** The followed variables, so his table keeps its columns even without a real trace. */
  variables?: string[]
  /** Why there is no real trace (the code ran too long, or the run failed). */
  stopped?: string
}

export type CellMark = 'ok' | 'wrong'

export interface TraceComparison {
  /** One mark per cell of each of his rows that has a real row to compare with. */
  cells: CellMark[][]
  wrongCells: number
  missingRows: number
  extraRows: number
  allRight: boolean
}

/** Quotes, spacing and line breaks don't count: 'ab', "ab" and ab are the same. */
export function normaliseCell(v: string): string {
  let s = v.replace(/\s+/g, ' ').trim()
  const q = s.match(/^(['"])(.*)\1$/)
  if (q) s = q[2]
  return s
    .replace(/\s*([,:])\s*/g, '$1 ')
    .replace(/([[({])\s+/g, '$1')
    .replace(/\s+([\])}])/g, '$1')
    .trim()
}

export function compareTrace(mine: string[][], real: TraceTable): TraceComparison {
  const width = real.variables.length + 1
  const expected = (i: number, j: number): string =>
    j < real.variables.length ? (real.rows[i]?.values[j] ?? '') : (real.rows[i]?.output ?? '')
  const cells: CellMark[][] = []
  let wrongCells = 0
  for (let i = 0; i < Math.min(mine.length, real.rows.length); i++) {
    const row: CellMark[] = []
    for (let j = 0; j < width; j++) {
      const his = normaliseCell(mine[i]?.[j] ?? '')
      const want = normaliseCell(expected(i, j))
      const isOutput = j === real.variables.length
      const unchanged = !isOutput && i > 0 && want === normaliseCell(expected(i - 1, j))
      const ok = his === '' ? want === '' || unchanged : his === want
      row.push(ok ? 'ok' : 'wrong')
      if (!ok) wrongCells++
    }
    cells.push(row)
  }
  const missingRows = Math.max(0, real.rows.length - mine.length)
  const extraRows = Math.max(0, mine.length - real.rows.length)
  return {
    cells,
    wrongCells,
    missingRows,
    extraRows,
    allRight: wrongCells === 0 && missingRows === 0 && extraRows === 0
  }
}

function markdownTable(header: string[], rows: string[][]): string[] {
  const esc = (c: string): string => c.replace(/\|/g, '\\|').replace(/\n/g, ' ') || ' '
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${header.map((_, j) => esc(r[j] ?? '')).join(' | ')} |`)
  ]
}

/** His table, the real one and where they differ, as lines for the teacher. */
export function traceAnswerLines(a: TraceAnswer): string[] {
  if (!a.real)
    return [
      'His trace table (a blank cell means unchanged):',
      ...(a.variables
        ? markdownTable([...a.variables, 'Output'], a.rows)
        : a.rows.map((r) => r.join(' | '))),
      `There is no real trace to compare with: ${a.stopped ?? 'the trace could not be recorded.'}`
    ]
  const header = [...a.real.variables, 'Output']
  const lines = [
    'His trace table (a blank cell means unchanged):',
    ...markdownTable(header, a.rows),
    '',
    'The real trace, from running the code:',
    ...markdownTable(
      header,
      a.real.rows.map((r) => [...r.values, r.output])
    )
  ]
  if (a.real.error) lines.push(`The code stopped with: ${a.real.error}`)
  if (a.real.truncated) lines.push('(The real trace was cut at its row limit.)')
  const c = compareTrace(a.rows, a.real)
  const notes: string[] = []
  if (c.wrongCells)
    notes.push(`${c.wrongCells} ${c.wrongCells === 1 ? 'cell differs' : 'cells differ'}`)
  if (c.missingRows) notes.push(`${c.missingRows} ${c.missingRows === 1 ? 'row' : 'rows'} missing`)
  if (c.extraRows) notes.push(`${c.extraRows} extra ${c.extraRows === 1 ? 'row' : 'rows'}`)
  lines.push(c.allRight ? 'His table matches the real trace.' : `Differences: ${notes.join(', ')}.`)
  if (c.wrongCells) {
    const where = c.cells
      .flatMap((row, i) => row.map((m, j) => (m === 'wrong' ? `row ${i + 1} ${header[j]}` : '')))
      .filter(Boolean)
      .slice(0, 12)
    lines.push(`Cells that differ: ${where.join('; ')}.`)
  }
  return lines
}
