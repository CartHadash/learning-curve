import { describe, expect, it } from 'vitest'
import { cleanAnswer } from '../../src/core/engine/clean-answer'

describe('cleanAnswer', () => {
  it('keeps a code answer: his code, its language and the last run', () => {
    expect(
      cleanAnswer({
        code: 'print(sum([1, 2]))',
        language: 'python',
        run: { output: '3\n', ok: true, timedOut: false },
        confidence: 80
      })
    ).toEqual({
      code: 'print(sum([1, 2]))',
      language: 'python',
      run: { output: '3\n', ok: true, timedOut: false },
      confidence: 80
    })
    expect(cleanAnswer({ code: 'x', language: 'sql', run: null })).toEqual({
      code: 'x',
      language: 'sql',
      run: null
    })
  })

  it('drops what the window should never send', () => {
    const a = cleanAnswer({
      code: 'x'.repeat(200_000),
      language: 'cobol',
      run: { output: 42, ok: 'yes' },
      evil: true
    })
    expect(a).toEqual({})
    const long = cleanAnswer({
      code: 'x',
      language: 'python',
      run: { output: 'y'.repeat(100_000), ok: false }
    })
    expect(long.run!.output.length).toBeLessThanOrEqual(64 * 1024 + 100)
  })

  it('still keeps the old kinds of answer as before', () => {
    expect(cleanAnswer({ latex: 'x^2', text: 'because', choiceIndex: 1, dontKnow: true })).toEqual({
      latex: 'x^2',
      text: 'because',
      choiceIndex: 1,
      dontKnow: true
    })
  })
})

describe('cleanAnswer: test results', () => {
  it('keeps well-formed test results and drops the rest', () => {
    const a = cleanAnswer({
      code: 'x',
      language: 'python',
      run: {
        output: '',
        ok: true,
        tests: [{ name: 't', ok: true }, { name: 5 }, { name: 'u', ok: false, message: 'm' }]
      }
    })
    expect(a.run!.tests).toEqual([
      { name: 't', ok: true },
      { name: 'u', ok: false, message: 'm' }
    ])
  })
})

describe('cleanAnswer: trace tables', () => {
  it('keeps his rows and the real trace, within sizes', () => {
    const real = { variables: ['i'], rows: [{ values: ['1'], output: '' }] }
    expect(cleanAnswer({ trace: { rows: [['1', '']], real } })).toEqual({
      trace: { rows: [['1', '']], real }
    })
    const big = cleanAnswer({ trace: { rows: Array(500).fill(['x'.repeat(500)]) } })
    expect(big.trace!.rows.length).toBeLessThanOrEqual(80)
    expect(big.trace!.rows[0][0].length).toBeLessThanOrEqual(120)
    expect(cleanAnswer({ trace: 'nope' })).toEqual({})
  })
})

describe('cleanAnswer: trace without a real table', () => {
  it('keeps the variables and why the trace stopped', () => {
    expect(
      cleanAnswer({ trace: { rows: [['1']], variables: ['i'], stopped: 'Too long.' } })
    ).toEqual({
      trace: { rows: [['1']], variables: ['i'], stopped: 'Too long.' }
    })
  })

  it('keeps up to ten photos of working per answer', () => {
    const paths = Array.from({ length: 12 }, (_, i) => `/u/2026-12/p${i}.jpg`)
    expect(cleanAnswer({ photoPaths: [...paths, 3] }).photoPaths).toEqual(paths.slice(0, 10))
  })
})
