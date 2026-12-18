// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TurnStatus } from '../../src/renderer/src/lesson/TurnStatus'
import type { TurnState } from '../../src/core/types'

afterEach(cleanup)

const failed = (errorCode?: TurnState['errorCode']): TurnState => ({
  sessionId: 's',
  status: 'error',
  error: 'Something happened.',
  ...(errorCode ? { errorCode } : {}),
  pendingCheckId: null
})

describe('TurnStatus', () => {
  it('after a used-up limit offers another AI beside Retry', () => {
    const onRetry = vi.fn()
    const onSwitchAi = vi.fn()
    render(<TurnStatus turn={failed('quota')} onRetry={onRetry} onSwitchAi={onSwitchAi} />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose another AI' }))
    expect(onSwitchAi).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('offers it for no other error', () => {
    for (const code of [undefined, 'busy', 'network', 'signed-out', 'other'] as const) {
      render(<TurnStatus turn={failed(code)} onRetry={vi.fn()} onSwitchAi={vi.fn()} />)
      expect(screen.queryByRole('button', { name: 'Choose another AI' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
      cleanup()
    }
  })

  it('nor where Settings cannot be reached', () => {
    render(<TurnStatus turn={failed('quota')} onRetry={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Choose another AI' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })
})
