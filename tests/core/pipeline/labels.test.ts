import { describe, expect, it } from 'vitest'
import { batchItems, estimate, parseLabels } from '../../../src/core/pipeline/labels'

const ids = ['q1', 'q2', 'q3']
const codes = ['SL1.3', 'SL2.1', 'AHL3.4']

describe('parseLabels', () => {
  it('reads id = code lines', () => {
    expect(parseLabels('q1 = SL1.3\nq2 = AHL3.4', ids, codes)).toEqual(
      new Map([
        ['q1', 'SL1.3'],
        ['q2', 'AHL3.4']
      ])
    )
  })

  it('reads JSON objects', () => {
    const reply = '[{"id":"q1","topic":"SL2.1"}, {"id": "q3", "topic": "SL1.3"}]'
    expect(parseLabels(reply, ids, codes)).toEqual(
      new Map([
        ['q1', 'SL2.1'],
        ['q3', 'SL1.3']
      ])
    )
  })

  it('drops unknown codes', () => {
    expect(parseLabels('q1 = SL9.9\nq2 = none\nq3 = SL2.1', ids, codes)).toEqual(
      new Map([['q3', 'SL2.1']])
    )
  })

  it('drops unknown ids', () => {
    expect(parseLabels('q7 = SL1.3\nq1 = SL1.3', ids, codes)).toEqual(new Map([['q1', 'SL1.3']]))
  })

  it('ignores prose around the labels', () => {
    const reply =
      'Here are the labels you asked for:\n\n- q2 = SL2.1\nq3 = AHL3.4.\n\nHope that helps.'
    expect(parseLabels(reply, ids, codes)).toEqual(
      new Map([
        ['q2', 'SL2.1'],
        ['q3', 'AHL3.4']
      ])
    )
  })

  it('junk gives an empty map', () => {
    expect(parseLabels('I could not do this.', ids, codes).size).toBe(0)
  })
})

describe('batchItems and estimate', () => {
  const items = Array.from({ length: 95 }, (_, i) => ({ id: `q${i}`, snippet: 'abcd' }))

  it('batches in forties by default', () => {
    expect(batchItems(items).map((b) => b.length)).toEqual([40, 40, 15])
    expect(batchItems(items, 50).map((b) => b.length)).toEqual([50, 45])
    expect(batchItems([])).toEqual([])
  })

  it('counts requests and characters', () => {
    expect(estimate(items)).toEqual({ requests: 3, chars: 95 * 4 })
    expect(estimate([])).toEqual({ requests: 0, chars: 0 })
  })
})
