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
    maths: [
      'A graph that answers back',
      'The plane under a map',
      'Vectors and shapes',
      'Change and area',
      'Turning',
      'Chance and data'
    ],
    science: [
      'Motion and forces',
      'Waves and oscillations',
      'Fields and circuits',
      'Particles',
      'Living systems',
      'A measured relation'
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

  /** Maths and Science teach richer pictures, so they carry more than one example. */
  const EXAMPLES = { programming: 1, maths: 3, science: 3, 'how-things-work': 1 }
  const examples = (body: string): string[] =>
    [...body.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1])

  it.each(VISUAL_SKILL_IDS)('%s has its complete examples, each with tests that pass', (id) => {
    const { body } = visualSkill(id)
    const all = examples(body)
    expect(all).toHaveLength(EXAMPLES[id])
    for (const js of all) {
      const v = openVisual(js)
      expect(v.probe.errors).toEqual([])
      const tests = v.probe.runTests()
      expect(tests.length).toBeGreaterThan(0)
      expect(tests.filter((t) => !t.ok)).toEqual([])
      // Every step (every scene of a watch) with its question still open, then answered.
      for (const after of [false, true]) {
        if (after) v.probe.reveal()
        for (let i = 0; i < Math.max(1, v.probe.steps); i++) v.probe.goto(i)
      }
      for (const c of v.probe.controls) for (const value of c.values) v.probe.set(c.name, value)
      expect(v.probe.errors).toEqual([])
    }
  })

  it('the maths and science examples mix watches and hands-on pictures, on planes and canvases', () => {
    const shown = (['maths', 'science'] as const).flatMap((id) =>
      examples(visualSkill(id).body).map((js) => {
        const v = openVisual(js)
        const plane = !!v.document.querySelector('.lc-plot svg')
        const canvas = !!v.document.querySelector('.sp-stage canvas')
        expect(plane || canvas).toBe(true)
        return { kind: v.probe.kind, canvas }
      })
    )
    expect(shown.filter((s) => s.kind === 'watch').length).toBeGreaterThanOrEqual(2)
    expect(shown.filter((s) => s.kind === 'hands-on').length).toBeGreaterThanOrEqual(2)
    // Fourier circles, the colours of a complex function, and a field of drifting specks.
    expect(shown.filter((s) => s.canvas).length).toBe(3)
  })

  it('the hands-on projectile hides where it lands until the prediction is made', () => {
    const js = examples(visualSkill('science').body).find((b) => b.includes('flight'))!
    const v = openVisual(js)
    expect(v.text()).toContain('how far away does it land')
    expect(v.document.querySelector('.lc-plot')!.textContent).not.toContain('35.3 m')
    v.probe.reveal()
    expect(v.document.querySelector('.lc-plot')!.textContent).toContain('35.3 m')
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
