import { describe, expect, it } from 'vitest'
import { ideaSubjects, lessonColour, subjectAnchors } from '../../src/core/graph/subjects'

describe('ideaSubjects', () => {
  const sessionSubject = new Map([
    ['L-maths', 'math-aa-hl'],
    ['L-physics', 'physics-sl']
  ])
  const fileSessions = new Map([
    ['7', ['L-untagged', 'L-maths']],
    ['8', ['L-untagged']]
  ])

  it("takes a lesson's subject, or a file's through the lessons that used it", () => {
    const got = ideaSubjects({
      ideas: [
        { id: 1, sources: ['session:L-physics'] },
        { id: 2, sources: ['file:7'] },
        { id: 3, sources: ['session:L-untagged', 'session:L-maths'] },
        { id: 4, sources: ['file:8'] },
        { id: 5, sources: [] }
      ],
      sessionSubject,
      fileSessions
    })
    expect([...got]).toEqual([
      [1, 'physics-sl'],
      [2, 'math-aa-hl'],
      [3, 'math-aa-hl'],
      [4, null],
      [5, null]
    ])
  })
})

describe('subjectAnchors', () => {
  const W = 1000
  it('puts a single subject in the middle', () => {
    expect(subjectAnchors([{ id: 'a', count: 3 }], W).get('a')).toEqual({ x: 500, y: 500 })
  })

  it('spaces several around the middle, biggest first from the top, Other last', () => {
    const a = subjectAnchors(
      [
        { id: '', count: 9 },
        { id: 'small', count: 1 },
        { id: 'big', count: 5 }
      ],
      W
    )
    expect([...a.keys()]).toEqual(['big', 'small', ''])
    const big = a.get('big')!
    expect(big.x).toBeCloseTo(500)
    expect(big.y).toBeLessThan(500)
  })

  it('keeps eight subjects inside the field and well apart', () => {
    const subjects = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, count: 10 - i }))
    const pts = [...subjectAnchors(subjects, W).values()]
    for (const p of pts) {
      expect(p.x).toBeGreaterThan(0)
      expect(p.x).toBeLessThan(W)
      expect(p.y).toBeGreaterThan(0)
      expect(p.y).toBeLessThan(W)
    }
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThan(W * 0.15)
  })
})

describe('lessonColour', () => {
  it('is stable per lesson and differs between lessons', () => {
    expect(lessonColour('session:a')).toBe(lessonColour('session:a'))
    expect(lessonColour('session:a')).not.toBe(lessonColour('session:b'))
    expect(lessonColour('session:a')).toMatch(/^hsl\(\d+, 55%, 58%\)$/)
  })
})
