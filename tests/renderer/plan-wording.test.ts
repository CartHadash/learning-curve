import { describe, expect, it } from 'vitest'
import { progressLine } from '../../src/renderer/src/lesson/planGraph'
import type { PlanNode } from '../../src/core/types'

const plan = (statuses: PlanNode['status'][]): PlanNode[] =>
  statuses.map((status, i) => ({ id: `n${i}`, title: `Step ${i}`, dependsOn: [], status }))

describe('progress wording', () => {
  it('reads as a sentence', () => {
    expect(progressLine(plan(['done', 'done', 'current', 'todo', 'todo']))).toBe(
      'Two steps done, three to go'
    )
    expect(progressLine(plan(['done', 'current']))).toBe('One step done, one to go')
    expect(progressLine(plan(['current', 'todo', 'todo']))).toBe('Three steps to go')
    expect(progressLine(plan(['done', 'done']))).toBe('All two steps done')
  })
})
