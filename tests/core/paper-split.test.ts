import { describe, expect, it } from 'vitest'
import { parseParts } from '../../src/core/papers/split'
import { styleProfile } from '../../src/core/papers/style'

const block = (o: unknown): string => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

describe('parseParts', () => {
  it('keeps scheme points on parts and drops malformed parts one by one', () => {
    const parts = [
      {
        label: 'a',
        prompt: 'Find n.',
        marks: 5,
        kind: 'math',
        scheme: [
          { code: 'M', marks: 1, text: 'reads coefficients' },
          { code: 'A', marks: 4, text: '(2,-1,3)' },
          { code: 'Q', marks: 1, text: 'not a scheme code' }
        ]
      },
      { label: 'b' },
      { label: 'c', prompt: 'Explain why.', marks: 2, kind: 'odd' }
    ]
    const r = parseParts(block({ parts }))
    expect(r?.map((p) => p.label)).toEqual(['a', 'c'])
    expect(r?.[0].scheme).toHaveLength(2)
    expect(r?.[1].kind).toBe('explain')
  })

  it('gives null for a reply with no json or no readable parts', () => {
    expect(parseParts('I could not read it.')).toBeNull()
    expect(parseParts(block({ parts: [{ label: 'a' }] }))).toBeNull()
  })
})

describe('styleProfile', () => {
  it('counts command terms and marks', () => {
    const p = styleProfile([
      { commandTerms: ['Find', 'Show that'], marks: 4, parts: [] },
      { commandTerms: ['Find'], marks: 8, parts: [{}, {}] }
    ] as never)
    expect(p.questions).toBe(2)
    expect(p.marks).toEqual({ min: 4, max: 8, mean: 6 })
    expect(p.commandTerms[0]).toEqual({ term: 'Find', count: 2 })
  })
})
