import { describe, expect, it } from 'vitest'
import { compareTrace, traceAnswerLines, type TraceTable } from '../../src/core/code/trace'
import { validateToolCall } from '../../src/core/engine/validate-tools'

// The real trace of: total = 0 / for i in range(1, 4): total += i / print(total)
const real: TraceTable = {
  variables: ['i', 'total'],
  rows: [
    { values: ['', '0'], output: '' },
    { values: ['1', '0'], output: '' },
    { values: ['1', '1'], output: '' },
    { values: ['2', '1'], output: '' },
    { values: ['2', '3'], output: '' },
    { values: ['3', '3'], output: '' },
    { values: ['3', '6'], output: '6' }
  ]
}

describe('compareTrace', () => {
  it('marks each cell, letting him leave a value blank when it did not change', () => {
    const mine = [
      ['', '0', ''],
      ['1', '', ''],
      ['', '1', ''],
      ['2', '', ''],
      ['', '3', ''],
      ['3', '', ''],
      ['', '7', '7']
    ]
    const r = compareTrace(mine, real)
    expect(r.allRight).toBe(false)
    expect(r.cells[6]).toEqual(['ok', 'wrong', 'wrong'])
    expect(r.cells[1]).toEqual(['ok', 'ok', 'ok'])
    expect(r.wrongCells).toBe(2)
    expect(r.missingRows).toBe(0)
    expect(r.extraRows).toBe(0)
  })

  it('ignores quotes and spacing, and counts missing and extra rows', () => {
    const strings: TraceTable = { variables: ['s'], rows: [{ values: ["'ab'"], output: '' }] }
    expect(compareTrace([['ab', '']], strings).allRight).toBe(true)
    expect(compareTrace([['"ab"', '']], strings).allRight).toBe(true)
    const short = compareTrace([['', '0', '']], real)
    expect(short.missingRows).toBe(6)
    expect(
      compareTrace(
        [...Array(9)].map(() => ['', '', '']),
        real
      ).extraRows
    ).toBe(2)
  })
})

describe('traceAnswerLines', () => {
  it('gives the teacher his table, the real one and where they differ', () => {
    const lines = traceAnswerLines({ rows: [['', '0', '']], real }).join('\n')
    expect(lines).toMatch(/His trace table/)
    expect(lines).toMatch(/\| i \| total \| Output \|/)
    expect(lines).toMatch(/real trace/i)
    expect(lines).toMatch(/6 rows missing/)
  })
})

describe('ask_check kind trace', () => {
  const ctx = { phase: 'teaching' as const, pendingCheckId: null, hasProbe: true, planIds: ['n1'] }
  const ask = (args: Record<string, unknown>): boolean =>
    validateToolCall(
      'ask_check',
      { words: 'Here is the next one.', prompt: 'Trace it.', ...args },
      ctx
    ).ok
  it('needs Python code to trace and one to six variable names', () => {
    expect(
      ask({ kind: 'trace', code: { language: 'python', starter: 'x = 1', trace: ['x'] } })
    ).toBe(true)
    expect(ask({ kind: 'trace', code: { language: 'python', starter: 'x = 1' } })).toBe(false)
    expect(ask({ kind: 'trace', code: { language: 'python', trace: ['x'] } })).toBe(false)
    expect(ask({ kind: 'trace', code: { language: 'sql', starter: 'x', trace: ['x'] } })).toBe(
      false
    )
    expect(
      ask({ kind: 'trace', code: { language: 'python', starter: 'x', trace: ['not a name'] } })
    ).toBe(false)
    expect(ask({ kind: 'code', code: { language: 'python', trace: ['x'] } })).toBe(false)
  })
})

describe('a trace answer in the turn', () => {
  it('reaches the teacher through formatAnswerTurn', async () => {
    const { formatAnswerTurn } = await import('../../src/core/engine/turn-input')
    const t = formatAnswerTurn(
      { id: 'c', sessionId: 's', messageSeq: 1, kind: 'trace', prompt: 'Trace it.', createdAt: '' },
      { trace: { rows: [['', '0', '']], real } },
      null
    )
    expect(t).toMatch(/His trace table/)
  })
})

describe('a trace the app could not record (review: Important 3)', () => {
  it('still gives the teacher his table with its columns, and why there is no real trace', () => {
    const lines = traceAnswerLines({
      rows: [['1', '0', '']],
      variables: ['i', 'total'],
      stopped: 'The code ran too long to trace.'
    }).join('\n')
    expect(lines).toMatch(/\| i \| total \| Output \|/)
    expect(lines).toContain('The code ran too long to trace.')
  })
})

describe('trace names (review minors)', () => {
  const ctx = { phase: 'teaching' as const, pendingCheckId: null, hasProbe: true, planIds: ['n1'] }
  it('refuses names with spaces around them and a variable called Output', () => {
    const ok = (trace: string[]): boolean =>
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          prompt: 'T',
          kind: 'trace',
          code: { language: 'python', starter: 'x = 1', trace }
        },
        ctx
      ).ok
    expect(ok(['total '])).toBe(false)
    expect(ok(['Output'])).toBe(false)
    expect(ok(['output'])).toBe(false)
    expect(ok(['total'])).toBe(true)
  })
})
