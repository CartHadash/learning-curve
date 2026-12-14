import { describe, expect, it } from 'vitest'
import { checkVarietyLine } from '../../src/core/engine/check-variety'
import type { Check } from '../../src/core/types'

const NO_CHOICE =
  "Multiple choice with a confidence rating is quick for him; use it for one of the next checks, unless the next steps can't be checked that way."
const SAME_EXPLAIN =
  'Your last three checks were all `explain`. Make the next one a different kind unless this step can only be checked this way.'
/** Checks posed while teaching, each tied to a plan step. */
const line = (...kinds: Check['kind'][]): string | null =>
  checkVarietyLine(kinds.map((kind) => ({ kind, nodeId: 'n1' })))
/** Checks posed while probing, before any plan step. */
const probing = (...kinds: Check['kind'][]): Pick<Check, 'kind' | 'nodeId'>[] =>
  kinds.map((kind) => ({ kind }))

describe('checkVarietyLine', () => {
  it('says nothing for no checks or too few to judge', () => {
    expect(line()).toBeNull()
    expect(line('choice', 'choice')).toBeNull()
  })
  it('flags three of the same kind in a row', () => {
    expect(line('choice', 'explain', 'explain', 'explain')).toBe(SAME_EXPLAIN)
  })
  it('ignores free questions', () => {
    expect(line('explain', 'question', 'explain', 'explain')).toBe(SAME_EXPLAIN)
  })
  it('says nothing when the kinds differ', () => {
    expect(line('explain', 'math', 'explain')).toBeNull()
  })
  it('asks for multiple choice after six checks without one', () => {
    expect(line('math', 'explain', 'code', 'trace', 'explain', 'math')).toBe(NO_CHOICE)
  })
  it('prefers the multiple-choice nudge over the same-kind one', () => {
    expect(line('math', 'explain', 'explain', 'explain', 'explain', 'explain')).toBe(NO_CHOICE)
  })
  it('gives the multiple-choice nudge a way out, like the same-kind one', () => {
    expect(line('math', 'explain', 'code', 'trace', 'explain', 'math')).toMatch(/unless/)
  })
  it("ignores the probe's checks, so the first teaching step is not told its checks were samey", () => {
    expect(checkVarietyLine(probing('choice', 'choice', 'choice'))).toBeNull()
    expect(
      checkVarietyLine([...probing('choice', 'choice'), { kind: 'choice', nodeId: 'n1' }])
    ).toBeNull()
    expect(
      checkVarietyLine([
        ...probing('explain', 'explain', 'explain', 'explain', 'explain', 'explain'),
        { kind: 'explain', nodeId: 'n1' }
      ])
    ).toBeNull()
  })
  it('says nothing when six checks include a multiple-choice one', () => {
    expect(line('choice', 'math', 'explain', 'code', 'trace', 'explain')).toBeNull()
  })
})
