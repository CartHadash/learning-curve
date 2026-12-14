import { describe, expect, it } from 'vitest'
import { paperHtml } from '../../src/main/papers/paper-html'
import type { Paper, PaperQuestion } from '../../src/core/papers/types'

const paper: Paper = {
  id: 'p',
  title: 'Vectors practice paper',
  description: '',
  subject: 'Math AA HL',
  paper: 'Paper 1',
  topics: ['Vectors'],
  minutes: 30,
  calculator: false,
  mix: 'mixed',
  model: 'sonnet',
  effort: 'medium',
  status: 'ready',
  error: null,
  createdAt: ''
}
const questions: PaperQuestion[] = [
  {
    id: 'q1',
    paperId: 'p',
    position: 1,
    topic: 'Vectors',
    pastQuestionId: null,
    source: null,
    parts: [
      {
        label: 'a',
        prompt: 'Find a vector normal to $2x-y+3z=5$.',
        marks: 2,
        kind: 'math',
        scheme: [{ code: 'A', marks: 2, text: 'SECRET-SCHEME (2,-1,3)' }]
      },
      {
        label: 'b',
        prompt: 'Hence find the distance.',
        marks: 4,
        kind: 'math',
        scheme: [{ code: 'M', marks: 4, text: 'projection' }]
      }
    ]
  },
  {
    id: 'q2',
    paperId: 'p',
    position: 2,
    topic: 'Vectors',
    pastQuestionId: 3,
    source: 'May 2023 TZ1 Paper 1, question 4',
    parts: [
      {
        label: 'a',
        prompt: 'Show that…',
        marks: 5,
        kind: 'explain',
        scheme: [{ code: 'R', marks: 5, text: 'r' }]
      }
    ]
  }
]

describe('paperHtml', () => {
  it('numbers questions and shows marks per part, with the time and total', () => {
    const html = paperHtml(paper, questions, { withScheme: false })
    expect(html).toContain('Vectors practice paper')
    expect(html).toContain('30 minutes')
    expect(html).toContain('No calculator')
    expect(html).toContain('11 marks')
    expect(html).toMatch(/1\.<\/span>/)
    expect(html).toContain('[2]')
    expect(html).toContain('[4]')
    expect(html).toContain('<math')
  })

  it('leaves the markscheme out unless asked, and labels past questions', () => {
    expect(paperHtml(paper, questions, { withScheme: false })).not.toContain('SECRET-SCHEME')
    const ms = paperHtml(paper, questions, { withScheme: true })
    expect(ms).toContain('SECRET-SCHEME')
    expect(ms).toContain('A2')
    expect(paperHtml(paper, questions, { withScheme: false })).toContain(
      'May 2023 TZ1 Paper 1, question 4'
    )
  })

  it('escapes text so a prompt cannot inject markup', () => {
    const q = {
      ...questions[0],
      parts: [{ ...questions[0].parts[0], prompt: '<script>alert(1)</script>' }]
    }
    expect(paperHtml(paper, [q], { withScheme: false })).not.toContain('<script>')
  })

  it('a single-part question keeps its mark in the right-hand column', () => {
    const single: PaperQuestion = { ...questions[0], id: 'q9', parts: [questions[0].parts[0]] }
    const html = paperHtml(paper, [single], { withScheme: false })
    // Three cells in every part (label, prompt, marks), so the marks land in the right column.
    expect(html).toMatch(/<div class="part"><span class="label"><\/span><div class="prompt">/)
  })

  it('prints a real question shown as a picture as its page band instead of retyped text', () => {
    const band = 'data:image/jpeg;base64,AAAA'
    const html = paperHtml(paper, questions, {
      withScheme: false,
      pictures: { q2: [band] }
    })
    expect(html).toContain(`<img class="picture" src="${band}"`)
    expect(html).not.toContain('Show that…')
    // The other question keeps its text, and the markscheme still prints the parts.
    expect(html).toContain('Hence find the distance.')
    const ms = paperHtml(paper, questions, { withScheme: true, pictures: { q2: [band] } })
    expect(ms).toContain(band)
    expect(ms).toContain('Show that…')
  })

  it('takes only JPEG data pictures, never an outside address', () => {
    const html = paperHtml(paper, questions, {
      withScheme: false,
      pictures: { q2: ['https://example.com/x.jpg', 'data:image/jpeg;base64,A"onerror="x'] }
    })
    expect(html).not.toContain('example.com')
    expect(html).not.toContain('onerror')
    expect(html).toContain('Show that…')
  })
})
