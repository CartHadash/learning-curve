import { describe, expect, it } from 'vitest'
import { repairLatexEscapes } from '../../src/core/engine/latex-escapes'
import { validateToolCall, type ToolContext } from '../../src/core/engine/validate-tools'

// What a live Haiku lesson produced: `\to` and `\binom` written with single backslashes in the
// tool input, which JSON read as a TAB and a BACKSPACE.
const BROKEN = '$0$, because $h^2\to 0$ while $\binom{n}{3}x^{n-3}$ ...'
const FIXED = '$0$, because $h^2\\to 0$ while $\\binom{n}{3}x^{n-3}$ ...'

it('turns a twice-escaped command inside maths back into one', () => {
  expect(repairLatexEscapes('You know $A \\\\le_p B$. Then')).toBe('You know $A \\le_p B$. Then')
  expect(repairLatexEscapes('\\\\frac{1}{2}', { math: true })).toBe('\\frac{1}{2}')
  // A real line break, a path outside maths and a matrix row are left alone.
  expect(repairLatexEscapes('$a \\\\ b$')).toBe('$a \\\\ b$')
  expect(repairLatexEscapes('C:\\\\temp')).toBe('C:\\\\temp')
  const rows = '$\\begin{aligned} a &= b \\\\text{so} \\end{aligned}$'
  expect(repairLatexEscapes(rows)).toBe(rows)
})

describe('repairLatexEscapes', () => {
  it('repairs the option seen in the live lesson', () => {
    expect(BROKEN).toContain('\t')
    expect(BROKEN).toContain('\b')
    expect(repairLatexEscapes(BROKEN)).toBe(FIXED)
  })

  it('repairs \\frac, \\times and \\theta anywhere in the text', () => {
    expect(repairLatexEscapes('$\frac{1}{2}$')).toBe('$\\frac{1}{2}$')
    expect(repairLatexEscapes('$3\times 4$ and $\theta$')).toBe('$3\\times 4$ and $\\theta$')
  })

  it('repairs \\nu, \\neq and \\rho inside maths', () => {
    expect(repairLatexEscapes('Frequency $\nu \neq 0$, density $\rho$.')).toBe(
      'Frequency $\\nu \\neq 0$, density $\\rho$.'
    )
    expect(repairLatexEscapes('$$\\left(x\right)$$')).toBe('$$\\left(x\\right)$$')
  })

  it('leaves real newlines in prose alone, even before words that look like commands', () => {
    const prose = 'First line.\nu is a variable.\ni.e. this.\not a command.\rho-ish.'
    expect(repairLatexEscapes(prose)).toBe(prose)
  })

  it('leaves control characters before unknown words alone', () => {
    expect(repairLatexEscapes('$a\tox$')).toBe('$a\tox$')
    expect(repairLatexEscapes('a\ttab')).toBe('a\ttab')
  })

  it('treats the whole text as maths when asked (expectedLatex has no $ delimiters)', () => {
    expect(repairLatexEscapes('\nu\rho', { math: true })).toBe('\\nu\\rho')
  })
})

describe('ask_check repairs LaTeX in its text fields', () => {
  const teaching: ToolContext = {
    phase: 'teaching',
    pendingCheckId: null,
    hasProbe: true,
    planIds: ['n1']
  }

  it('repairs prompt, options and explanation of a choice check', () => {
    const r = validateToolCall(
      'ask_check',
      {
        words: 'Here is the next one.',
        kind: 'choice',
        prompt: 'As $h\to 0$, what is the limit?',
        options: [BROKEN, '$1$'],
        correctIndex: 0,
        explanation: 'Use $\binom{n}{2}$.'
      },
      teaching
    )
    expect(r.ok).toBe(true)
    if (!r.ok || r.value.name !== 'ask_check') return
    expect(r.value.args.prompt).toBe('As $h\\to 0$, what is the limit?')
    expect(r.value.args.options).toEqual([FIXED, '$1$'])
    expect(r.value.args.explanation).toBe('Use $\\binom{n}{2}$.')
  })

  it('repairs expectedLatex of a math check', () => {
    const r = validateToolCall(
      'ask_check',
      {
        words: 'Here is the next one.',
        kind: 'math',
        prompt: 'Simplify.',
        expectedLatex: '\frac{1}{\nu}'
      },
      teaching
    )
    expect(r.ok).toBe(true)
    if (!r.ok || r.value.name !== 'ask_check') return
    expect(r.value.args.expectedLatex).toBe('\\frac{1}{\\nu}')
  })
})
