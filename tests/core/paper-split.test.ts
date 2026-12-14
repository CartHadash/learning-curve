import { describe, expect, it } from 'vitest'
import { parseSplit } from '../../src/core/papers/split'
import { styleProfile } from '../../src/core/papers/style'

const block = (o: unknown): string => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``
const q = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  number: '1',
  pages: [2, 2],
  topic: 'Vectors',
  commandTerms: ['Find'],
  marks: 5,
  text: 'Find a vector normal to the plane 2x - y + 3z = 5.',
  ...o
})

describe('parseSplit', () => {
  it('splits a paper into numbered questions with marks and pages', () => {
    const r = parseSplit(
      block({ questions: [q(), q({ number: '2', pages: [3, 4], marks: 7 })] }),
      10
    )
    expect(r.ok).toBe(true)
    expect(r.ok && r.value.map((x) => [x.number, x.pages, x.marks])).toEqual([
      ['1', [2, 2], 5],
      ['2', [3, 4], 7]
    ])
  })

  it("a question whose part marks don't add up is kept and flagged", () => {
    const parts = [
      { label: 'a', prompt: 'Find n.', marks: 2, kind: 'math' },
      { label: 'b', prompt: 'Find d.', marks: 2, kind: 'math' }
    ]
    const r = parseSplit(block({ questions: [q({ parts })] }), 10)
    expect(r.ok && r.value[0]).toMatchObject({ needsCheck: true, marks: 5 })
  })

  it('keeps scheme points on parts and drops malformed questions one by one', () => {
    const parts = [
      {
        label: 'a',
        prompt: 'Find n.',
        marks: 5,
        kind: 'math',
        scheme: [
          { code: 'M', marks: 1, text: 'reads coefficients' },
          { code: 'A', marks: 4, text: '(2,-1,3)' }
        ]
      }
    ]
    const r = parseSplit(
      block({ questions: [q({ parts }), { number: 3 }, q({ number: '4', pages: [40, 41] })] }),
      10
    )
    expect(r.ok && r.value.map((x) => x.number)).toEqual(['1', '4'])
    expect(r.ok && r.value[0].parts[0].scheme).toHaveLength(2)
    expect(r.ok && r.value[1].pages).toEqual([10, 10])
    expect(r.ok && r.value[1].needsCheck).toBe(true)
  })

  it('rejects a reply with no json', () => {
    expect(parseSplit('I could not read it.', 4).ok).toBe(false)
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
