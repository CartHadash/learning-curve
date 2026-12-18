import { describe, expect, it } from 'vitest'
import { lessonTools } from '../../src/core/engine/phase-tools'
import { LESSON_TOOLS } from '../../src/core/engine/tool-schemas'

const LOOKUPS = [
  'search_library',
  'read_pages',
  'book_contents',
  'view_page',
  'search_graph',
  'find_sections',
  'find_questions'
]
const off = { holdPlan: false, styleWanted: false }
const sorted = (a: readonly string[]): string[] => [...a].sort()

describe('lessonTools', () => {
  it('probing asks, checks and closes the probe, and plans in the same turn unless study time waits', () => {
    expect(sorted(lessonTools('probing', off))).toEqual(
      sorted([
        'ask_question',
        'ask_check',
        'probe_done',
        'set_plan',
        'name_lesson',
        'note_slip',
        'regrade',
        ...LOOKUPS
      ])
    )
    expect(lessonTools('probing', { ...off, holdPlan: true })).not.toContain('set_plan')
  })

  it('planning draws the plan, and offers a voice only when one may be suggested', () => {
    expect(sorted(lessonTools('planning', off))).toEqual(
      sorted(['ask_question', 'set_plan', 'name_lesson', 'note_slip', ...LOOKUPS])
    )
    expect(lessonTools('planning', { ...off, styleWanted: true })).toContain('suggest_style')
    // His answers are read in probing and teaching turns; planning has none to re-mark.
    expect(lessonTools('planning', off)).not.toContain('regrade')
  })

  it('teaching has the checks, steps, visuals, re-plans and the end, but not the probe', () => {
    const t = lessonTools('teaching', { holdPlan: true, styleWanted: true })
    for (const name of [
      'ask_question',
      'ask_check',
      'set_plan',
      'set_current_node',
      'lesson_done',
      'make_demo',
      'show_visual',
      'name_lesson',
      'note_slip',
      'regrade',
      ...LOOKUPS
    ])
      expect(t).toContain(name)
    expect(t).not.toContain('probe_done')
    expect(t).not.toContain('suggest_style')
  })

  it('a finished lesson only names itself and notes slips', () => {
    expect(lessonTools('done', off)).toEqual(['name_lesson', 'note_slip'])
  })

  it('keeps the order of LESSON_TOOLS, so a phase always sends its tools the same way', () => {
    for (const phase of ['probing', 'planning', 'teaching', 'done'] as const) {
      const t = lessonTools(phase, off)
      expect(t).toEqual(LESSON_TOOLS.filter((x) => t.includes(x)))
    }
  })
})
