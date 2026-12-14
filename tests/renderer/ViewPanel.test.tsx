// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ViewPanel } from '../../src/renderer/src/graph/ViewPanel'
import { DEFAULT_VIEW, LADDERS } from '../../src/core/graph/view-settings'

afterEach(cleanup)

const open = (
  over = {},
  onChange = vi.fn(),
  onClose = vi.fn()
): { onChange: typeof onChange; onClose: typeof onClose } => {
  render(<ViewPanel value={{ ...DEFAULT_VIEW, ...over }} onChange={onChange} onClose={onClose} />)
  return { onChange, onClose }
}

describe('ViewPanel', () => {
  it('shows only Group by, the two switches, Name size and Spacing (his pick 2026-12-06)', () => {
    open()
    expect(screen.getByRole('button', { name: 'Area' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Lesson' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Background colours' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Area names' })).toBeTruthy()
    expect(screen.getAllByRole('slider').map((s) => s.getAttribute('aria-label') ?? s.id)).toEqual([
      'view-labelSize',
      'view-spacing'
    ])
    expect(screen.getByRole('slider', { name: 'Name size' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Spacing' })).toBeTruthy()
    for (const gone of ['Dot size', 'Push apart', 'Friction', 'Spread'])
      expect(screen.queryByRole('slider', { name: gone })).toBeNull()
  })

  it('shows each value as aria-valuetext', () => {
    open()
    expect(screen.getByRole('slider', { name: 'Spacing' }).getAttribute('aria-valuetext')).toBe(
      '1×'
    )
  })

  it('moving Spacing takes the next ladder step', () => {
    const { onChange } = open()
    fireEvent.change(screen.getByRole('slider', { name: 'Spacing' }), { target: { value: '6' } })
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_VIEW, spacing: LADDERS.spacing[6] })
  })

  it('chooses what to group by', () => {
    const { onChange } = open()
    fireEvent.click(screen.getByRole('button', { name: 'Lesson' }))
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_VIEW, groupBy: 'lesson' })
  })

  it('resets to the defaults', () => {
    const { onChange } = open({ spacing: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(onChange).toHaveBeenCalledWith(DEFAULT_VIEW)
  })

  it('closes on Esc and takes focus when it opens', () => {
    const { onClose } = open()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Area' }))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
