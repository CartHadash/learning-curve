import { describe, expect, it } from 'vitest'
import { builtOn, openSteps, planShape, waitsFor } from '../../src/core/lesson/plan-shape'
import type { PlanNode } from '../../src/core/types'

const step = (
  id: string,
  dependsOn: string[] = [],
  status: PlanNode['status'] = 'todo'
): PlanNode => ({ id, title: id.toUpperCase(), dependsOn, status })

const at = (shape: ReturnType<typeof planShape>, id: string): { layer: number; lane: number } => {
  const n = shape.nodes.find((x) => x.id === id)!
  return { layer: n.layer, lane: n.lane }
}

describe('planShape', () => {
  it('a plan that names no step it builds on is a straight line, in its own order', () => {
    const shape = planShape([step('a'), step('b'), step('c')])
    expect(shape.nodes.map((n) => n.layer)).toEqual([0, 1, 2])
    expect(shape.nodes.every((n) => n.lane === 0)).toBe(true)
    expect(shape.edges).toEqual([
      { from: 'a', to: 'b', via: [] },
      { from: 'b', to: 'c', via: [] }
    ])
    expect(shape).toMatchObject({ layers: 3, lanes: 1 })
  })

  it('two ideas side by side share a column and join at the step that needs both', () => {
    const shape = planShape([step('a'), step('b'), step('c', ['a', 'b'])])
    expect(at(shape, 'a')).toEqual({ layer: 0, lane: -0.5 })
    expect(at(shape, 'b')).toEqual({ layer: 0, lane: 0.5 })
    expect(at(shape, 'c')).toEqual({ layer: 1, lane: 0 })
    expect(shape).toMatchObject({ layers: 2, lanes: 2 })
    expect(shape.edges).toHaveLength(2)
  })

  it('a side idea joins just before the step that needs it, not at the far left', () => {
    // a → b → c → d, and e feeds only d.
    const shape = planShape([
      step('a'),
      step('b', ['a']),
      step('c', ['b']),
      step('e'),
      step('d', ['c', 'e'])
    ])
    expect(at(shape, 'e').layer).toBe(2)
    expect(at(shape, 'c').layer).toBe(2)
    expect(at(shape, 'd')).toEqual({ layer: 3, lane: 0 })
    expect(at(shape, 'a').layer).toBe(0)
  })

  it('a split keeps each strand on its own side, so the lines do not cross', () => {
    // a and b start; c builds on a, d on b; e needs both.
    const shape = planShape([
      step('a'),
      step('b'),
      step('d', ['b']),
      step('c', ['a']),
      step('e', ['c', 'd'])
    ])
    expect(at(shape, 'c').lane).toBeLessThan(at(shape, 'd').lane)
  })

  it('a line that crosses a column gets a strand of its own there, clear of the steps', () => {
    // a → b → d, and a also feeds d directly.
    const shape = planShape([step('a'), step('b', ['a']), step('d', ['a', 'b'])])
    const long = shape.edges.find((e) => e.from === 'a' && e.to === 'd')!
    expect(long.via).toHaveLength(1)
    expect(long.via[0].layer).toBe(1)
    expect(long.via[0].lane).not.toBe(at(shape, 'b').lane)
    expect(shape.lanes).toBe(2)
  })

  it('a loose step, when only some steps name links, follows the step before it', () => {
    // Seen in a real lesson: one link given (f needs b), the rest named nothing.
    const shape = planShape([
      step('a'),
      step('b'),
      step('c'),
      step('d'),
      step('e'),
      step('f', ['b'])
    ])
    expect(shape.nodes.filter((n) => n.layer === 0).map((n) => n.id)).toEqual(['a'])
    expect(shape.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>b', 'b>c', 'c>d', 'd>e', 'b>f'])
  })

  it('ignores a step that names itself or a step that is not in the plan', () => {
    expect(builtOn([step('a'), step('b', ['b', 'zz', 'a', 'a'])]).get('b')).toEqual(['a'])
  })

  it('an empty plan has no shape', () => {
    expect(planShape([])).toEqual({ nodes: [], edges: [], layers: 0, lanes: 0 })
  })
})

describe('openSteps', () => {
  it('a step is open once everything it builds on is done', () => {
    const plan = [
      step('a', [], 'done'),
      step('b', ['a'], 'current'),
      step('c', ['a']),
      step('d', ['b', 'c'])
    ]
    expect([...openSteps(plan)]).toEqual(['c'])
    expect(waitsFor(plan, 'd').map((p) => p.id)).toEqual(['b', 'c'])
    expect(waitsFor(plan, 'c')).toEqual([])
  })

  it('in a straight plan nothing ahead is open: only the next step follows the one he is on', () => {
    const plan = [step('a', [], 'done'), step('b', [], 'current'), step('c'), step('d')]
    expect(openSteps(plan).size).toBe(0)
  })

  it('a step left unfinished is open again', () => {
    const plan = [step('a', [], 'done'), step('b', ['a']), step('c', ['a'], 'current')]
    expect([...openSteps(plan)]).toEqual(['b'])
  })
})
