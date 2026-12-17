import { describe, expect, it } from 'vitest'
import { dollarMath } from '../../src/core/engine/math-delimiters'

describe('dollarMath', () => {
  it('turns \\( \\) and \\[ \\] into the $ and $$ the lesson renders', () => {
    expect(dollarMath('So \\(x^2 + 1\\) is even.')).toBe('So $x^2 + 1$ is even.')
    expect(dollarMath('Then\n\\[\n\\int_0^1 x\\,dx\n\\]\nholds.')).toBe(
      'Then\n$$\n\\int_0^1 x\\,dx\n$$\nholds.'
    )
  })

  it('leaves code, and text that already uses dollars, as it is', () => {
    const md = 'Use `\\(` in regex.\n\n```python\nre.compile(r"\\(a\\)")\n```\n\nAnd $y$ stays.'
    expect(dollarMath(md)).toBe(md)
  })

  it('leaves an opening with no closing alone', () => {
    expect(dollarMath('A stray \\( here.')).toBe('A stray \\( here.')
  })
})
