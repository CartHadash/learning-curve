import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import { validateToolCall, type ToolContext } from '../../src/core/engine/validate-tools'
import {
  LESSON_TOOLS,
  PRACTICE_TOOLS,
  SETUP_TOOLS,
  TOOL_DESCRIPTIONS,
  TOOL_SHAPES,
  type noteProfileShape
} from '../../src/core/engine/tool-schemas'
import { PROGRAMME_KINDS, type ProfilePatch } from '../../src/core/profile/profile'

const base: ToolContext = {
  phase: 'probing',
  pendingCheckId: null,
  hasProbe: false,
  planIds: []
}
const setup = (subjects: number): ToolContext => ({
  ...base,
  setup: { subjects, personaIds: ['coach', 'quiet'] }
})
const SUMMARY = 'Studies IB Year 2 with HL maths and physics, prefers worked examples over theory.'

describe('setup tools', () => {
  it('setup_done is refused until a subject is saved', () => {
    const r = validateToolCall('setup_done', { summary: SUMMARY }, setup(0))
    expect(r).toEqual({
      ok: false,
      error:
        'Not yet: no subject is saved. Find out what they study, save it with note_profile, then call setup_done.'
    })
  })

  it('setup_done passes with one subject', () => {
    const r = validateToolCall('setup_done', { summary: SUMMARY }, setup(1))
    expect(r).toEqual({ ok: true, value: { name: 'setup_done', args: { summary: SUMMARY } } })
  })

  it('setup_done refuses a too-short summary', () => {
    expect(validateToolCall('setup_done', { summary: 'short' }, setup(1)).ok).toBe(false)
  })

  it('note_profile passes a good patch', () => {
    const r = validateToolCall(
      'note_profile',
      {
        programmeKind: 'ib',
        persona: 'coach',
        subjects: [{ name: ' Physics ', level: 'HL', examDate: '2027-05-10' }]
      },
      setup(0)
    )
    expect(r.ok).toBe(true)
    if (r.ok && r.value.name === 'note_profile')
      expect(r.value.args.subjects?.[0].name).toBe('Physics')
  })

  it('note_profile refuses an unknown persona, naming the valid ids', () => {
    const r = validateToolCall('note_profile', { persona: 'pirate' }, setup(0))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('coach, quiet')
  })

  it('note_profile refuses a bad exam date', () => {
    const r = validateToolCall(
      'note_profile',
      { subjects: [{ name: 'Maths', examDate: '10 May 2027' }] },
      setup(0)
    )
    expect(r.ok).toBe(false)
  })

  it('note_profile refuses a blank subject name', () => {
    expect(validateToolCall('note_profile', { subjects: [{ name: '   ' }] }, setup(0)).ok).toBe(
      false
    )
  })

  it('note_profile refuses an unknown programme kind', () => {
    expect(validateToolCall('note_profile', { programmeKind: 'nope' }, setup(0)).ok).toBe(false)
  })

  it('setup tools are refused in a lesson', () => {
    expect(validateToolCall('note_profile', { stage: 'Year 2' }, base).ok).toBe(false)
    expect(validateToolCall('setup_done', { summary: SUMMARY }, base).ok).toBe(false)
  })

  it('lesson tools other than ask_question are refused in setup', () => {
    expect(validateToolCall('probe_done', {}, setup(1)).ok).toBe(false)
  })

  it('ask_question still works in setup', () => {
    const r = validateToolCall(
      'ask_question',
      { words: 'Here is the next one.', question: 'What do you study?' },
      setup(0)
    )
    expect(r.ok).toBe(true)
  })

  it('the tool sets are separate', () => {
    expect(SETUP_TOOLS).toEqual(['ask_question', 'note_profile', 'setup_done'])
    for (const t of ['note_profile', 'setup_done'] as const) {
      expect(LESSON_TOOLS).not.toContain(t)
      expect(PRACTICE_TOOLS).not.toContain(t)
      expect(TOOL_DESCRIPTIONS[t].length).toBeGreaterThan(20)
    }
    expect(Object.keys(TOOL_SHAPES)).toContain('note_profile')
    expect(PROGRAMME_KINDS).toHaveLength(6)
  })

  it('note_profile arguments fit ProfilePatch', () => {
    type Args = z.infer<z.ZodObject<typeof noteProfileShape>>
    expectTypeOf<Args>().toExtend<ProfilePatch>()
  })
})
