import { describe, expect, it } from 'vitest'
import { repairTableLines } from '../../src/renderer/src/lesson/tableLines'

describe('repairTableLines', () => {
  it('splits a table written on one line into one row per line, keeping offsets', () => {
    const one = '| k | 1 | 2 | |---|---|---| | 3^k | 3 | 2 |'
    const fixed = repairTableLines(`Look:\n${one}\nDone.`)
    expect(fixed).toBe('Look:\n| k | 1 | 2 |\n|---|---|---|\n| 3^k | 3 | 2 |\nDone.')
    expect(fixed.length).toBe(`Look:\n${one}\nDone.`.length)
  })

  it('leaves text, maths with pipes and correct tables alone', () => {
    const cases = [
      'The norm $|x| + |y|$ is small.',
      '| a | b |\n|---|---|\n| 1 | 2 |',
      '| not | a table |',
      '| a | b | |---|---| | 1 | 2 | 3 |'
    ]
    for (const text of cases) expect(repairTableLines(text)).toBe(text)
  })
})
