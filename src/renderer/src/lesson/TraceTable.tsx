import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { compareTrace, type TraceAnswer } from '../../../core/code/trace'

/** The code he traces, with line numbers, read only. */
export function TraceCode({ code }: { code: string }): JSX.Element {
  return (
    <pre className="trace-code">
      {code
        .replace(/\n+$/, '')
        .split('\n')
        .map((line, i) => (
          <span key={i} className="trace-line">
            <span className="trace-ln" aria-hidden="true">
              {i + 1}
            </span>
            {line || ' '}
            {'\n'}
          </span>
        ))}
    </pre>
  )
}

/**
 * His trace table while he fills it (study tools design §10): one column per variable and one for
 * Output, a row per change. A blank cell means "unchanged", as on paper.
 */
export function TraceInput({
  variables,
  rows,
  onRows,
  disabled
}: {
  variables: string[]
  rows: string[][]
  onRows: (rows: string[][]) => void
  disabled: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const header = [...variables, t('lesson.trace.output')]
  const set = (i: number, j: number, v: string): void =>
    onRows(rows.map((r, ri) => (ri === i ? r.map((c, cj) => (cj === j ? v : c)) : r)))
  return (
    <div className="trace-answer">
      <table className="trace-table" aria-label={t('lesson.trace.table_label')}>
        <thead>
          <tr>
            {header.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {header.map((h, j) => (
                <td key={h}>
                  <input
                    aria-label={t('lesson.trace.cell_label', { row: i + 1, column: h })}
                    value={r[j] ?? ''}
                    disabled={disabled}
                    spellCheck={false}
                    onChange={(e) => set(i, j, e.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="trace-buttons">
        <button
          type="button"
          className="btn btn-small"
          disabled={disabled || rows.length >= 80}
          onClick={() => onRows([...rows, header.map(() => '')])}
        >
          {t('lesson.trace.add_row')}
        </button>
        {rows.length > 1 && (
          <button
            type="button"
            className="btn btn-quiet btn-small"
            disabled={disabled}
            onClick={() => onRows(rows.slice(0, -1))}
          >
            {t('lesson.trace.remove_row')}
          </button>
        )}
        <span className="muted trace-hint">{t('lesson.trace.hint')}</span>
      </div>
    </div>
  )
}

/** An answered trace: his table with the cells that differ marked, and the real trace. */
export function TraceResult({ answer }: { answer: TraceAnswer }): JSX.Element {
  const { t } = useTranslation()
  const real = answer.real
  const variables = real?.variables ?? answer.variables ?? []
  const header = [...variables, t('lesson.trace.output')]
  const c = real ? compareTrace(answer.rows, real) : null
  return (
    <div className="trace-result">
      <table className="trace-table" aria-label={t('lesson.trace.table_label')}>
        <thead>
          <tr>
            {header.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {answer.rows.map((r, i) => (
            <tr key={i}>
              {header.map((h, j) => (
                <td key={h} data-mark={c?.cells[i]?.[j]}>
                  {r[j] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {real && c && (
        <>
          <p className="trace-summary muted">
            {c.allRight
              ? t('lesson.trace.matches')
              : [
                  c.wrongCells && t('lesson.trace.cells_differ', { count: c.wrongCells }),
                  c.missingRows && t('lesson.trace.rows_missing', { count: c.missingRows }),
                  c.extraRows && t('lesson.trace.extra_rows', { count: c.extraRows })
                ]
                  .filter(Boolean)
                  .join(', ')}
          </p>
          <table className="trace-table trace-real" aria-label={t('lesson.trace.real_label')}>
            <thead>
              <tr>
                {header.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {real.rows.map((r, i) => (
                <tr key={i}>
                  {[...r.values, r.output].map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {real.error && (
            <p className="error-text">{t('lesson.trace.stopped_with', { error: real.error })}</p>
          )}
        </>
      )}
      {!real && answer.stopped && <p className="trace-summary muted">{answer.stopped}</p>}
    </div>
  )
}
