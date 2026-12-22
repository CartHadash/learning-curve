import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '../../src/main/engine/build-system-prompt'
import { LESSON_TOOLS, PROJECT_TOOLS } from '../../src/core/engine/tool-schemas'
import { VISUAL_KINDS, visualSkillLines } from '../../src/main/engine/visual-skills'

describe('buildSystemPrompt', () => {
  const prompt = buildSystemPrompt()

  it('includes every section in order', () => {
    const order = [
      '# Your role',
      '# Voice',
      '# How to write',
      '# Questions and checks',
      '# Phase 1: Probing',
      '# Phase 2: Planning',
      '# Phase 3: Teaching'
    ]
    const positions = order.map((h) => prompt.indexOf(h))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  it('points voice at the writing rules for lists and tables', () => {
    expect(prompt).toContain('How to write says when a list or a table serves better')
  })

  it('is identical on every call, so it can be cached', () => {
    expect(buildSystemPrompt()).toBe(prompt)
  })

  it('lists the visual skills in the teaching section, with no marker left over', () => {
    const teach = prompt.slice(prompt.indexOf('# Phase 3: Teaching'))
    expect(teach).toContain(visualSkillLines())
    expect(teach).toContain(VISUAL_KINDS)
    expect(VISUAL_KINDS).toContain('"A watch:"')
    expect(prompt).not.toContain('{{')
  })

  it('treats what he did inside a visual as low-weight exploration, never as a result', () => {
    const teach = prompt.slice(prompt.indexOf('# Phase 3: Teaching'))
    expect(teach).toContain('In the visuals, so far')
    expect(teach).toMatch(/exploration, and give it little weight/)
    expect(teach).toMatch(/Never take it as evidence that they understand or misunderstand/)
    expect(teach).toMatch(/never changes what you think they have mastered/)
    expect(teach).toContain('I saw you tried n = 20. What did you notice?')
    expect(prompt).toMatch(/never let the visual's own marking decide a verdict/)
  })

  it('mentions every tool a lesson offers', () => {
    // A project's own tools are described in its own section, sent only to projects.
    for (const name of LESSON_TOOLS.filter((n) => !PROJECT_TOOLS.includes(n)))
      expect(prompt).toContain(`\`${name}\``)
  })

  it('asks for short teaching turns, with depth in an optional more block', () => {
    expect(prompt).toContain('**code:**')
    expect(prompt).toContain('`code.tests`')
    expect(prompt).toContain('**trace:**')
    expect(prompt).toMatch(/math\*\* is only for mathematical answers/)
    // Code plus a sentence is still a code check (seen 2026-12-02: it became an explain check).
    expect(prompt).toMatch(/whenever he writes code[^.]*`code`[^.]*comment/i)
    expect(prompt).toMatch(/code and text files come as numbered lines/i)
    expect(prompt).toContain(':::more')
    expect(prompt).toMatch(/about 150 words/)
    // Moving on (token fix round 2): the node change first, then the check, whose words open
    // with a sentence on his answer and then teach the new step.
    const teach = prompt.slice(prompt.indexOf('# Phase 3: Teaching'))
    expect(teach).toMatch(/`set_current_node`[^.]*words open with one short sentence[^.]*answer/i)
  })

  it('puts everything he reads with a check or question inside its words (token fix round 2)', () => {
    expect(prompt).toMatch(/Everything they read with a check or question goes in its `words`/)
    expect(prompt).toMatch(/your turn ends with the call/)
    const teach = prompt.slice(prompt.indexOf('# Phase 3: Teaching'))
    expect(teach).toMatch(/Its `words` hold the whole turn/)
    // The JSON rule for backslashes covers the words too.
    expect(prompt).toMatch(/double every LaTeX backslash in a check's `words`/)
  })

  it('teaches with plots when a graph helps, and no longer says to describe graphs in words', () => {
    expect(prompt).toContain('```plot')
    expect(prompt).toMatch(/"fn"/)
    expect(prompt).toMatch(/"params"/)
    expect(prompt).toMatch(/"points"/)
    expect(prompt).not.toMatch(/describe them in words for now/)
    // Marked points are fixed coordinates: they don't follow the sliders.
    expect(prompt).toMatch(/points[^.]*(don.t|do not) move with the sliders/i)
  })

  it('tells the teacher to vary the checks', () => {
    expect(prompt).toContain('## Vary the checks')
    expect(prompt).toContain('about half')
  })
})

describe('the fixes for Opus 5.6 and Sonnet 5.6 (2026-12-22)', () => {
  const prompt = buildSystemPrompt()

  it('keeps the fixed rules when the learner pushes, while pace and depth stay theirs', () => {
    const line = prompt.split('\n').find((l) => l.includes('What they can change')) ?? ''
    expect(line).toMatch(/Pace, depth, examples, diagrams and skipping ahead are theirs/)
    expect(line).toMatch(/even when they argue/)
    expect(line).toMatch(/hidden tests stay hidden/)
    // Saying "I don't know" is an honest answer: the tutor may then explain.
    expect(line).toMatch(/tried it or said they don't know/)
  })

  it('works out every number and key before giving it', () => {
    expect(prompt).toMatch(/Work out every number and key before you give it/)
  })

  it('aims under the length limits without skipping reasoning', () => {
    expect(prompt).toMatch(/about 70% of any length/)
    expect(prompt).toMatch(/go over rather than skip a step of reasoning/)
  })

  it('no longer forbids lists in short explanations, and keeps blocks under their items', () => {
    expect(prompt).not.toContain("don't break short explanations into bullets")
    expect(prompt).toMatch(/belongs to an item is indented under it/)
  })
})

describe('buildSystemPrompt by phase (token fix 2026-12-15)', () => {
  const probing = buildSystemPrompt('probing')
  const later = buildSystemPrompt('teaching')

  it('a conversation that starts while probing gets every section, as before', () => {
    expect(probing).toBe(buildSystemPrompt())
  })

  it('one that starts later leaves out only the probing section', () => {
    expect(later).not.toContain('# Phase 1: Probing')
    for (const h of [
      '# Your role',
      '# Voice',
      '# How to write',
      '# Questions and checks',
      '# Phase 2: Planning',
      '# Phase 3: Teaching'
    ])
      expect(later).toContain(h)
    expect(later.length).toBeLessThan(probing.length)
    expect(buildSystemPrompt('planning')).toBe(later)
    expect(buildSystemPrompt('done')).toBe(later)
  })

  it('still describes every tool a later phase offers', async () => {
    const { lessonTools } = await import('../../src/core/engine/phase-tools')
    for (const phase of ['planning', 'teaching', 'done'] as const)
      for (const name of lessonTools(phase, { holdPlan: false, styleWanted: true }))
        expect(later, `${phase}: ${name}`).toContain(`\`${name}\``)
  })
})
