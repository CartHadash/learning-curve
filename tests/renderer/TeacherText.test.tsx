// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TeacherText } from '../../src/renderer/src/lesson/TeacherText'

afterEach(cleanup)

describe('TeacherText', () => {
  it('shows the step, with the longer explanation behind Tell me more', () => {
    render(
      <TeacherText
        markdown={'The vertex is the turning point.\n\n:::more\nWhy: completing the square.\n:::'}
      />
    )
    expect(screen.getByText('The vertex is the turning point.')).toBeTruthy()
    const more = screen.getByRole('button', { name: 'Tell me more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
      'true'
    )
    expect(screen.getByText('Why: completing the square.')).toBeTruthy()
  })

  it('has no button when there is nothing more', () => {
    render(<TeacherText markdown="Just the step." />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
