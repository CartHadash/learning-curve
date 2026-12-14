import { describe, expect, it } from 'vitest'
import { checkMathAnswer } from '../../src/core/math/check-answer'

describe('checkMathAnswer', () => {
  it.each([
    // The plan's table (task 8).
    ['2x+2', '2(x+1)', {}, 'correct'],
    ['x=2', '2', {}, 'correct'],
    ['\\frac{1}{2}', '0.5', {}, 'correct'],
    ['3.14', '\\pi', { sigFigs: 3 }, 'correct'],
    ['3.1', '\\pi', { sigFigs: 3 }, 'incorrect'],
    ['2x+3', '2(x+1)', {}, 'incorrect'],
    ['\\int x', '2', {}, 'judge'],
    // More forms he will type.
    ['\\frac{\\sqrt{2}}{2}', '\\frac{1}{\\sqrt{2}}', {}, 'correct'],
    ['x^2-1', '(x-1)(x+1)', {}, 'correct'],
    ['2\\sin x\\cos x', '\\sin(2x)', {}, 'correct'],
    ['e^{2\\ln 3}', '9', {}, 'correct'],
    ['0.333', '\\frac{1}{3}', { sigFigs: 3 }, 'correct'],
    ['1230', '1234', { sigFigs: 3 }, 'correct'],
    ['y = 3', '3', {}, 'correct'],
    ['', '3', {}, 'incorrect']
  ] as const)('%s against %s %o → %s', (given, expected, opts, result) => {
    expect(checkMathAnswer(given, expected, opts)).toBe(result)
  })
})
