import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../../src/renderer/src/styles/lesson.css'), 'utf8')
const rule = (selector: string): string | null => {
  const i = css.search(
    new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`)
  )
  return i === -1 ? null : css.slice(i, css.indexOf('}', i))
}

describe('lesson styles', () => {
  it('keeps the rules Practice, papers and the files panel still use', () => {
    for (const s of [
      '.lesson-header-row',
      '.phase-label',
      '.lesson-title',
      '.composer-tools',
      '.plan-ready-actions',
      '.source-graph',
      '.source-graph-note'
    ])
      expect(rule(s), s).not.toBeNull()
  })

  it('pins the header and narrows the message box only on the step-by-step lesson', () => {
    expect(rule('.lesson-header')).not.toMatch(/sticky/)
    expect(rule('.lesson-steps .lesson-header')).toMatch(/position:\s*sticky/)
    expect(rule('.lesson .composer')).toBeNull()
    expect(rule('.lesson-steps .composer')).toMatch(/width/)
  })

  it('fades streamed words without a blur, which costs a filter pass per word each frame', () => {
    const i = css.indexOf('@keyframes word-in')
    expect(i).toBeGreaterThan(-1)
    const block = css.slice(i, css.indexOf('}\n}', i))
    expect(block).toMatch(/opacity/)
    expect(block).not.toMatch(/filter/)
  })

  it("rises in a practice problem's prompt, not a check's, which remounts when he answers", () => {
    const at = css.indexOf('rise-in var(--dur-settle)')
    const selectors = css
      .slice(css.lastIndexOf('}', at) + 1, css.lastIndexOf('{', at))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((x) => x.trim())
    expect(selectors).toContain('.problem-card > .check-prompt')
    expect(selectors).not.toContain('.check-prompt')
  })

  it('a check answered before the lesson opened shows its mark and explanation still', () => {
    const i = css.indexOf('\n[data-still] .drawn-check,')
    expect(i).toBeGreaterThan(-1)
    const r = css.slice(i, css.indexOf('}', i))
    expect(r).toMatch(/\[data-still\] \.drawn-check path/)
    expect(r).toMatch(/\[data-still\] \.explanation/)
    expect(r).toMatch(/animation:\s*none/)
  })
})
