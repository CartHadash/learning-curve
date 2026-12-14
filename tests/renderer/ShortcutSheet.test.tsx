// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ShortcutSheet } from '../../src/renderer/src/keyboard/ShortcutSheet'

afterEach(cleanup)

describe('ShortcutSheet', () => {
  it('lists the shortcuts in a table and closes with Esc', () => {
    const onClose = vi.fn()
    render(<ShortcutSheet onClose={onClose} />)
    const dialog = screen.getByRole('dialog', { name: /keyboard shortcuts/i })
    expect(dialog.querySelector('table')?.textContent).toContain('Start a new lesson')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('lists the flashcard keys: Space turns a card, 1 · 2 · 3 grade it', () => {
    render(<ShortcutSheet onClose={vi.fn()} />)
    const rows = [...document.querySelectorAll('tr')].map((r) => r.textContent)
    expect(rows).toContain('SpaceTurn a flashcard over')
    expect(rows).toContain('1 · 2 · 3Grade a flashcard: missed, partly, got it')
  })
})
