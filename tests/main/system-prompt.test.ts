import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '../../src/main/engine/build-system-prompt'
import { LESSON_TOOLS } from '../../src/core/engine/tool-schemas'
import { visualSkillLines } from '../../src/main/engine/visual-skills'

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
    expect(prompt).not.toContain('{{')
  })

  it('mentions every tool a lesson offers', () => {
    for (const name of LESSON_TOOLS) expect(prompt).toContain(`\`${name}\``)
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
    // Moving on: a sentence on the answer first, then the node change, then the new step.
    const teach = prompt.slice(prompt.indexOf('# Phase 3: Teaching'))
    expect(teach).toMatch(/one short sentence[^.]*answer[^.]*`set_current_node`/i)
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
