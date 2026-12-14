// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PlanReady, ProbeSummaryCard } from '../../src/renderer/src/lesson/PhaseBlocks'
import type { ProbeSummary } from '../../src/core/types'

afterEach(cleanup)

const probe: ProbeSummary = {
  goal: 'Find the shortest distance from a point to a plane',
  strands: [
    {
      name: 'Dot product',
      floor: 'Computes $\\mathbf{a}\\cdot\\mathbf{b}$',
      ceiling: 'Projection onto a vector',
      misconceptions: ['Thinks the dot product is a vector'],
      buildFrom: 'internal note for the teacher'
    }
  ]
}

describe('ProbeSummaryCard', () => {
  it('shows the goal and a table of strands, without the teacher-only note', () => {
    render(<ProbeSummaryCard probe={probe} />)
    expect(screen.getByText(/shortest distance from a point to a plane/)).toBeTruthy()
    const table = screen.getByRole('table')
    expect(table.textContent).toContain('Dot product')
    expect(table.textContent).toContain('Projection onto a vector')
    expect(screen.getByText(/Thinks the dot product is a vector/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('internal note')
  })
})

describe('PlanReady', () => {
  it('starts the lesson with one click', () => {
    const onStart = vi.fn()
    render(<PlanReady disabled={false} onStart={onStart} onOpenPlan={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /start the lesson/i }))
    expect(onStart).toHaveBeenCalled()
  })

  it('opens the plan view', () => {
    const onOpenPlan = vi.fn()
    render(<PlanReady disabled={false} onStart={vi.fn()} onOpenPlan={onOpenPlan} />)
    fireEvent.click(screen.getByRole('button', { name: /open the plan/i }))
    expect(onOpenPlan).toHaveBeenCalled()
  })
})
