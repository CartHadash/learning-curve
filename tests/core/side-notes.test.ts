import { describe, expect, it } from 'vitest'
import { buildSideContext, formatSideNotes } from '../../src/core/engine/side-notes'

describe('buildSideContext', () => {
  const base = {
    goal: 'Distance from a point to a plane',
    planTitles: ['Normals', 'Projection'],
    lessonText: 'x'.repeat(10_000) + ' THE END',
    openCheck: 'What is the distance from (1,2,3)?',
    quote: 'the drop runs along the normal',
    history: [{ question: 'Why the normal?', answer: 'Because it is perpendicular.' }],
    question: 'And why is that the shortest?'
  }

  it('carries the goal, the passage, the thread so far and the new question', () => {
    const t = buildSideContext(base)
    expect(t).toContain('Distance from a point to a plane')
    expect(t).toContain('"the drop runs along the normal"')
    expect(t).toContain('Why the normal?')
    expect(t).toContain('Because it is perpendicular.')
    expect(t.trim().endsWith('And why is that the shortest?')).toBe(true)
  })

  it('keeps only the recent end of a long lesson', () => {
    const t = buildSideContext(base)
    expect(t).toContain('THE END')
    expect(t.length).toBeLessThan(8000)
  })

  it('names the open question so the helper does not give its answer away', () => {
    expect(buildSideContext(base)).toMatch(
      /do not give away[\s\S]*What is the distance from \(1,2,3\)\?/i
    )
    expect(buildSideContext({ ...base, openCheck: null })).not.toMatch(/give away/i)
  })
})

describe('formatSideNotes', () => {
  it('reports side questions to the teacher as background, not as proof of understanding', () => {
    const t = formatSideNotes([
      {
        id: 'e1',
        quote: 'shadow on n',
        question: 'What is a shadow here?',
        answer: 'The projection.'
      }
    ])
    expect(t).toMatch(/side question/i)
    expect(t).toMatch(/not.*proof|doesn.t show/i)
    expect(t).toContain('"shadow on n"')
    expect(t).toContain('What is a shadow here?')
    expect(t).toContain('The projection.')
    expect(formatSideNotes([])).toBe('')
  })
})
