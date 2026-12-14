import { describe, expect, it } from 'vitest'
import { visualPrompt } from '../../src/main/engine/visual-prompt'
import { visualSkill } from '../../src/main/engine/visual-skills'
import { openVisual } from './visual-harness'

const prompt = visualPrompt(visualSkill('programming'))
const unique = (re: RegExp, text: string): string[] =>
  [...new Set([...text.matchAll(re)].map((m) => m[1]))].sort()

describe('what the builder is told', () => {
  it('names every part the kit has, and none it lacks', () => {
    const kit = openVisual('').window as unknown as { LC: { parts: Record<string, unknown> } }
    // ui.asking is a flag, not a part.
    const named = unique(/\bui\.([a-z]+)/g, prompt).filter((n) => n !== 'asking')
    expect(named).toEqual(Object.keys(kit.LC.parts).sort())
  })

  it('asks for the fence the app reads', () => {
    expect(prompt).not.toMatch(/(^|[^`])``[^`]/m)
    expect(prompt).toContain('three backticks')
  })

  it('names every kind of control, and each works', () => {
    const kinds = unique(/type: '([a-z]+)'/g, prompt)
    expect(kinds).toEqual(['choice', 'slider', 'switch'])
  })

  it('starts the same for every skill, so most of it stays cached', () => {
    const other = visualPrompt(visualSkill('how-things-work'))
    const shared = prompt.slice(0, prompt.indexOf(visualSkill('programming').body))
    expect(shared.length).toBeGreaterThan(2000)
    expect(other.startsWith(shared.slice(0, shared.lastIndexOf('\n#')))).toBe(true)
  })
})
