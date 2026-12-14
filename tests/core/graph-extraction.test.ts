import { describe, expect, it } from 'vitest'
import { cleanName, cleanNote, parseExtraction } from '../../src/core/graph/extraction'
import { lessonText } from '../../src/core/graph/lesson-text'
import type { Check, Message, Session } from '../../src/core/types'

const block = (o: unknown): string => `Here you go.\n\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

describe('parseExtraction', () => {
  it('reads ideas, reuses and chains from a json block', () => {
    const r = parseExtraction(
      block({
        propositions: [{ key: 'p1', text: 'The normal of ax+by+cz=d is (a,b,c)' }],
        reuse: [{ key: 'r1', id: 7 }],
        chains: [{ premises: ['p1'], conclusion: 'r1', note: 'read off the coefficients' }]
      }),
      new Set([7])
    )
    expect(r).toEqual({
      ok: true,
      value: {
        propositions: [{ key: 'p1', text: 'The normal of ax+by+cz=d is (a,b,c)' }],
        reuse: [{ key: 'r1', id: 7 }],
        chains: [{ premises: ['p1'], conclusion: 'r1', note: 'read off the coefficients' }],
        next: [],
        learnedNext: []
      }
    })
  })

  it('rejects text with no json', () => {
    const r = parseExtraction('I could not find any ideas, sorry.', new Set())
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/json/i)
  })

  it('drops a chain with an unknown key and a reuse of an unknown id, keeping the rest', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', text: 'A vector has size and direction' },
          { key: 'p2', text: 'Unit vectors have length one' }
        ],
        reuse: [{ key: 'r1', id: 99 }],
        chains: [
          { premises: ['p1'], conclusion: 'p2' },
          { premises: ['p1', 'nope'], conclusion: 'p2' },
          { premises: ['r1'], conclusion: 'p2' }
        ]
      }),
      new Set([1])
    )
    expect(r.ok && r.value.reuse).toEqual([])
    expect(r.ok && r.value.chains).toEqual([{ premises: ['p1'], conclusion: 'p2' }])
    expect(r.ok && r.value.propositions).toHaveLength(2)
  })

  it('drops a chain that concludes one of its own premises', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', text: 'A vector has size and direction' },
          { key: 'p2', text: 'Unit vectors have length one' }
        ],
        chains: [{ premises: ['p1', 'p2'], conclusion: 'p2' }]
      }),
      new Set()
    )
    expect(r.ok && r.value.chains).toEqual([])
  })

  it('drops claims that are too short or too long', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', text: 'Short' },
          { key: 'p2', text: 'x'.repeat(281) },
          { key: 'p3', text: 'A plane has a normal vector' }
        ]
      }),
      new Set()
    )
    expect(r.ok && r.value.propositions.map((p) => p.key)).toEqual(['p3'])
  })

  it('drops only the malformed entries, keeping the good ideas', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', text: 'A plane has a normal vector' },
          { key: 'p2', text: 42 },
          { key: 'p3', text: 'Unit vectors have length one' }
        ],
        reuse: [{ key: 'r1', id: '7' }],
        chains: [
          { premises: [12], conclusion: 'p1' },
          { premises: ['p1'], conclusion: 'p3' }
        ]
      }),
      new Set([7])
    )
    expect(r.ok).toBe(true)
    expect(r.ok && r.value.propositions.map((p) => p.key)).toEqual(['p1', 'p3'])
    expect(r.ok && r.value.chains).toEqual([{ premises: ['p1'], conclusion: 'p3' }])
  })

  it("reads an idea's area, tag and example, and a reuse's example", () => {
    const r = parseExtraction(
      block({
        propositions: [
          {
            key: 'p1',
            text: 'Broadcasting aligns shapes from the right',
            example: '  (8,1) with (5,) gives (8,5) ',
            area: 'Programming',
            tag: 'NumPy'
          }
        ],
        reuse: [{ key: 'r1', id: 7, example: 'x[::2] is a view' }]
      }),
      new Set([7])
    )
    expect(r.ok && r.value.propositions[0]).toEqual({
      key: 'p1',
      text: 'Broadcasting aligns shapes from the right',
      example: '(8,1) with (5,) gives (8,5)',
      area: 'Programming',
      tag: 'NumPy'
    })
    expect(r.ok && r.value.reuse[0]).toEqual({ key: 'r1', id: 7, example: 'x[::2] is a view' })
  })

  it('cuts an example at 300 characters', () => {
    const r = parseExtraction(
      block({
        propositions: [{ key: 'p1', text: 'A long example idea', example: 'x'.repeat(400) }]
      }),
      new Set()
    )
    expect(r.ok && r.value.propositions[0].example).toHaveLength(300)
  })

  it('keeps at most 2 next ideas, with their keys, and only learned next ideas it knows', () => {
    const r = parseExtraction(
      block({
        propositions: [{ key: 'p1', text: 'Broadcasting aligns shapes from the right' }],
        next: [
          { text: 'Vectorising loops with broadcasting', after: ['p1', 'zz'], area: 'Programming' },
          { text: 'Einstein summation with einsum', after: ['p1'] },
          { text: 'Memory layout and strides', after: [] }
        ],
        learnedNext: [3, 99]
      }),
      new Set(),
      new Set([3])
    )
    expect(r.ok && r.value.next).toEqual([
      { text: 'Vectorising loops with broadcasting', after: ['p1'], area: 'Programming' },
      { text: 'Einstein summation with einsum', after: ['p1'] }
    ])
    expect(r.ok && r.value.learnedNext).toEqual([3])
  })

  it('caps the result at 4 section-sized new ideas, keeping chains among them', () => {
    const propositions = Array.from({ length: 50 }, (_, i) => ({
      key: `p${i}`,
      text: `Idea number ${i} about planes`
    }))
    const chains = Array.from({ length: 30 }, (_, i) => ({
      premises: [`p${i}`],
      conclusion: `p${i + 1}`
    }))
    const r = parseExtraction(block({ propositions, chains }), new Set())
    expect(r.ok && r.value.propositions).toHaveLength(4)
    expect(r.ok && r.value.chains).toHaveLength(3)
  })
})

const session: Session = {
  id: 's',
  title: 'Distance from a point to a plane',
  goal: 'Distance from a point to a plane',
  phase: 'teaching',
  sdkSessionId: null,
  probe: null,
  plan: [{ id: 'n1', title: 'Projection onto the normal', dependsOn: [], status: 'current' }],
  currentNodeId: 'n1',
  model: 'sonnet',
  effort: 'high',
  kind: 'lesson',
  targets: [],
  createdAt: '',
  updatedAt: ''
}
const msg = (seq: number, role: Message['role'], markdown: string): Message => ({
  id: `m${seq}`,
  sessionId: 's',
  seq,
  role,
  markdown,
  createdAt: ''
})

describe('names and notes (graph conciseness 2026-12-03)', () => {
  it('cleanName keeps a short heading and refuses the rest', () => {
    expect(cleanName('  Views vs copies ')).toBe('Views vs copies')
    expect(cleanName('A name that is much too long to be a label')).toBeUndefined()
    expect(cleanName('one two three four five')).toBeUndefined()
    expect(cleanName('')).toBeUndefined()
    expect(cleanName(undefined)).toBeUndefined()
  })

  it('cleanNote keeps a short note and refuses a long one', () => {
    expect(cleanNote('so writes show through')).toBe('so writes show through')
    expect(cleanNote('one two three four five six seven eight nine')).toBeUndefined()
    expect(cleanNote('x'.repeat(81))).toBeUndefined()
  })

  it('keeps names on ideas, reuses and next ideas; drops a bad name but keeps the idea', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', name: 'Views vs copies', text: 'Basic slices share memory with the array' },
          { key: 'p2', name: 'a name of far too many words', text: 'Fancy indexing returns a copy' }
        ],
        reuse: [{ key: 'r1', id: 7, name: 'Broadcasting' }],
        next: [{ name: 'Strides', text: 'How strides map indices to memory', after: ['p1'] }]
      }),
      new Set([7])
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.propositions[0].name).toBe('Views vs copies')
    expect(r.value.propositions[1]).toEqual({ key: 'p2', text: 'Fancy indexing returns a copy' })
    expect(r.value.reuse[0].name).toBe('Broadcasting')
    expect(r.value.next[0].name).toBe('Strides')
  })

  it('drops an over-long chain note but keeps the chain', () => {
    const r = parseExtraction(
      block({
        propositions: [
          { key: 'p1', text: 'A vector has size and direction' },
          { key: 'p2', text: 'Unit vectors have length one' }
        ],
        chains: [
          {
            premises: ['p1'],
            conclusion: 'p2',
            note: 'divide by the length so that the new vector keeps its direction'
          }
        ]
      }),
      new Set()
    )
    expect(r.ok && r.value.chains).toEqual([{ premises: ['p1'], conclusion: 'p2' }])
  })
})

describe('lessonText', () => {
  it('keeps the goal and recent teaching when it must be shortened', () => {
    const messages = [msg(1, 'learner', session.goal)]
    for (let i = 2; i <= 60; i++)
      messages.push(msg(i, 'teacher', `Teaching paragraph ${i}. ${'words '.repeat(30)}`))
    const text = lessonText({ session, messages, checks: [] }, 2000)
    expect(text.length).toBeLessThanOrEqual(2000)
    expect(text.startsWith('Goal: Distance from a point to a plane')).toBe(true)
    expect(text).toContain('Teaching paragraph 60.')
    expect(text).not.toContain('Teaching paragraph 2.')
    expect(text).toContain('Projection onto the normal')
  })

  it('marks a wrong prediction as a guess, not a mistake', () => {
    const check: Check = {
      id: 'c',
      sessionId: 's',
      messageSeq: 2,
      kind: 'choice',
      purpose: 'predict',
      prompt: 'Which path is shortest?',
      options: ['Straight to A', 'Along the normal'],
      correctIndex: 1,
      answer: { choiceIndex: 0 },
      verdict: 'incorrect',
      createdAt: ''
    }
    const text = lessonText({
      session,
      messages: [msg(1, 'learner', session.goal), msg(2, 'teacher', 'Before we start:')],
      checks: [check]
    })
    expect(text).toMatch(/guess/i)
    expect(text).not.toMatch(/incorrect/i)
  })
})
