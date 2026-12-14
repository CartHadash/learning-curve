import { describe, expect, it } from 'vitest'
import { MAX_VISUAL_SKILL_CHARS, parseVisualSkill } from '../../src/core/engine/visual-skill'

const good = '---\nname: Programming\nwhen: code or data structures\n---\n\nPick a pattern.\n'

describe('parseVisualSkill', () => {
  it('reads the header and the instructions', () => {
    expect(parseVisualSkill('programming', good)).toEqual({
      ok: true,
      skill: {
        id: 'programming',
        name: 'Programming',
        when: 'code or data structures',
        body: 'Pick a pattern.'
      }
    })
  })

  it.each([
    ['no header', 'Pick a pattern.'],
    ['no name', '---\nwhen: code\n---\nPick.'],
    ['no when', '---\nname: Programming\n---\nPick.'],
    ['no instructions', '---\nname: Programming\nwhen: code\n---\n']
  ])('refuses a file with %s', (_, raw) => {
    const r = parseVisualSkill('programming', raw)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.problem).not.toBe('')
  })

  it('refuses a file over the limit and takes one right at it', () => {
    const room = MAX_VISUAL_SKILL_CHARS - good.length
    expect(parseVisualSkill('programming', good + 'x'.repeat(room)).ok).toBe(true)
    expect(parseVisualSkill('programming', good + 'x'.repeat(room + 1)).ok).toBe(false)
  })
})
