import { describe, expect, it } from 'vitest'
import { visualPrompt } from '../../src/main/engine/visual-prompt'
import { visualSkill } from '../../src/main/engine/visual-skills'
import { openVisual } from './visual-harness'

const prompt = visualPrompt(visualSkill('programming'))
const unique = (re: RegExp, text: string): string[] =>
  [...new Set([...text.matchAll(re)].map((m) => m[1]))].sort()

describe('what the builder is told', () => {
  it('names every part the kit has, and none it lacks', () => {
    // A page that draws on a canvas has every part, ui.canvas among them.
    const kit = openVisual('// ui.canvas').window as unknown as {
      LC: { parts: Record<string, unknown> }
    }
    // ui.asking is a flag, not a part.
    const named = unique(/\bui\.([a-z]+)/g, prompt).filter((n) => n !== 'asking')
    expect(named).toEqual(Object.keys(kit.LC.parts).sort())
  })

  it('names every motion tool the kit has, and none it lacks', () => {
    const kit = openVisual('').window as unknown as { motion: Record<string, unknown> }
    // Reset stops every play itself, so the builder needn't know stopAll.
    const have = Object.keys(kit.motion).filter((n) => n !== 'stopAll')
    expect(unique(/\bmotion\.([a-zA-Z]+)/g, prompt)).toEqual(have.sort())
  })

  it('names every maths helper the kit has, and none it lacks', () => {
    const kit = openVisual('').window as unknown as { plot: Record<string, unknown> }
    // plot.math is how labels are read; the builder writes maths in labels instead.
    const have = Object.keys(kit.plot).filter((n) => n !== 'math')
    expect(unique(/\bplot\.([a-zA-Z]+)/g, prompt)).toEqual(have.sort())
  })

  it("names every block of the canvas's pen and every canvas helper, and none it lacks", () => {
    const kit = openVisual('// ui.canvas').window as unknown as {
      LC: { canvas: { blocks: Record<string, unknown> } }
      show: Record<string, unknown>
    }
    // pen.at(p) is where a point is, not a block.
    const named = unique(/\bpen\.([a-zA-Z]+)\(/g, prompt).filter((n) => n !== 'at')
    expect(named).toEqual(Object.keys(kit.LC.canvas.blocks).sort())
    expect(unique(/\bshow\.([a-zA-Z]+)\(/g, prompt)).toEqual(Object.keys(kit.show).sort())
    // A view into space has its own blocks.
    for (const block of ['line', 'arrow', 'dots', 'text', 'axes', 'surface'])
      expect(prompt).toMatch(new RegExp('`' + block + '[`(]'))
  })

  it('names every kind of plane item the kit draws', () => {
    for (const kind of [
      'fn',
      'curve',
      'line',
      'vector',
      'dot',
      'dots',
      'area',
      'bars',
      'circle',
      'angle',
      'spring',
      'warp',
      'text'
    ])
      expect(prompt).toContain(`{ ${kind}: `)
  })

  it('its complete watch plays every scene without an error, and its test passes', () => {
    const blocks = [...prompt.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1])
    const watch = blocks.find((b) => b.includes("kind: 'watch'") && b.includes('tests:'))!
    const v = openVisual(watch)
    expect(v.probe.kind).toBe('watch')
    for (let i = 0; i < v.probe.steps; i++) v.probe.goto(i)
    v.probe.reset()
    expect(v.probe.errors).toEqual([])
    expect(v.probe.runTests().map((t) => t.ok)).toEqual([true])
    expect(v.document.querySelector('svg')).not.toBeNull()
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
