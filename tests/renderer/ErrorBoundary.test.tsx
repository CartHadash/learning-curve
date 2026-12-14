// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ErrorBoundary } from '../../src/renderer/src/components/ErrorBoundary'

afterEach(cleanup)

function Boom(): never {
  throw new Error('sources is undefined')
}

describe('ErrorBoundary', () => {
  it('shows what went wrong and how to recover instead of a blank screen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    )
    expect(screen.getByRole('alert').textContent).toMatch(/couldn.t be shown/i)
    expect(screen.getByText(/sources is undefined/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy()
  })
})
