import { describe, expect, it } from 'vitest'
import { VISUAL_SKILL_IDS } from '../../src/core/engine/visual-skill'
import { extractVisualCode } from '../../src/core/engine/demo'
import { visualSkill, visualSkillLines } from '../../src/main/engine/visual-skills'
import { openVisual } from './visual-harness'

describe('the built-in visual skills', () => {
  it('every one is a valid file', () => {
    // visualSkill throws on a file that doesn't parse.
    for (const id of VISUAL_SKILL_IDS) expect(visualSkill(id).id).toBe(id)
  })

  it('a missing or unknown skill becomes the one that covers everything', () => {
    for (const id of [undefined, null, '', 'cobol', 'toString'])
      expect(visualSkill(id).id).toBe('how-things-work')
  })

  it('gives the teacher one line per skill: its id and when to use it', () => {
    const lines = visualSkillLines().split('\n')
    expect(lines).toHaveLength(VISUAL_SKILL_IDS.length)
    for (const id of VISUAL_SKILL_IDS)
      expect(lines).toContain(`- \`${id}\`: ${visualSkill(id).when}`)
  })
})

describe('what the skills cover', () => {
  const PATTERNS = {
    programming: [
      'A grid',
      'A run',
      'Names and values',
      'A linked structure',
      'An algorithm in steps',
      'Growth'
    ],
    'how-things-work': [
      'A process',
      'Cause and effect',
      'Compare',
      'A timeline',
      'Parts of a whole',
      'A rule at work'
    ]
  }

  it.each(VISUAL_SKILL_IDS)('%s has every pattern, each with all its advice', (id) => {
    const sections = visualSkill(id).body.split('\n### ').slice(1)
    expect(sections.map((s) => s.split('\n')[0])).toEqual(PATTERNS[id])
    for (const s of sections)
      for (const part of ['**Show**', '**Change**', '**Ask**', '**The mistake to make visible:**'])
        expect(s).toContain(part)
  })

  it.each(VISUAL_SKILL_IDS)('%s has one complete example, with a question and tests', (id) => {
    const { body } = visualSkill(id)
    expect(body.match(/```js/g)).toHaveLength(1)
    const v = openVisual(extractVisualCode(body)!.js)
    expect(v.probe.errors).toEqual([])
    expect(v.probe.runTests().map((t) => t.ok)).toEqual([true, true])
    // Every step with its question still open, then answered.
    for (const after of [false, true]) {
      if (after) v.probe.reveal()
      for (let i = 0; i < Math.max(1, v.probe.steps); i++) v.probe.goto(i)
    }
    expect(v.probe.errors).toEqual([])
  })

  it('the question in the second example stays true when the slider moves under it', () => {
    const v = openVisual(extractVisualCode(visualSkill('how-things-work').body)!.js)
    v.probe.goto(1)
    expect(v.text()).toContain('Demand rose by 20')
    v.probe.set('shift', -20)
    expect(v.text()).toContain('Demand fell by 20')
    expect(v.text()).not.toContain('40') // the new price is the answer, so it is not shown yet
    v.probe.reveal()
    expect(v.text()).toContain('40')
  })

  it('programming is about programming, not one library', () => {
    const { body, when } = visualSkill('programming')
    for (const library of ['numpy', 'pandas'])
      expect((body + when).toLowerCase()).not.toContain(library)
    const grid = body.slice(body.indexOf('### A grid'), body.indexOf('### A run'))
    for (const use of ['slicing', 'filtering', 'joining']) expect(grid).toContain(use)
  })
})
