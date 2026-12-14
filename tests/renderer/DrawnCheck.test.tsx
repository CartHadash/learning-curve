// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import type { Check } from '../../src/core/types'

afterEach(cleanup)

const choice: Check = {
  id: 'c1',
  sessionId: 's',
  messageSeq: 2,
  kind: 'choice',
  prompt: 'Which vector is normal?',
  options: ['(2,-1,3)', '(5,0,0)'],
  correctIndex: 0,
  createdAt: ''
}

describe('a drawn check for a right answer (motion design 2026-12-03)', () => {
  it('marks the right option with a drawn check instead of the ✓ character', () => {
    render(
      <CheckCard
        check={{ ...choice, answer: { choiceIndex: 0, confidence: 70 }, verdict: 'correct' }}
        onSubmit={vi.fn()}
      />
    )
    const right = screen.getAllByRole('listitem')[0]
    expect(right.querySelector('svg.drawn-check path')).toBeTruthy()
    expect(right.textContent).not.toContain('✓')
  })

  it('the Correct tag carries the drawn check too', () => {
    render(
      <CheckCard
        check={{ ...choice, answer: { choiceIndex: 0, confidence: 70 }, verdict: 'correct' }}
        onSubmit={vi.fn()}
      />
    )
    const tag = screen.getByText('Correct').closest('.tag')!
    expect(tag.querySelector('svg.drawn-check')).toBeTruthy()
  })
})
