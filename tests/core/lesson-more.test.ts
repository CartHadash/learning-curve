import { describe, expect, it } from 'vitest'
import { splitMore } from '../../src/core/lesson/more'

describe('splitMore', () => {
  it('leaves text without a block alone', () => {
    expect(splitMore('Just the step.')).toEqual({ main: 'Just the step.', more: null })
  })

  it('takes one block out as the extra', () => {
    expect(splitMore('Main text.\n\n:::more\nThe deeper reason.\n:::\n\nAfter it.')).toEqual({
      main: 'Main text.\n\nAfter it.',
      more: 'The deeper reason.'
    })
  })

  it('handles Windows line endings', () => {
    expect(splitMore('Main.\r\n:::more\r\nDeep.\r\n:::')).toEqual({ main: 'Main.', more: 'Deep.' })
  })

  it('never swallows text: unclosed, empty or second blocks stay in the main text', () => {
    expect(splitMore('Main.\n:::more\nNo end here.')).toEqual({
      main: 'Main.\nNo end here.',
      more: null
    })
    expect(splitMore('Main.\n:::more\n:::\nAfter.')).toEqual({ main: 'Main.\nAfter.', more: null })
    expect(splitMore('A.\n:::more\nOne.\n:::\nB.\n:::more\nTwo.\n:::')).toEqual({
      main: 'A.\nB.\nTwo.',
      more: 'One.'
    })
  })
})
