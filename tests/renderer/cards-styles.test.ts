import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../../src/renderer/src/cards/cards.css'), 'utf8')
/** The text of a rule from its selector line to its closing brace. */
const rule = (start: string, from = 0): string => {
  const i = css.indexOf(start, from)
  expect(i, start).toBeGreaterThan(-1)
  return css.slice(i, css.indexOf('}', i))
}

describe('the card session styles', () => {
  it('turn the card over the fold duration', () => {
    expect(rule('.flashcard-turn {')).toMatch(/transition:\s*transform var\(--dur-fold\)/)
  })

  it('turn it at once with Reduce motion on', () => {
    const at = css.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(at).toBeGreaterThan(-1)
    expect(rule('.flashcard-turn', at)).toMatch(/transition:\s*none/)
  })

  it('use only the app’s colour tokens', () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/var\(--[\w-]+\)/g, '')
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|\b(white|black)\b/i)
  })
})
