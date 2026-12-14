import { describe, expect, it } from 'vitest'
import { matchTemplate, subjectIdFor } from '../../src/core/subjects/templates'
import { CATALOG } from '../../src/core/subjects/catalog'

describe('matchTemplate', () => {
  it('matches an IB subject at the same level', () => {
    const m = matchTemplate('ib', { name: 'Maths AA', level: 'HL' }, CATALOG)
    expect(m?.id).toBe('math-aa-hl')
  })

  it('reads the level from the end of the name', () => {
    expect(matchTemplate('ib', { name: 'Mathematics: AA HL', level: null }, CATALOG)?.id).toBe(
      'math-aa-hl'
    )
  })

  it('does not match another programme', () => {
    expect(matchTemplate('a-level', { name: 'Maths AA', level: 'HL' }, CATALOG)).toBeNull()
    expect(matchTemplate(null, { name: 'Maths AA', level: 'HL' }, CATALOG)).toBeNull()
  })

  it('does not match another level', () => {
    expect(matchTemplate('ib', { name: 'Maths AA SL', level: null }, CATALOG)).toBeNull()
    expect(matchTemplate('ib', { name: 'Maths AA', level: 'SL' }, CATALOG)).toBeNull()
  })
})

describe('subjectIdFor', () => {
  it('makes a unique id', () => {
    expect(subjectIdFor('Further Maths', 'A2', new Set())).toBe('further-maths-a2')
    expect(subjectIdFor('Further Maths', 'A2', new Set(['further-maths-a2']))).toBe(
      'further-maths-a2-2'
    )
    expect(
      subjectIdFor('Further Maths', 'A2', new Set(['further-maths-a2', 'further-maths-a2-2']))
    ).toBe('further-maths-a2-3')
    expect(subjectIdFor('Art & Design', null, new Set())).toBe('art-design')
  })
})
