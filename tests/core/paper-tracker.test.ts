import { describe, expect, it } from 'vitest'
import { trackerMarkdown } from '../../src/core/papers/tracker'
import type { PastPaper, PastQuestion } from '../../src/core/papers/types'

const paper = (id: number, subject: string, session: string): PastPaper => ({
  id,
  fileId: id,
  subject,
  paper: 'Paper 1',
  session,
  markschemeFileId: null,
  kind: 'paper',
  status: 'done',
  error: null,
  createdAt: ''
})
const q = (
  id: number,
  pastPaperId: number,
  number: string,
  marks: number,
  done?: { at: string; score: number }
): PastQuestion => ({
  id,
  pastPaperId,
  number,
  pages: [1, 1],
  topic: number === '1' ? 'Vectors' : 'Calculus',
  commandTerms: [],
  marks,
  text: '',
  parts: [],
  schemeSource: null,
  needsCheck: false,
  doneAt: done?.at ?? null,
  score: done?.score ?? null,
  sourceKey: null,
  session: null,
  level: null,
  schemePages: null,
  useCount: 0,
  lastUsedAt: null,
  retype: null,
  showAs: null,
  hasFigure: false,
  crop: null
})

describe('trackerMarkdown', () => {
  const md = trackerMarkdown(
    [paper(1, 'Math AA HL', 'May 2023 TZ1'), paper(2, 'Physics SL', 'Nov 2022')],
    [q(1, 1, '1', 5, { at: '2026-11-18T09:00:00Z', score: 4 }), q(2, 1, '2', 7), q(3, 2, '1', 6)],
    new Date('2026-11-18T12:00:00Z')
  )

  it('writes a table per paper with done marks and scores', () => {
    expect(md).toContain('# Past papers tracker')
    expect(md).toContain('### Paper 1, May 2023 TZ1')
    expect(md).toContain('| Question | Topic | Marks | Done | Score | Date |')
    expect(md).toContain('| 1 | Vectors | 5 | ✓ | 4/5 | 18 Nov 2026 |')
    expect(md).toContain('| 2 | Calculus | 7 |  |  |  |')
  })

  it('summarises each subject', () => {
    expect(md).toContain('## Math AA HL')
    expect(md).toContain('1 of 2 questions done, 80% of their marks.')
    expect(md).toContain('## Physics SL')
    expect(md).toContain('0 of 1 questions done.')
  })

  it('flags a question that may have been cut off when it was read, with its pages', () => {
    const odd = { ...q(4, 1, '3', 8), pages: [4, 5] as [number, number], needsCheck: true }
    const out = trackerMarkdown([paper(1, 'Math AA HL', 'May 2023 TZ1')], [odd], new Date())
    expect(out).toContain('| 3 (check pages 4–5) |')
  })
})
