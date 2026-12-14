import { describe, expect, it } from 'vitest'
import {
  ideaName,
  isEmptyDay,
  learningView,
  smallThing,
  variantIndex,
  type LearningInput,
  type LearningView
} from '../../src/core/brief/learning'
import type { PlanNode, Session } from '../../src/core/types'

const today = '2026-11-19'

const plan = (n: number, status: (i: number) => PlanNode['status'] = () => 'todo'): PlanNode[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `n${i + 1}`,
    title: `Step ${i + 1}`,
    dependsOn: [],
    status: status(i)
  }))

function session(over: Partial<Session> = {}): Session {
  return {
    id: 's',
    title: 'A lesson. More.',
    goal: '',
    phase: 'teaching',
    sdkSessionId: null,
    probe: null,
    plan: null,
    currentNodeId: null,
    model: 'm',
    effort: 'medium',
    kind: 'lesson',
    targets: [],
    createdAt: new Date(2026, 10, 1, 12).toISOString(),
    updatedAt: new Date(2026, 10, 12, 12).toISOString(),
    ...over
  }
}

function input(over: Partial<LearningInput> = {}): LearningInput {
  return {
    today,
    ideas: [],
    fading: { count: 0, names: [] },
    lessons: [],
    nextIdea: null,
    examTools: false,
    ...over
  }
}

const view = (over: Partial<LearningView> = {}): LearningView => ({
  learned: null,
  fading: { count: 0, names: [] },
  openLesson: null,
  nextIdea: null,
  examTools: false,
  ...over
})

const lesson = (recent: boolean): LearningView['openLesson'] => ({ name: 'L', step: null, recent })

describe('learningView learned', () => {
  it('takes yesterday, oldest first', () => {
    const v = learningView(
      input({
        ideas: [
          { name: 'A', day: '2026-11-18' },
          { name: 'B', day: '2026-11-18' },
          { name: 'C', day: '2026-11-16' }
        ]
      })
    )
    expect(v.learned).toEqual({ day: '2026-11-18', names: ['A', 'B'] })
  })

  it('falls back to the latest earlier day', () => {
    const v = learningView(
      input({
        ideas: [
          { name: 'C', day: '2026-11-16' },
          { name: 'D', day: '2026-11-14' }
        ]
      })
    )
    expect(v.learned).toEqual({ day: '2026-11-16', names: ['C'] })
  })

  it('counts only the seven days before today', () => {
    const none = learningView(
      input({
        ideas: [
          { name: 'T', day: '2026-11-19' },
          { name: 'O', day: '2026-11-11' }
        ]
      })
    )
    expect(none.learned).toBeNull()
    const edge = learningView(input({ ideas: [{ name: 'E', day: '2026-11-12' }] }))
    expect(edge.learned).toEqual({ day: '2026-11-12', names: ['E'] })
  })
})

describe('learningView openLesson', () => {
  it('picks the first open lesson and gives its step', () => {
    const teaching = session({
      id: 't',
      title: 'x',
      shortTitle: 'Broadcasting rules',
      plan: plan(6),
      currentNodeId: 'n3'
    })
    const v = learningView(
      input({
        lessons: [
          session({ kind: 'practice' }),
          session({ phase: 'done' }),
          session({ archivedAt: '2026-11-10T00:00:00.000Z' }),
          teaching,
          session({ phase: 'probing' })
        ]
      })
    )
    expect(v.openLesson?.name).toBe('Broadcasting rules')
    expect(v.openLesson?.step).toEqual({ n: 3, total: 6, title: 'Step 3' })
  })

  it('chooses a probing lesson with no step', () => {
    const v = learningView(
      input({ lessons: [session({ phase: 'probing', plan: plan(3) }), session()] })
    )
    expect(v.openLesson?.step).toBeNull()
  })

  it('counts done nodes when the current id is gone', () => {
    const p = plan(6, (i) => (i < 2 ? 'done' : 'todo'))
    const v = learningView(input({ lessons: [session({ plan: p, currentNodeId: 'gone' })] }))
    expect(v.openLesson?.step).toEqual({ n: 3, total: 6, title: 'Step 3' })
  })

  it('caps the step at the plan length', () => {
    const p = plan(3, () => 'done')
    const v = learningView(input({ lessons: [session({ plan: p, currentNodeId: null })] }))
    expect(v.openLesson?.step).toEqual({ n: 3, total: 3, title: 'Step 3' })
  })

  it('has no step without a plan', () => {
    expect(learningView(input({ lessons: [session({ plan: [] })] })).openLesson?.step).toBeNull()
    expect(learningView(input({ lessons: [session({ plan: null })] })).openLesson?.step).toBeNull()
  })

  it('is null with no open lesson', () => {
    expect(learningView(input()).openLesson).toBeNull()
  })

  it('marks recent by updatedAt against today minus seven', () => {
    const at = (d: number): LearningInput =>
      input({ lessons: [session({ updatedAt: new Date(2026, 10, d, 12).toISOString() })] })
    expect(learningView(at(12)).openLesson?.recent).toBe(true)
    expect(learningView(at(11)).openLesson?.recent).toBe(false)
  })

  it('passes the rest through', () => {
    const v = learningView(
      input({ fading: { count: 3, names: ['x'] }, nextIdea: 'N', examTools: true })
    )
    expect(v.fading).toEqual({ count: 3, names: ['x'] })
    expect(v.nextIdea).toBe('N')
    expect(v.examTools).toBe(true)
  })
})

describe('smallThing', () => {
  it('follows the table', () => {
    expect(smallThing(view({ openLesson: lesson(true), fading: { count: 9, names: [] } }))).toBe(
      'continue'
    )
    expect(
      smallThing(
        view({ openLesson: lesson(false), fading: { count: 5, names: [] }, nextIdea: 'n' })
      )
    ).toBe('review')
    expect(
      smallThing(
        view({ openLesson: lesson(false), fading: { count: 4, names: [] }, nextIdea: 'n' })
      )
    ).toBe('next')
    expect(smallThing(view({ fading: { count: 4, names: [] } }))).toBe('review')
    expect(smallThing(view())).toBeNull()
  })
})

describe('isEmptyDay', () => {
  it('is true only when nothing is there', () => {
    expect(isEmptyDay(view())).toBe(true)
    expect(isEmptyDay(view({ openLesson: lesson(false) }))).toBe(false)
  })
})

describe('variantIndex', () => {
  it('is stable and in range', () => {
    expect(variantIndex('2026-11-01', 'x', 3)).toBe(variantIndex('2026-11-01', 'x', 3))
    for (let i = 0; i < 30; i++) {
      const v = variantIndex(`2026-11-${String(i + 1).padStart(2, '0')}`, 'line', 5)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(5)
    }
  })

  it('uses both variants over two weeks', () => {
    const seen = new Set<number>()
    for (let d = 1; d <= 14; d++) {
      seen.add(variantIndex(`2026-11-${String(d).padStart(2, '0')}`, 'line', 2))
    }
    expect(seen).toEqual(new Set([0, 1]))
  })
})

describe('ideaName', () => {
  it('prefers the short name, else the first sentence', () => {
    expect(ideaName({ name: 'Broadcasting', text: 'Whatever.' })).toBe('Broadcasting')
    expect(ideaName({ name: null, text: 'Arrays stretch to match. More here.' })).toBe(
      'Arrays stretch to match'
    )
  })
})
