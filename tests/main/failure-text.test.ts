import { describe, expect, it } from 'vitest'
import { BackendError, failureText } from '../../src/main/engine/model-backend'
import { errorMessage } from '../../src/core/engine/errors'
import { tMain } from '../../src/main/language/i18n'

describe('failureText', () => {
  it("uses the backend's own finished sentence when it has one", () => {
    expect(failureText(new BackendError('quota', 'x', 'Shown.'))).toEqual({
      code: 'quota',
      text: 'Shown.'
    })
  })

  it('without one, gives the usual fix for the code', () => {
    expect(failureText(new BackendError('quota', 'x'))).toEqual({
      code: 'quota',
      text: errorMessage('quota', 'x', tMain)
    })
  })

  it('classifies a plain error and keeps its message as the detail', () => {
    expect(failureText(new Error('ECONNREFUSED'))).toEqual({
      code: 'network',
      text: errorMessage('network', 'ECONNREFUSED', tMain)
    })
    expect(failureText(new Error('something odd'))).toEqual({
      code: 'other',
      text: errorMessage('other', 'something odd', tMain)
    })
  })
})
