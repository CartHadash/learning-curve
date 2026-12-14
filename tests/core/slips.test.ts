import { describe, expect, it } from 'vitest'
import {
  oneLine,
  replyExcerpt,
  slipsMarkdown,
  type SlipLabels,
  type SlipRow
} from '../../src/core/slips/slips'
import { validateToolCall, type ToolContext } from '../../src/core/engine/validate-tools'
import { LESSON_TOOLS, PRACTICE_TOOLS } from '../../src/core/engine/tool-schemas'

// Made-up data only.
const teaching: ToolContext = {
  phase: 'teaching',
  pendingCheckId: 'c1',
  hasProbe: true,
  planIds: ['n1']
}

describe('note_slip validation', () => {
  it('is a lesson tool, not a practice one', () => {
    expect(LESSON_TOOLS).toContain('note_slip')
    expect(PRACTICE_TOOLS).not.toContain('note_slip')
  })
  it('accepts each kind, even while a check is waiting', () => {
    for (const kind of ['misread', 'wrong', 'unclear', 'tool-failure'])
      expect(
        validateToolCall(
          'note_slip',
          { kind, what: 'The question came through garbled.' },
          teaching
        ).ok
      ).toBe(true)
  })
  it('refuses an unknown kind, an empty or blank what, and texts over 300 characters', () => {
    const bad = [
      { kind: 'typo', what: 'x' },
      { kind: 'wrong', what: '' },
      { kind: 'wrong', what: '   ' },
      { kind: 'wrong', what: 'x'.repeat(301) },
      { kind: 'wrong', what: 'x', fix: 'y'.repeat(301) }
    ]
    for (const args of bad) expect(validateToolCall('note_slip', args, teaching).ok).toBe(false)
    expect(
      validateToolCall(
        'note_slip',
        { kind: 'wrong', what: 'x'.repeat(300), fix: 'y'.repeat(300) },
        teaching
      ).ok
    ).toBe(true)
  })
  it('is refused in practice sessions', () => {
    const r = validateToolCall(
      'note_slip',
      { kind: 'wrong', what: 'x' },
      {
        ...teaching,
        practice: {
          open: null,
          owed: [],
          heEnded: false,
          hintAsked: false,
          stage: 'mixed',
          done: false
        }
      }
    )
    expect(r.ok).toBe(false)
  })
})

describe('slip texts', () => {
  it('keeps a reply’s end or start within 600 characters', () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ')
    const end = replyExcerpt(long, 'end')
    const start = replyExcerpt(long, 'start')
    expect(end.length).toBeLessThanOrEqual(600)
    expect(end.startsWith('…')).toBe(true)
    expect(end.endsWith('word199')).toBe(true)
    expect(start.length).toBeLessThanOrEqual(600)
    expect(start.startsWith('word0')).toBe(true)
    expect(replyExcerpt('  short  ', 'end')).toBe('short')
  })
  it('makes one line', () => {
    expect(oneLine(' a\n b  c ', 3)).toBe('a b')
  })
})

describe('slipsMarkdown', () => {
  const labels: SlipLabels = {
    title: 'Tutor mistakes',
    tutor: 'Tutor',
    learner: 'You',
    kind: {
      misread: 'Misread',
      wrong: 'Wrong',
      unclear: 'Unclear',
      'tool-failure': 'Tool failure'
    },
    lesson: 'Lesson',
    noLesson: 'deleted lesson',
    model: 'Model',
    fix: 'Fix',
    reply: 'Reply',
    noNote: 'No note'
  }
  const base: SlipRow = {
    id: 1,
    at: '2026-12-14T10:05:00.000Z',
    source: 'tutor',
    kind: 'tool-failure',
    what: 'The commands failed because T1 was never set.',
    fix: 'Set T1 first.',
    sessionId: 's1',
    stepId: 'n2',
    model: 'sonnet',
    provider: 'claude',
    replyExcerpt: 'Line one\nLine two',
    messageId: null,
    lesson: 'Made-up lesson'
  }
  it('writes each slip with its lesson, model, what, fix and reply', () => {
    const md = slipsMarkdown(
      [
        base,
        {
          ...base,
          id: 2,
          source: 'learner',
          kind: 'wrong',
          what: '',
          fix: null,
          lesson: null,
          replyExcerpt: null
        }
      ],
      labels
    )
    expect(md).toContain('# Tutor mistakes')
    expect(md).toContain('## 2026-12-14 10:05 · Tutor · Tool failure')
    expect(md).toContain('- Lesson: Made-up lesson (n2)')
    expect(md).toContain('- Model: sonnet, claude')
    expect(md).toContain('- Fix: Set T1 first.')
    expect(md).toContain('> Line one\n> Line two')
    expect(md).toContain('· You · Wrong')
    expect(md).toContain('- Lesson: deleted lesson (n2)')
    expect(md).toContain('- No note')
  })
})
